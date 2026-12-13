"use client";

/**
 * 站内通知列表（M3，客户端交互层）。
 *
 * - 数据由 SSR 传入（/v1/me/notifications 经 BFF 转发 cookie），本组件不再首屏取数；
 * - 「全部已读」乐观更新：先本地置 readAt + unread=0，再 POST /api/me/notifications/read；
 *   失败 toast 并回滚到点击前的快照，不把「标记失败」显示成成功；
 * - 空态区分「没有订阅」/「有订阅但无事件」，文案来自后端 notes（lib/notifications.ts 只做分类）；
 * - 取数失败显示「通知服务未连接」，绝不内置假通知。
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import type { NotificationList } from "@gitatlas/shared";

import { Btn, toast } from "@/components/ui";
import {
  NOTIFICATION_TYPE_META,
  emptyStateCopy,
  fmtNotificationTime,
  groupNotifications,
  isUnread,
  markAllRead,
  sortByOccurredDesc,
} from "@/lib/notifications";

export type NotificationsFailure = {
  reason: "unreachable" | "http-error" | "bad-shape" | "unauthorized";
  status: number | null;
};

type ListState = {
  items: NotificationList["items"];
  unread: number;
  notes: string[];
  asOf: string;
};

const FAILURE_HINT: Record<NotificationsFailure["reason"], (status: number | null) => string> = {
  unreachable: () => "无法访问通知 API。请确认 apps/api 已启动后刷新；本页不会展示演示通知。",
  unauthorized: () => "当前会话无权读取通知。请重新登录后再试。",
  "http-error": (status) => `通知 API 返回 HTTP ${status ?? "—"}，本页不会用样例数据顶替。`,
  "bad-shape": () => "通知接口返回的结构无法识别（items / unread / notes），页面拒绝渲染不可信内容。",
};

function MarkAllReadButton({
  unread,
  onMarkAll,
}: {
  unread: number;
  onMarkAll: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);

  async function run() {
    if (pending || unread === 0) return;
    setPending(true);
    try {
      await onMarkAll();
    } finally {
      setPending(false);
    }
  }

  return (
    <Btn kind="outline" className="btn-sm" onClick={run} loading={pending} disabled={unread === 0}>
      全部已读
    </Btn>
  );
}

export function NotificationsList({
  initial,
  failure,
}: {
  initial: NotificationList | null;
  failure: NotificationsFailure | null;
}) {
  const [state, setState] = useState<ListState>(() => ({
    items: initial?.items ?? [],
    unread: initial?.unread ?? 0,
    notes: initial?.notes ?? [],
    asOf: initial?.asOf ?? "",
  }));

  const sorted = useMemo(() => sortByOccurredDesc(state.items), [state.items]);
  const groups = useMemo(() => groupNotifications(sorted, state.asOf), [sorted, state.asOf]);

  async function markAll() {
    /* 乐观更新前拍快照：失败时原样回滚 */
    const snapshot = state;
    const at = new Date().toISOString();
    setState((s) => ({ ...s, items: markAllRead(s.items, at), unread: 0 }));

    let res: Response;
    try {
      res = await fetch("/api/me/notifications/read", {
        method: "POST",
        headers: { "content-type": "application/json", Accept: "application/json" },
        cache: "no-store",
        body: JSON.stringify({ all: true }),
      });
    } catch {
      setState(snapshot);
      toast("标记已读失败：通知服务未连接，已回滚", "err");
      return;
    }

    if (!res.ok) {
      setState(snapshot);
      toast(`标记已读失败：服务返回 ${res.status}，已回滚`, "err");
      return;
    }

    let nextUnread = 0;
    try {
      const body = (await res.json()) as { unread?: unknown };
      if (typeof body.unread === "number" && Number.isInteger(body.unread) && body.unread >= 0) {
        nextUnread = body.unread;
      }
    } catch {
      /* 响应体不可解析时保持本地乐观结果，接口已经 2xx */
    }
    setState((s) => ({ ...s, unread: nextUnread }));
    toast(nextUnread === 0 ? "已全部标记为已读" : `仍有 ${nextUnread} 条未读`, nextUnread === 0 ? "ok" : "warn");
  }

  if (failure) {
    return (
      <div className="empty" role="alert">
        <div className="empty-icon" aria-hidden="true">
          !
        </div>
        <p className="empty-title">通知服务未连接</p>
        <p className="empty-hint">{FAILURE_HINT[failure.reason](failure.status)}</p>
        <div className="empty-action">
          <Link href="/watch" className="btn btn-outline btn-sm">
            去看我的订阅
          </Link>
        </div>
      </div>
    );
  }

  const items = groups.reduce((n, group) => n + group.items.length, 0);
  const unread = state.unread;

  if (items === 0) {
    const copy = emptyStateCopy(state.notes);
    return (
      <div className="empty">
        <div className="empty-icon" aria-hidden="true">
          ◔
        </div>
        <p className="empty-title">{copy.title}</p>
        <p className="empty-hint">{copy.hint}</p>
        {copy.notes.length > 0 && (
          <ul
            className="faint small"
            style={{ textAlign: "left", margin: "10px auto 0", paddingLeft: 18, maxWidth: 560 }}
            aria-label="后端说明"
          >
            {copy.notes.map((note, i) => (
              <li key={`${note}-${i}`}>{note}</li>
            ))}
          </ul>
        )}
        <div className="empty-action">
          <Link href="/trending/trending_d7" className="btn btn-primary btn-sm">
            去榜单挑仓库订阅
          </Link>
          <Link href="/watch" className="btn btn-outline btn-sm" style={{ marginLeft: 8 }}>
            管理订阅
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="toolbar" style={{ marginTop: 4 }}>
        <span className={`badge ${unread > 0 ? "badge-signal" : "badge-plain"}`} aria-live="polite">
          {unread > 0 ? `${unread} 条未读` : "全部已读"}
        </span>
        <span className="faint tiny">
          共 {items} 条{state.asOf ? ` · 数据截至 ${fmtNotificationTime(state.asOf)}` : ""}
        </span>
        <span className="spacer" />
        <MarkAllReadButton unread={unread} onMarkAll={markAll} />
      </div>

      {groups.map((group) => (
        <section key={group.key} aria-label={group.label}>
          <h2 className="section-title" style={{ fontSize: 13, margin: "18px 0 2px" }}>
            {group.latest ? `最新 · ${group.label}` : group.label}
          </h2>
          {group.items.map((item) => {
            const meta = NOTIFICATION_TYPE_META[item.type] ?? { label: item.type, cls: "badge badge-plain" };
            const itemUnread = isUnread(item);
            return (
              <article className="note-item" key={item.id} aria-label={`${meta.label}：${item.title}`}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className={meta.cls} title={item.type}>
                    {meta.label}
                  </span>
                  <Link className="link mono small" href={`/repo/${item.repoFullName}`}>
                    {item.repoFullName}
                  </Link>
                  {itemUnread && <span className="badge badge-signal tiny">未读</span>}
                  <span style={{ flex: 1 }} />
                  <time className="faint tiny" dateTime={item.occurredAt}>
                    {fmtNotificationTime(item.occurredAt)}
                  </time>
                </div>
                <p style={{ margin: "6px 0 2px", fontSize: 14, fontWeight: 600 }}>{item.title}</p>
                {item.body ? (
                  <p className="note-body">{item.body}</p>
                ) : (
                  <p className="faint small" style={{ margin: 0 }}>
                    正文 —
                  </p>
                )}
                <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 6, flexWrap: "wrap" }}>
                  {item.url && (
                    <a className="link tiny" href={item.url} target="_blank" rel="noreferrer">
                      在 GitHub 查看 ↗
                    </a>
                  )}
                  <Link className="link tiny" href={`/repo/${item.repoFullName}`}>
                    进入深读 →
                  </Link>
                </div>
              </article>
            );
          })}
        </section>
      ))}
    </>
  );
}
