/**
 * commits-stats：近 7 天提交按 UTC 日聚合，写 metrics_daily.commits。
 *
 * 口径说明（METRICS.md §2「Commits (52w) 采样估算」）：
 * 用 REST `/commits?since=…` 逐页取（最多 500 条）而不是 GraphQL `history`，
 * 原因是 Transport 当前只有 GET（GraphQL 需要 POST，M1 不为此改造传输层）。
 * 代价是「7 天内提交 >500 的仓库会被截断」——遇到截断时 `details.truncated=true`
 * 且**不写 0**，避免把采样不足伪装成「当天没有提交」。
 *
 * 幂等键：repo_id + 日期（metrics_daily 的唯一索引），重复跑只更新 commits 字段。
 */

import { sql } from "drizzle-orm";
import { metricsDaily } from "@gitatlas/db";
import { GITHUB_API_ROOT } from "../client.js";
import type { TaskContext, TaskHandlerResult } from "../task-types.js";
import { paginate, utcDay } from "./support.js";

interface RawCommit {
  sha?: string;
  commit?: { author?: { date?: string | null } | null; committer?: { date?: string | null } | null };
}

const WINDOW_DAYS = 7;
const MAX_PAGES = 5;

export async function commitsStatsHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  const repo = ctx.repo;
  if (!repo) throw new Error("commits-stats 需要仓库上下文");

  const until = ctx.now();
  const since = new Date(until.getTime() - WINDOW_DAYS * 86_400_000);
  const url =
    `${GITHUB_API_ROOT}/repos/${repo.owner}/${repo.name}/commits` +
    `?since=${encodeURIComponent(since.toISOString())}` +
    `&until=${encodeURIComponent(until.toISOString())}` +
    `&per_page=100`;

  const page = await paginate<RawCommit>(ctx.client, url, { maxPages: MAX_PAGES });
  if (page.notModified) {
    return { skipped: true, reason: "ETag 304：提交窗口未变化，本轮无写入", written: 0 };
  }

  const byDay = new Map<string, number>();
  for (const item of page.items) {
    const iso = item.commit?.author?.date ?? item.commit?.committer?.date ?? null;
    if (!iso) continue;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) continue;
    const day = utcDay(date);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
  }

  for (const [day, commits] of byDay) {
    await ctx.db
      .insert(metricsDaily)
      .values({ repoId: repo.id, dt: day, commits, source: "api" })
      .onConflictDoUpdate({
        target: [metricsDaily.repoId, metricsDaily.dt],
        // 只更新 commits：同一天可能已有 repo-snapshot 写的 stars，不能整行覆盖
        set: { commits: sql`excluded.commits` },
      });
  }

  return {
    written: byDay.size,
    skipped: byDay.size === 0 ? true : undefined,
    reason: byDay.size === 0 ? `${WINDOW_DAYS} 天内没有提交` : undefined,
    details: {
      commits: page.items.length,
      pages: page.pages,
      truncated: page.truncated,
      since: since.toISOString(),
      until: until.toISOString(),
    },
  };
}
