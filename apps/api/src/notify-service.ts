/**
 * 站内通知服务（M3）。
 *
 * 事件表 `repo_events` 是事实，`notifications` 只是对某个订阅者的投递投影：
 * - `(userId, eventId)` 唯一 + `onConflictDoNothing` → fanout 天然幂等；
 * - 列表读取前做一次增量 fanout，保证新事件不用额外定时任务也能出现；
 * - 未读数独立统计，不受分页影响；
 * - 空态必须说明原因（没订阅 / 没事件 / 本页为空），不把空列表当“全部已读”。
 */
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "@gitatlas/db";
import { notifications, repoEvents, repos, subscriptions } from "@gitatlas/db";
import {
  notificationCopy,
  type MarkReadResponse,
  type NotificationList,
  type NotificationType,
  type NotificationView,
} from "@gitatlas/shared";

export type FanoutInput = { userId: string; limit?: number };

function asPayload(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * 把该用户订阅仓库中尚未投影的 repo_events 写进 notifications。
 * 返回本次实际插入行数；第二次调用返回 0。
 */
export async function fanoutNotifications(
  db: Db,
  { userId, limit = 200 }: FanoutInput,
): Promise<number> {
  const rows = await db
    .select({
      eventId: repoEvents.id,
      repoId: repoEvents.repoId,
      repoFullName: repos.fullName,
      type: repoEvents.type,
      payload: repoEvents.payload,
      occurredAt: repoEvents.occurredAt,
    })
    .from(repoEvents)
    .innerJoin(
      subscriptions,
      and(eq(subscriptions.repoId, repoEvents.repoId), eq(subscriptions.userId, userId)),
    )
    .innerJoin(repos, eq(repos.id, repoEvents.repoId))
    .leftJoin(
      notifications,
      and(eq(notifications.userId, userId), eq(notifications.eventId, repoEvents.id)),
    )
    .where(isNull(notifications.id))
    .orderBy(desc(repoEvents.occurredAt), desc(repoEvents.id))
    .limit(limit);

  if (rows.length === 0) return 0;

  const values = rows.map((row) => {
    const copy = notificationCopy(
      row.type as NotificationType,
      row.repoFullName,
      asPayload(row.payload),
    );
    return {
      userId,
      repoId: row.repoId,
      eventId: row.eventId,
      type: row.type,
      channel: "web",
      title: copy.title,
      body: copy.body,
      url: copy.url,
      occurredAt: row.occurredAt,
    };
  });

  const inserted = await db
    .insert(notifications)
    .values(values)
    .onConflictDoNothing({ target: [notifications.userId, notifications.eventId] })
    .returning({ id: notifications.id });
  return inserted.length;
}

export type ListNotificationsInput = {
  userId: string;
  limit: number;
  before?: Date | null;
};

export async function listNotifications(
  db: Db,
  { userId, limit, before }: ListNotificationsInput,
): Promise<NotificationList> {
  const [subCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId));
  const hasSubscriptions = (subCount?.n ?? 0) > 0;

  // 列表即读：补投尚未投影的事件（幂等，失败也继续展示已投影内容）
  if (hasSubscriptions) {
    await fanoutNotifications(db, { userId });
  }

  const [agg] = await db
    .select({
      total: sql<number>`count(*)::int`,
      latest: sql<Date | string | null>`max(${notifications.occurredAt})`,
    })
    .from(notifications)
    .where(eq(notifications.userId, userId));
  const total = agg?.total ?? 0;

  const [unreadRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  const unread = unreadRow?.n ?? 0;

  const conds = [eq(notifications.userId, userId)];
  if (before) conds.push(lt(notifications.occurredAt, before));
  const rows = await db
    .select({
      id: notifications.id,
      repoId: notifications.repoId,
      repoFullName: repos.fullName,
      type: notifications.type,
      title: notifications.title,
      body: notifications.body,
      url: notifications.url,
      occurredAt: notifications.occurredAt,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
    })
    .from(notifications)
    .innerJoin(repos, eq(notifications.repoId, repos.id))
    .where(and(...conds))
    .orderBy(desc(notifications.occurredAt), desc(notifications.id))
    .limit(limit);

  const items: NotificationView[] = rows.map((row) => ({
    id: row.id,
    repoId: row.repoId,
    repoFullName: row.repoFullName,
    type: row.type as NotificationType,
    title: row.title,
    body: row.body,
    url: row.url,
    occurredAt: iso(row.occurredAt) ?? new Date(0).toISOString(),
    createdAt: iso(row.createdAt) ?? new Date(0).toISOString(),
    readAt: iso(row.readAt),
  }));

  const notes: string[] = [];
  const latest = iso(agg?.latest ?? null);
  const asOf = latest ?? new Date().toISOString();

  if (!hasSubscriptions) {
    notes.push("还没有订阅任何仓库：订阅后，仓库的 release / 安全公告才会出现在这里。");
  } else if (total === 0) {
    notes.push("已订阅仓库，但这些仓库还没有事件（repo_events 为空）。");
  }
  if (total === 0) {
    // asOf 是“查询时刻”，不是伪造的事件时间；必须让页面知道现在是空的。
    notes.push("暂无通知");
  }
  if (items.length === 0 && total > 0) {
    notes.push("本页为空：这一时间点之前没有更早的通知，历史通知仍可向前翻页。");
  }

  return { items, unread, asOf, notes };
}

export type MarkReadInput = {
  userId: string;
  ids?: number[];
  all?: boolean;
};

export async function markNotificationsRead(
  db: Db,
  { userId, ids, all }: MarkReadInput,
): Promise<MarkReadResponse> {
  const now = new Date();
  const conds = [eq(notifications.userId, userId), isNull(notifications.readAt)];
  if (!all) {
    const unique = [...new Set(ids ?? [])];
    conds.push(inArray(notifications.id, unique));
  }
  const updated = await db
    .update(notifications)
    .set({ readAt: now })
    .where(and(...conds))
    .returning({ id: notifications.id });

  const [unreadRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));

  return { ok: true, updated: updated.length, unread: unreadRow?.n ?? 0 };
}
