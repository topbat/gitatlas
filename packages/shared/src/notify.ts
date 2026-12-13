/**
 * 站内通知契约（M3，决策 §13-2：M3 只做站内；邮件/RSS 延后）。
 *
 * 一条通知 = 一条 `repo_events` 对某个订阅者的可见投影。事件表是事实，
 * 通知表是「投递结果」；两者用 eventId 关联，`(userId, eventId)` 唯一保证
 * 重复扇出不会给同一个人发两条。
 */
import { z } from "zod";

export const NOTIFICATION_TYPES = ["release", "advisory", "star", "archive", "commit"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** 渠道枚举先固定为站内；新增 email/rss 只扩展这个常量，不改事件模型 */
export const NOTIFICATION_CHANNELS = ["web"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NotificationViewSchema = z.object({
  id: z.number().int(),
  repoId: z.number().int(),
  repoFullName: z.string(),
  type: z.enum(NOTIFICATION_TYPES),
  title: z.string().min(1),
  /** 人话摘要；release 无摘要时为 null（页面回退事件 payload） */
  body: z.string().nullable(),
  url: z.string().nullable(),
  occurredAt: z.string(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
});
export type NotificationView = z.infer<typeof NotificationViewSchema>;

export const NotificationListSchema = z.object({
  items: z.array(NotificationViewSchema),
  /** 未读数（不受分页影响） */
  unread: z.number().int().nonnegative(),
  asOf: z.string(),
  /** 没有订阅 / 没有事件时说明原因，避免把空列表当「已全部读完」 */
  notes: z.array(z.string()),
});
export type NotificationList = z.infer<typeof NotificationListSchema>;

export const MarkReadResponseSchema = z.object({
  ok: z.literal(true),
  updated: z.number().int().nonnegative(),
  unread: z.number().int().nonnegative(),
});
export type MarkReadResponse = z.infer<typeof MarkReadResponseSchema>;

export const NOTIFICATION_PAGE_LIMIT = 50;

/** 事件 → 通知标题/正文的纯映射（服务端与测试共用，避免两处措辞漂移） */
export function notificationCopy(
  type: NotificationType,
  repoFullName: string,
  payload: Record<string, unknown> | null | undefined,
): { title: string; body: string | null; url: string | null } {
  const p = payload ?? {};
  const pick = (key: string): string | null => {
    const value = p[key];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const summary = pick("summary") ?? pick("title") ?? pick("message");
  const tag = pick("tag") ?? pick("version");
  const url = pick("url") ?? pick("htmlUrl");
  switch (type) {
    case "release":
      return {
        title: tag ? `${repoFullName} 发布了 ${tag}` : `${repoFullName} 有新版本`,
        body: summary ?? pick("name"),
        url,
      };
    case "advisory":
      return {
        title: pick("id")
          ? `${repoFullName} 命中了安全公告 ${pick("id")}`
          : `${repoFullName} 有新的安全公告`,
        body: summary ?? pick("severity"),
        url,
      };
    case "star":
      return { title: `${repoFullName} 的 star 有明显增长`, body: summary, url };
    case "archive":
      return { title: `${repoFullName} 已归档`, body: summary ?? "仓库进入只读状态", url };
    case "commit":
      return {
        title: `${repoFullName} 有新的重要提交`,
        body: summary ?? pick("sha"),
        url,
      };
    default:
      return { title: `${repoFullName} 有更新`, body: summary, url };
  }
}
