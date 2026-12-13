/**
 * releases：release 增量入库 + 事件追加（PRODUCT-PLAN-v2 §9.1 / §9.4）。
 *
 * 闭环链路的第一段：releases 入库 → repo_events(release) → diff-worker 摘要 →
 * 订阅匹配 → 通知。M1 只负责前两段，但幂等键必须一次定对：
 * - releases 用 (repo_id, tag) 唯一；
 * - 事件用 `{repoId}:release:{tag}` 唯一，重复投递不会给订阅者发两次。
 *
 * 失败语义：breaking 规则解析失败不应阻断入库（handler 只在解析成功时写
 * breaking=true/false；client 的 isBreaking 是纯函数，不会抛）。
 */

import { sql } from "drizzle-orm";
import { releases, repoEvents } from "@gitatlas/db";
import type { TaskContext, TaskHandlerResult } from "../task-types.js";

export async function releasesHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  const repo = ctx.repo;
  if (!repo) throw new Error("releases 需要仓库上下文");

  const since = typeof ctx.payload.since === "string" ? ctx.payload.since : undefined;
  const parsed = await ctx.client.listReleases(repo.owner, repo.name, {
    since,
    perPage: numberOrUndefined(ctx.payload.perPage),
  });

  // published_at 为空的 release（draft 历史数据）无法进时间轴：releases.published_at NOT NULL。
  // 这里显式跳过并计数，而不是塞一个 now() 伪造发布时间。
  const dated = parsed.filter((release) => release.publishedAt !== null);
  const skippedUndated = parsed.length - dated.length;

  for (const release of dated) {
    // client 已保证 tag/published_at 存在；publishedAt 在这一分支里必不为 null
    const publishedAt = new Date(release.publishedAt as string);
    const result = await ctx.db
      .insert(releases)
      .values({
        repoId: repo.id,
        tag: release.tag,
        publishedAt,
        breaking: release.breaking,
        summary: release.name,
        detail: null,
      })
      .onConflictDoUpdate({
        target: [releases.repoId, releases.tag],
        set: {
          publishedAt: sql`excluded.published_at`,
          breaking: sql`excluded.breaking`,
          summary: sql`excluded.summary`,
        },
      })
      .returning({ id: releases.id });

    // 事件只在「首次看到这个 tag」时产生；重复轮询走 onConflictDoNothing。
    // occurredAt 用发布时间而不是入库时间，端到端新鲜度才有意义。
    await ctx.db
      .insert(repoEvents)
      .values({
        repoId: repo.id,
        type: "release",
        payload: {
          tag: release.tag,
          name: release.name,
          breaking: release.breaking,
          releaseId: result[0]?.id ?? null,
        },
        occurredAt: publishedAt,
        dedupeKey: `${repo.id}:release:${release.tag}`,
      })
      .onConflictDoNothing({ target: repoEvents.dedupeKey });
  }

  return {
    written: dated.length,
    skipped: dated.length === 0 ? true : undefined,
    reason: dated.length === 0 ? "上游暂无 release（或 ETag 304 未变化）" : undefined,
    details: { fetched: parsed.length, skippedUndated, since: since ?? null },
  };
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}
