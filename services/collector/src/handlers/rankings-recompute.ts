/**
 * rankings-recompute：每小时重算 6 个榜单并写 `ranking_snapshots`。
 *
 * 逐榜 `loadBoardData → computeBoard → persistBoard(db, board, items, todayUTC)`：
 * - 空数据不是错误：该榜写空（清掉当日淘汰行），handler 仍返回 ok；
 * - 单个榜失败不拖垮其它榜；全部跑完后若有失败，抛错让 runner 记 failed + DLQ；
 * - 幂等：同一天重复跑按 `(board, dt, repo_id)` upsert，行数稳定。
 */

import {
  RankingsRecomputeError,
  recomputeAllBoards,
  type RecomputeOutcome,
} from "@gitatlas/rankings";
import type { TaskContext, TaskHandler, TaskHandlerResult } from "../task-types.js";

/** 可注入的重算函数（测试用它模拟「某一榜失败」而不必真的打坏 DB）。 */
export type RankingsRecomputeRunner = (
  db: TaskContext["db"],
  options: { now: Date },
) => Promise<RecomputeOutcome>;

const defaultRunner: RankingsRecomputeRunner = (db, options) =>
  // CollectorDb 与 @gitatlas/db 的 Db 是同一 drizzle 句柄的两种泛型别名
  //（collector 为解耦 driver 用了更宽的 PgDatabase 类型），运行时完全一致。
  recomputeAllBoards(db as unknown as Parameters<typeof recomputeAllBoards>[0], options);

export function makeRankingsRecomputeHandler(
  run: RankingsRecomputeRunner = defaultRunner,
): TaskHandler {
  return async (ctx: TaskContext): Promise<TaskHandlerResult> => {
    try {
      const outcome = await run(ctx.db, { now: ctx.now() });

      // 空榜也要留下 0，让看板能区分「跑过但无数据」与「任务没跑」。
      const boards = outcome.boards.map((b) => ({ board: b.board, count: b.count }));
      ctx.log(
        `[rankings] ${outcome.dt} 重算完成：` +
          boards.map((b) => `${b.board}=${b.count}`).join(", "),
      );

      return {
        written: outcome.written,
        details: {
          dt: outcome.dt,
          boards,
          written: outcome.written,
          removed: outcome.removed,
        },
      };
    } catch (error) {
      const failed =
        error instanceof RankingsRecomputeError
          ? error.outcome.failed.map((f) => f.board)
          : [];
      ctx.log(
        `[rankings] 重算失败` +
          (failed.length > 0 ? `（失败榜：${failed.join(", ")}）` : "") +
          `：${error instanceof Error ? error.message : String(error)}`,
      );
      // 原样抛给 runner：终态 failed → collection_runs + dead_letters（保留 payload 可重放）
      throw error;
    }
  };
}

export const rankingsRecomputeHandler = makeRankingsRecomputeHandler();
