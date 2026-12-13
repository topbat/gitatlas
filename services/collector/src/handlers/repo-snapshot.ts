/**
 * repo-snapshot：刷新仓库主档 + 当日 star 快照（PRODUCT-PLAN-v2 §9.1）。
 *
 * 输入：ctx.repo（由 runner 按 repoFullName 从 repos 表解析）
 * 输出：repos（upsert，冲突键 github_id）、metrics_daily（当日一行）、
 *       repo_events（仅 archived 状态变化时追加）
 *
 * 为什么 archived 要写事件：订阅者关心的不是「今天星数多少」，而是「仓库归档了」。
 * 事件流是通知匹配的唯一入口，快照本身不是事件，只有状态跃迁才是。
 */

import { sql } from "drizzle-orm";
import { metricsDaily, repoEvents } from "@gitatlas/db";
import type { TaskContext, TaskHandlerResult } from "../task-types.js";
import { utcDay } from "./support.js";

export async function repoSnapshotHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  // 首次收录时仓库还不在库里，ctx.repo 为 null——这正是本任务要解决的，
  // 因此 owner/name 一律取自 ctx，而不是从 repos 行反查。
  const owner = ctx.owner ?? ctx.repo?.owner;
  const name = ctx.name ?? ctx.repo?.name;
  if (!owner || !name) throw new Error("repo-snapshot 需要 owner/name 仓库上下文");

  const row = await ctx.client.getRepoMeta(owner, name);
  const day = utcDay(ctx.now());

  // 当日 star 快照：stars 是累计权威值；stars_delta 由 metrics-rollup 回填，
  // 这里不猜（「昨天没有行」时 delta 应为 null 而不是全量星数）。
  await ctx.db
    .insert(metricsDaily)
    .values({ repoId: row.id, dt: day, stars: row.stars, source: "api" })
    .onConflictDoUpdate({
      target: [metricsDaily.repoId, metricsDaily.dt],
      set: { stars: sql`excluded.stars`, source: sql`excluded.source` },
    });

  let written = 1;
  if (row.archived) {
    await ctx.db
      .insert(repoEvents)
      .values({
        repoId: row.id,
        type: "archive",
        payload: { archived: true, fullName: row.fullName },
        occurredAt: ctx.now(),
        // 同一仓库同一天最多一条归档事件；重复快照不会给订阅者发第二条通知
        dedupeKey: `${row.id}:archive:${day}`,
      })
      .onConflictDoNothing({ target: repoEvents.dedupeKey });
    written += 1;
  }

  // 主档的 tier 由收录流程维护，这里只回报，不改写。
  return {
    written,
    details: {
      stars: row.stars,
      forks: row.forks,
      archived: row.archived,
      // 首次收录时 ctx.repo 为 null，tier 来自刚 upsert 的主档
      tier: ctx.repo?.tier ?? row.tier,
      day,
    },
  };
}
