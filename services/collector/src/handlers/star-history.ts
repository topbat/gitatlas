/**
 * star-history：日粒度 star 曲线回填（PRODUCT-PLAN-v2 §9.1 / ARCHITECTURE §4.2）。
 *
 * 复用 client.backfillStarHistory：它已经处理了「周聚合 → 逐日累减 → upsert
 * metrics_daily(source=stargazers_history)」以及分页/ETag。handler 只负责参数与
 * 「本轮到底写没写」的如实回报。
 *
 * 注意：304 命中时 client 返回 notModified=true，此时**一行都不该写**——
 * 旧代码容易把空数组当成「没有 star 历史」并写入 0，那是数据事故的起点。
 */

import type { TaskContext, TaskHandlerResult } from "../task-types.js";

export async function starHistoryHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  const repo = ctx.repo;
  if (!repo) throw new Error("star-history 需要仓库上下文");

  const maxPages = numberOrUndefined(ctx.payload.maxPages);
  const result = await ctx.client.backfillStarHistory(repo.owner, repo.name, {
    maxPages,
  });

  if (result.notModified) {
    return { skipped: true, reason: "ETag 304：star 历史未变化，本轮无写入", written: 0 };
  }

  return {
    written: result.daysUpserted,
    details: {
      pagesFetched: result.pagesFetched,
      daysUpserted: result.daysUpserted,
      window: result.window,
      residualStars: result.residualStars,
    },
  };
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}
