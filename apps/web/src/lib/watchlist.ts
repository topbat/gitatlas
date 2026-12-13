/**
 * 关注 / 订阅存储（M1，匿名单机）：
 * - 只存 localStorage，key `gitatlas.watch.v1`；不登录、不请求 /v1/subscriptions（那是 M3 账号同步）；
 * - 写入后派发 WATCH_EVENT，让仓库页的关注按钮与 /watch 列表互相同步；
 * - 纯逻辑（parse / toggle / sort / 校验）与浏览器 IO 分开，前者可在 node:test 里直接测。
 *
 * 三条硬规则：
 * 1. 坏数据不抛错：损坏 JSON、非数组、重复项、非法 fullName 一律丢弃或去重，页面照常渲染；
 * 2. 时间缺失不编造：addedAt 不可解析时存空串，排序视为最旧（置底），UI 显示「时间未知」；
 * 3. fullName 统一按 GitHub 习惯校验（owner/repo），比较时忽略大小写，展示保留原大小写。
 */

export const WATCH_KEY = "gitatlas.watch.v1";

/** 自定义事件：写操作后 window.dispatchEvent(new Event(WATCH_EVENT)) */
export const WATCH_EVENT = "gitatlas:watch-changed";

export type WatchEntry = {
  fullName: string;
  /** ISO 时间；解析失败时为 ""（未知时间） */
  addedAt: string;
  note?: string;
};

/* ------------------------------ 校验与归一 ------------------------------ */

/**
 * GitHub 命名近似规则：owner 字母数字开头，可含 - . _；repo 同理但不允许以 "/" 结尾。
 * 允许直接粘贴 https://github.com/owner/repo 与结尾 .git（常见粘贴来源）。
 */
const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98})\/[A-Za-z0-9._-]{1,100}$/;

export function normalizeRepoName(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
}

export function isValidRepoName(raw: string): boolean {
  if (typeof raw !== "string" || raw.trim() === "") return false;
  const name = normalizeRepoName(raw);
  if (!REPO_RE.test(name)) return false;
  const parts = name.split("/");
  if (parts.length !== 2) return false;
  const [owner, repo] = parts;
  if (!owner || !repo) return false;
  // 形如 "a/."、"a/.." 不是仓库名
  return repo !== "." && repo !== ".." && owner !== "." && owner !== "..";
}

/** 大小写不敏感比较（GitHub 仓库名不区分大小写） */
export function sameRepo(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function toIsoOrEmpty(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") return "";
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? "" : new Date(ms).toISOString();
}

function toEntry(raw: unknown): WatchEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const nameRaw =
    typeof r.fullName === "string" ? r.fullName : typeof r.full_name === "string" ? r.full_name : "";
  if (!isValidRepoName(nameRaw)) return null;
  const note = typeof r.note === "string" && r.note.trim() !== "" ? r.note.trim().slice(0, 280) : undefined;
  return {
    fullName: normalizeRepoName(nameRaw),
    addedAt: toIsoOrEmpty(r.addedAt ?? r.added_at),
    ...(note ? { note } : {}),
  };
}

/**
 * 把任意输入（localStorage 原文 / JSON.parse 结果 / 未知形状）归一成订阅列表。
 * 永不抛错：非法项丢弃，重复项（忽略大小写）保留第一项。
 */
export function parseWatchlist(raw: unknown): WatchEntry[] {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];

  const out: WatchEntry[] = [];
  for (const item of value) {
    const entry = toEntry(item);
    if (!entry) continue;
    const key = entry.fullName.toLowerCase();
    const hit = out.findIndex((e) => e.fullName.toLowerCase() === key);
    if (hit >= 0) {
      // 重复项：保留先出现的一条，但用后来者的有效时间补空
      if (out[hit].addedAt === "" && entry.addedAt !== "") out[hit] = { ...out[hit], addedAt: entry.addedAt };
      continue;
    }
    out.push(entry);
  }
  return out;
}

/* ------------------------------ 纯列表操作 ------------------------------ */

/** 添加（已在列表里则原样返回，不重复） */
export function addEntry(list: WatchEntry[], fullName: string, addedAt: string = new Date().toISOString()): WatchEntry[] {
  if (!isValidRepoName(fullName)) return list;
  const name = normalizeRepoName(fullName);
  if (list.some((e) => sameRepo(e.fullName, name))) return list;
  return [...list, { fullName: name, addedAt: toIsoOrEmpty(addedAt) }];
}

export function removeEntry(list: WatchEntry[], fullName: string): WatchEntry[] {
  if (!isValidRepoName(fullName)) return list;
  const name = normalizeRepoName(fullName);
  const next = list.filter((e) => !sameRepo(e.fullName, name));
  return next.length === list.length ? list : next;
}

/** 切换订阅：返回新数组（不修改入参） */
export function toggleEntry(
  list: WatchEntry[],
  fullName: string,
  addedAt: string = new Date().toISOString(),
): WatchEntry[] {
  if (!isValidRepoName(fullName)) return list;
  const name = normalizeRepoName(fullName);
  return list.some((e) => sameRepo(e.fullName, name))
    ? removeEntry(list, name)
    : addEntry(list, name, addedAt);
}

/** 按添加时间倒序；未知时间（""）排最后，同一时间保持原有先后（Array.sort 稳定） */
export function sortByAddedDesc(list: WatchEntry[]): WatchEntry[] {
  const ms = (e: WatchEntry) => {
    const t = Date.parse(e.addedAt);
    return Number.isNaN(t) ? 0 : t;
  };
  return [...list].sort((a, b) => ms(b) - ms(a));
}

/* ------------------------------ 浏览器 IO ------------------------------ */

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function readWatchlist(): WatchEntry[] {
  if (!canUseStorage()) return [];
  try {
    return parseWatchlist(window.localStorage.getItem(WATCH_KEY));
  } catch {
    /* 隐私模式 / 禁用存储：当作空列表，不抛错 */
    return [];
  }
}

function persist(list: WatchEntry[]): WatchEntry[] {
  if (!canUseStorage()) return list;
  try {
    window.localStorage.setItem(WATCH_KEY, JSON.stringify(list));
  } catch {
    /* 写不进去就算了，内存中的列表仍然生效 */
  }
  try {
    window.dispatchEvent(new Event(WATCH_EVENT));
  } catch {
    /* 非浏览器环境忽略 */
  }
  return list;
}

export function addWatch(fullName: string, now: Date = new Date()): WatchEntry[] {
  const next = addEntry(readWatchlist(), fullName, now.toISOString());
  return persist(next);
}

export function removeWatch(fullName: string): WatchEntry[] {
  const next = removeEntry(readWatchlist(), fullName);
  return persist(next);
}

export function toggleWatch(fullName: string, now: Date = new Date()): WatchEntry[] {
  const next = toggleEntry(readWatchlist(), fullName, now.toISOString());
  return persist(next);
}

export function isWatched(fullName: string): boolean {
  if (!isValidRepoName(fullName)) return false;
  return readWatchlist().some((e) => sameRepo(e.fullName, fullName));
}

/* --------------------------- 服务端订阅（best-effort） --------------------------- */

/**
 * `/notifications` 的通知是按服务端 `subscriptions` 投影出来的，只写本机就永远
 * 收不到通知。这里做 best-effort 同步：失败不回滚本机状态，也不弹错 —— 关注按钮
 * 的语义仍是「本机关注」，服务端订阅只决定通知。
 *
 * 请求串行化：快速「取消 → 关注」时两个请求可能乱序到达，串行才能保证最后一次
 * 点击就是最终状态。
 */
let subscriptionQueue: Promise<unknown> = Promise.resolve();

export function syncWatchSubscription(fullName: string, action: "subscribe" | "unsubscribe"): void {
  if (typeof window === "undefined" || !isValidRepoName(fullName)) return;
  subscriptionQueue = subscriptionQueue
    .then(() =>
      fetch("/api/subscriptions", {
        method: action === "subscribe" ? "POST" : "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fullName }),
        keepalive: true,
      }),
    )
    .then(() => undefined)
    .catch(() => undefined);
}
