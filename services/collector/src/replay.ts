/**
 * 死信重放（PRODUCT-PLAN-v2 §9.2「管理台一键重放」）。
 *
 * 幂等靠「认领」而不是「先查后跑」：并发两次重放请求时，只有一个能把
 * resolved=false 改成 true，另一个立刻拿到 already_replayed——不会同一个
 * release 被重放两次、给订阅者发两封通知。
 *
 * 重放失败会**撤销认领**，让死信仍然可见、可以再试；这样「重放按钮」永远
 * 反映真实状态，而不是点一次就永久消失。
 */

import { and, eq } from "drizzle-orm";
import { deadLetters } from "@gitatlas/db";
import type { CollectorDb } from "./client.js";
import type { RunTaskInput, RunRecord } from "./runner.js";
import { getCollectTask } from "./tasks.js";

export interface ReplayDeps {
  db: CollectorDb;
  /** 注入执行器（通常是 `(input) => runTask(runnerOptions, input)`），便于测试 */
  run: (input: RunTaskInput) => Promise<RunRecord>;
  now?: () => Date;
}

export type ReplayOutcome =
  | { status: "replayed"; deadLetterId: number; run: RunRecord }
  | { status: "already_replayed"; deadLetterId: number; runId: number | null }
  | { status: "not_found"; deadLetterId: number }
  | { status: "unknown_task"; deadLetterId: number; task: string }
  | { status: "failed"; deadLetterId: number; run: RunRecord };

/** 调用方拿到的死信 payload 结构（runner 写入时保证）。 */
export interface DeadLetterPayload {
  repoFullName?: string | null;
  options?: Record<string, unknown>;
}

export async function replayDeadLetter(
  deps: ReplayDeps,
  deadLetterId: number,
): Promise<ReplayOutcome> {
  const now = deps.now ?? (() => new Date());
  const [letter] = await deps.db
    .select()
    .from(deadLetters)
    .where(eq(deadLetters.id, deadLetterId))
    .limit(1);

  if (!letter) return { status: "not_found", deadLetterId };
  if (letter.resolved || letter.replayedRunId !== null) {
    return { status: "already_replayed", deadLetterId, runId: letter.replayedRunId ?? null };
  }

  // 认领：原子条件更新，输掉竞争的请求拿到 0 行
  const [claimed] = await deps.db
    .update(deadLetters)
    .set({ resolved: true, replayedAt: now() })
    .where(and(eq(deadLetters.id, deadLetterId), eq(deadLetters.resolved, false)))
    .returning({ id: deadLetters.id });
  if (!claimed) {
    return { status: "already_replayed", deadLetterId, runId: null };
  }

  const task = getCollectTask(letter.task);
  if (!task) {
    // 任务已从注册表移除：撤销认领，让死信继续暴露（而不是假装处理过）
    await releaseClaim(deps.db, deadLetterId);
    return { status: "unknown_task", deadLetterId, task: letter.task };
  }

  const payload = (letter.payload ?? {}) as DeadLetterPayload;
  const run = await deps.run({
    task,
    repoFullName: payload.repoFullName ?? null,
    payload: payload.options ?? {},
  });

  if (run.status === "failed") {
    await releaseClaim(deps.db, deadLetterId);
    return { status: "failed", deadLetterId, run };
  }

  await deps.db
    .update(deadLetters)
    .set({ replayedRunId: run.runId, replayedAt: now() })
    .where(eq(deadLetters.id, deadLetterId));
  return { status: "replayed", deadLetterId, run };
}

async function releaseClaim(db: CollectorDb, id: number): Promise<void> {
  await db
    .update(deadLetters)
    .set({ resolved: false, replayedAt: null })
    .where(eq(deadLetters.id, id));
}
