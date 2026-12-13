/**
 * 其余 9 个任务的骨架（PRODUCT-PLAN-v2 §9.1）。
 *
 * 纪律：**没有实现就不写库、不编数字**。这些 handler 一律返回 skipped，
 * 看板会显示 `status=skipped + reason=M1 未实现…`；runner 不会把它们算作失败
 * （不进成功率分母、不进 DLQ），因此不会用假数据把红线刷绿。
 *
 * 每个 TODO 都写清「接哪个源、写哪张表、幂等键是什么」，M2 的实现者不需要重读计划。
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
 * TODO(M2)：GraphQL contributors(first:100, after) 分页。
 * 写 contributors（repo_id, login 唯一）与 contributor_stats（repo_id + window_start），
 * 计算 bus_factor / top1_share / commits_90d；中断时按已取页入库（计划 §9.1）。
 */
export async function contributorsHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(
    ctx.task,
    "GraphQL contributors 分页 → contributors + contributor_stats；contributors 表未建（M2）",
  );
}

/**
 * TODO(M2)：pushed_at 变化时取 git trees（或 GitHub contents API）解析
 * package.json / pyproject.toml / Cargo.toml / go.mod。
 * 写 repo_deps，幂等键 repo_id + tree_sha；表尚未在 schema 中。
 */
export async function manifestDepsHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(
    ctx.task,
    "git trees 解析 manifest → repo_deps（repo_id + tree_sha）；表未建（M2）",
  );
}

/**
 * TODO(M2)：ecosyste.ms dependents_count（CC BY-SA，需在页面标注来源）。
 * 写 dependents_count(repo_id, source) PK；源宕机必须标 source_unavailable 并显示「—」，
 * 绝不能写 0（docs/ARCHITECTURE.md §4.4 降级原则）。
 */
export async function dependentsHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(
    ctx.task,
    "ecosyste.ms → dependents_count(repo_id, source)；源失败显示 — 而非 0",
  );
}

/**
 * TODO(M2)：npm registry / pypistats / crates.io 三源下载量。
 * 写 downloads 聚合（pkg + date 幂等）；PyPI 2026-08-24 口径断裂需在 UI 标注
 * （docs/METRICS.md §1.2），不能直接算同比。
 */
export async function pkgDownloadsHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(
    ctx.task,
    "npm/PyPI/crates 下载量 → downloads(pkg, date)；注意 PyPI 口径断点",
  );
}

/**
 * TODO(M2)：GitHub Advisory DB + OSV 批量查询。
 * 写 advisories（GHSA/CVE 主键）与 repo_advisories（repo_id + advisory_id 唯一），
 * 并对每个新公告追加 repo_events(type=advisory)，供订阅与端到端新鲜度使用。
 */
export async function advisoriesHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(
    ctx.task,
    "GH Advisory + OSV → advisories / repo_advisories + repo_events(advisory)",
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
 * TODO(M2)：读 metrics_daily + 事件流，调 packages/shared/ranking.ts 的
 * shrunkGrowth/rankScore 生成 trend_boards + trend_entries(why_factors)。
 * 硬约束：重算失败保留上一版榜单，不空窗；as_of 必须与快照行同源。
 */
export async function rankingsRecomputeHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  return notImplemented(
    ctx.task,
    "shared/ranking 计算 → trend_boards + trend_entries；失败保留上一版",
  );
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
