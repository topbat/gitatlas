/**
 * 站内通知的纯逻辑（M3，契约 packages/shared/src/notify.ts）。
 *
 * 页面只依赖这里产出的稳定形状：
 * - 列表按 occurredAt 倒序；时间不可解析的条目排最后（不臆造时间）；
 * - 未读数以条目里的 readAt 为准（后端 unread 只作初值，接口缺字段时按条目推算）；
 * - 空态原因来自后端 notes，这里只做分类，不替后端编理由；
 * - 时间格式化一律 UTC 切片，避免服务端 / 客户端时区不一致造成 hydration 差异。
 *
 * 本文件不发起网络请求，node:test 可直接测。
 */
import type { NotificationList, NotificationType, NotificationView } from "@gitatlas/shared";

export type NotificationItem = NotificationView;

/** 类型徽标：文案与色调用一处，列表与测试共用 */
export const NOTIFICATION_TYPE_META: Record<NotificationType, { label: string; cls: string }> = {
  release: { label: "新版本", cls: "badge badge-info" },
  advisory: { label: "安全公告", cls: "badge badge-err" },
  star: { label: "趋势", cls: "badge badge-ok" },
  archive: { label: "归档", cls: "badge badge-plain" },
  commit: { label: "重要提交", cls: "badge badge-signal" },
};

const NOTIFICATION_TYPES: NotificationType[] = ["release", "advisory", "star", "archive", "commit"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function intOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function isNotificationType(value: unknown): value is NotificationType {
  return typeof value === "string" && (NOTIFICATION_TYPES as string[]).includes(value);
}

/* ------------------------------ 归一化 ------------------------------ */

function toNotificationItem(raw: unknown): NotificationItem | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "number" && Number.isInteger(raw.id) ? raw.id : null;
  const repoId = typeof raw.repoId === "number" && Number.isInteger(raw.repoId) ? raw.repoId : null;
  const repoFullName = textOrNull(raw.repoFullName);
  const title = textOrNull(raw.title);
  const occurredAt = textOrNull(raw.occurredAt);
  if (id === null || repoId === null || !repoFullName || !title || !occurredAt) return null;
  if (!isNotificationType(raw.type)) return null;

  return {
    id,
    repoId,
    repoFullName,
    type: raw.type,
    title,
    body: textOrNull(raw.body),
    url: textOrNull(raw.url),
    occurredAt,
    createdAt: textOrNull(raw.createdAt) ?? occurredAt,
    readAt: textOrNull(raw.readAt),
  };
}

/**
 * 把任意响应归一成 NotificationList。
 * 形状根本不可用（不是对象 / items 不是数组）返回 null，由页面渲染错误卡；
 * 单条缺必填字段只丢这一条，不整页失败。
 */
export function normalizeNotificationList(raw: unknown): NotificationList | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null;

  const items: NotificationItem[] = [];
  for (const entry of raw.items) {
    const item = toNotificationItem(entry);
    if (item) items.push(item);
  }

  const notes = Array.isArray(raw.notes)
    ? raw.notes.filter((note): note is string => typeof note === "string" && note.trim() !== "")
    : [];

  return {
    items,
    /** 契约里的 unread 不受分页影响；缺失时按条目推算，不硬写 0 */
    unread: intOrNull(raw.unread) ?? items.filter(isUnread).length,
    asOf: textOrNull(raw.asOf) ?? "",
    notes,
  };
}

/* ------------------------------ 排序与未读 ------------------------------ */

export function isUnread(item: NotificationItem): boolean {
  return !item.readAt;
}

function occurredMs(item: NotificationItem): number {
  const t = Date.parse(item.occurredAt || item.createdAt);
  return Number.isNaN(t) ? 0 : t;
}

/** 时间倒序；无法解析时间的条目排最后；同一时间保持原顺序（sort 稳定），不改入参 */
export function sortByOccurredDesc(items: NotificationItem[]): NotificationItem[] {
  return [...items].sort((a, b) => occurredMs(b) - occurredMs(a));
}

/** 未读条数：以 readAt 为准 */
export function unreadCount(items: NotificationItem[]): number {
  return items.reduce((n, item) => n + (isUnread(item) ? 1 : 0), 0);
}

/**
 * 全部标记已读（乐观更新的本地部分）。
 * 已经读过的条目原样保留；没有变化时返回原数组引用，方便调用方判断。
 */
export function markAllRead(items: NotificationItem[], readAt: string): NotificationItem[] {
  let changed = false;
  const at = textOrNull(readAt) ?? new Date().toISOString();
  const next = items.map((item) => {
    if (!isUnread(item)) return item;
    changed = true;
    return { ...item, readAt: at };
  });
  return changed ? next : items;
}

/* ------------------------------ 分组与时间 ------------------------------ */

export type NotificationGroup = {
  /** UTC 日期（YYYY-MM-DD）；时间不可解析时为 "unknown" */
  key: string;
  label: string;
  items: NotificationItem[];
};

function dayKeyOf(item: NotificationItem): string {
  const t = Date.parse(item.occurredAt || item.createdAt);
  return Number.isNaN(t) ? "unknown" : new Date(t).toISOString().slice(0, 10);
}

function shiftDay(day: string, delta: number): string {
  const ms = Date.parse(`${day}T00:00:00.000Z`);
  if (Number.isNaN(ms)) return "";
  return new Date(ms + delta * 86_400_000).toISOString().slice(0, 10);
}

/**
 * 按天分组（输入应已倒序；本函数不再排序）。
 * 「今天 / 昨天」的参照是响应的 asOf，而不是本机时钟 —— 服务端和浏览器渲染同一份数据，
 * 不会因为跨零点 / 时区不同而出现两套分组文案。
 */
export function groupNotifications(items: NotificationItem[], asOf: string | null | undefined): NotificationGroup[] {
  const refMs = asOf ? Date.parse(asOf) : Number.NaN;
  const refDay = Number.isNaN(refMs) ? "" : new Date(refMs).toISOString().slice(0, 10);
  const yesterday = refDay ? shiftDay(refDay, -1) : "";

  const groups: NotificationGroup[] = [];
  const index = new Map<string, NotificationGroup>();
  for (const item of items) {
    const key = dayKeyOf(item);
    let group = index.get(key);
    if (!group) {
      const label =
        key === "unknown"
          ? "时间未知"
          : refDay && key === refDay
            ? `今天 · ${key.slice(5)}`
            : refDay && key === yesterday
              ? `昨天 · ${key.slice(5)}`
              : refDay && key.slice(0, 4) !== refDay.slice(0, 4)
                ? key
                : key.slice(5);
      group = { key, label, items: [] };
      index.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/** ISO → 「12-13 09:30」（UTC，确定性输出；页面注明时间口径） */
export function fmtNotificationTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  return new Date(t).toISOString().slice(5, 16).replace("T", " ");
}

/* ------------------------------ 空态文案 ------------------------------ */

export type NotificationEmptyKind = "no-subscriptions" | "no-events" | "all-read" | "unknown";

export type NotificationEmptyCopy = {
  kind: NotificationEmptyKind;
  title: string;
  hint: string;
  /** 后端 notes 原样展示，不合并、不改写 */
  notes: string[];
};

const NO_SUBSCRIPTION_RE = /没有订阅|未订阅|尚未订阅|还没有订阅|no subscriptions?|not subscribed|not watching/i;
const NO_EVENT_RE = /没有(新)?(事件|通知)|暂无(新)?(事件|通知)|无(新)?(事件|通知)|no events?|no notifications?/i;
const ALL_READ_RE = /全部已读|没有未读|已全部读完|all read/i;

/**
 * 从后端 notes 选择空态文案：
 * 1. 「没有订阅」优先 —— 这类说明里常同时出现「事件」字样；
 * 2. 其次是「有订阅但无事件」；
 * 3. 都识别不出时给中性文案，不猜原因。
 */
export function emptyStateCopy(notes: string[]): NotificationEmptyCopy {
  const cleanNotes = notes.filter((note) => typeof note === "string" && note.trim() !== "");
  const joined = cleanNotes.join(" \n ");

  if (NO_SUBSCRIPTION_RE.test(joined)) {
    return {
      kind: "no-subscriptions",
      title: "还没有订阅任何仓库",
      hint: "订阅后，新版本、安全公告、明显 star 增长、归档与重要提交会出现在这里。",
      notes: cleanNotes,
    };
  }
  if (NO_EVENT_RE.test(joined)) {
    return {
      kind: "no-events",
      title: "已订阅，暂无新事件",
      hint: "订阅已经登记；仓库有新版本或安全公告时才会生成通知。",
      notes: cleanNotes,
    };
  }
  if (ALL_READ_RE.test(joined)) {
    return {
      kind: "all-read",
      title: "没有未读通知",
      hint: "新事件到达后会重新出现在这里。",
      notes: cleanNotes,
    };
  }
  return {
    kind: "unknown",
    title: "暂无通知",
    hint: cleanNotes[0] ?? "通知服务没有返回任何条目，也没有给出原因说明。",
    notes: cleanNotes,
  };
}
