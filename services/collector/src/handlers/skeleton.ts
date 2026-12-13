/**
 * 尚未实现的 4 个任务骨架（PRODUCT-PLAN-v2 §9.1）：manifest-deps / hf-models /
 * metrics-rollup / analyze。
 *
 * 纪律：**没有实现就不写库、不编数字**。这些 handler 一律返回 skipped，
 * 看板会显示 `status=skipped + reason=M1 未实现…`；runner 不会把它们算作失败
 * （不进成功率分母、不进 DLQ），因此不会用假数据把红线刷绿。
 *
 * 每个 TODO 都写清「接哪个源、写哪张表、幂等键是什么」，后续实现者不需要重读计划。
 */

import type { TaskContext, TaskHandlerResult } from "../task-types.js";

/** 统一的未实现回报：reason 直接进看板，方便判断「是没实现还是源挂了」。 */
function notImplemented(task: TaskContext["task"], todo: string): TaskHandlerResult {
  return {
    skipped: true,
    reason: `M1 未实现：${task.name}`,
    written: 0,
    details: { todo },
  };
}

/**
 * TODO(M2)：pushed_at 变化时取 git trees（或 GitHub contents API）解析
 * package.json / pyproject.toml / Cargo.toml / go.mod。
 * 写 repo_deps，幂等键 repo_id + tree_sha；表已在 schema 中（0005）。
 */
export async function manifestDepsHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(
    ctx.task,
    "git trees 解析 manifest → repo_deps（repo_id + tree_sha）",
  );
}

/**
 * TODO(M2)：Hugging Face API 组织/模型雷达。
 * 写组织雷达输入表（model_id + hour 幂等）；M1 不建表，避免为了「有数据」
 * 先塞一张没有查询方的表。
 */
export async function hfModelsHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(ctx.task, "Hugging Face API → 组织雷达；表未建（M2）");
}

/**
 * TODO(M2)：L1/L2 汇总为 metrics_daily 的派生列（stars_delta、健康度/可学习性/使用度）。
 * 幂等键 repo_id + date + metric_version；口径见 docs/METRICS.md §2–§6。
 */
export async function metricsRollupHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(
    ctx.task,
    "metrics_daily/stars_delta + 评分派生 → repo_scores；口径见 METRICS.md",
  );
}

/**
 * TODO(M2)：git worktree（partial clone）→ services/analyzer 结构分析 →
 * diagram_ir / chunks + 级联派生任务。幂等键 repo_id + commit_sha；分析完删工作树。
 */
export async function analyzeHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(
    ctx.task,
    "partial clone → analyzer → diagram_ir / chunks（repo_id + commit_sha）",
  );
}
