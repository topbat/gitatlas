/**
 * 采集任务注册表（PRODUCT-PLAN-v2 §9.1 的 14 个任务）。
 *
 * 调度元数据（名字/cron/优先级/超时/投递上限/幂等键）来自 `@gitatlas/shared`
 * 的 COLLECT_TASKS——看板与调度器必须读同一份，否则「看板显示 6 小时后跑、
 * 实际 24 小时后才跑」这种事故迟早发生。本文件负责把 handler 与重试策略挂上去。
 *
 * 不在模块加载时启动任何东西：scheduler 是工厂（见 scheduler.ts），
 * CLI / API / 测试各自决定生命周期。
 */

import { COLLECT_TASKS, isValidCron, type CollectTaskName } from "@gitatlas/shared";
import type { RetryPolicy, TaskDefinition, TaskHandler } from "./task-types.js";
import { repoSnapshotHandler } from "./handlers/repo-snapshot.js";
import { starHistoryHandler } from "./handlers/star-history.js";
import { releasesHandler } from "./handlers/releases.js";
import { commitsStatsHandler } from "./handlers/commits-stats.js";
import { issuesPrsHandler } from "./handlers/issues-prs.js";
import {
  hfModelsHandler,
  metricsRollupHandler,
} from "./handlers/skeleton.js";
import { analyzeHandler } from "./handlers/analyze.js";
import { manifestDepsHandler } from "./handlers/manifest-deps.js";
import { contributorsHandler } from "./handlers/contributors.js";
import { dependentsHandler } from "./handlers/dependents.js";
import { pkgDownloadsHandler } from "./handlers/pkg-downloads.js";
import { advisoriesHandler } from "./handlers/advisories.js";
import { rankingsRecomputeHandler } from "./handlers/rankings-recompute.js";

/**
 * 需要仓库上下文的 12 个任务。两个例外是纯计算任务：
 * rankings-recompute / metrics-rollup 扫全表，不绑定单个仓库。
 */
const REPO_SCOPED_TASKS = new Set<CollectTaskName>([
  "repo-snapshot",
  "star-history",
  "releases",
  "commits-stats",
  "issues-prs",
  "contributors",
  "manifest-deps",
  "dependents",
  "pkg-downloads",
  "advisories",
  "hf-models",
  "analyze",
]);

/**
 * handler 映射用 Record<CollectTaskName, …> 强制穷尽：
 * 计划新增第 15 个任务时，这里不补 handler 会直接编译失败，而不是运行时 404。
 */
const HANDLERS: Record<CollectTaskName, TaskHandler> = {
  "repo-snapshot": repoSnapshotHandler,
  "star-history": starHistoryHandler,
  releases: releasesHandler,
  "commits-stats": commitsStatsHandler,
  "issues-prs": issuesPrsHandler,
  contributors: contributorsHandler,
  "manifest-deps": manifestDepsHandler,
  dependents: dependentsHandler,
  "pkg-downloads": pkgDownloadsHandler,
  advisories: advisoriesHandler,
  "hf-models": hfModelsHandler,
  "rankings-recompute": rankingsRecomputeHandler,
  "metrics-rollup": metricsRollupHandler,
  analyze: analyzeHandler,
};

/**
 * 「建档任务」：允许目标仓库尚未入库。只有 repo-snapshot——
 * 它的职责就是创建 repos 行，要求它先存在等于死锁。
 */
const BOOTSTRAP_TASKS = new Set<CollectTaskName>(["repo-snapshot"]);

/**
 * 重试节奏：1s 起，指数增长，封顶 1 分钟，25% 抖动。
 * 抖动的作用不是「礼貌」，而是避免 14 个任务在整点同时撞配额后同一毫秒重试。
 */
const DEFAULT_RETRY: Omit<RetryPolicy, "maxAttempts"> = {
  baseDelayMs: 1_000,
  maxDelayMs: 60_000,
  jitter: 0.25,
};

/** 完整注册表；顺序与 shared/COLLECT_TASKS 一致（即链路顺序）。 */
export const COLLECTOR_TASKS: readonly TaskDefinition[] = COLLECT_TASKS.map((spec) => ({
  ...spec,
  requiresRepo: REPO_SCOPED_TASKS.has(spec.name),
  bootstrapsRepo: BOOTSTRAP_TASKS.has(spec.name),
  handler: HANDLERS[spec.name],
  retry: { ...DEFAULT_RETRY, maxAttempts: spec.maxAttempts },
}));

/** 按名字取任务；未知名字返回 undefined（调用方给 404，不抛）。 */
export function getCollectTask(name: string): TaskDefinition | undefined {
  return COLLECTOR_TASKS.find((task) => task.name === name);
}

export const COLLECTOR_TASK_COUNT = COLLECTOR_TASKS.length;

/**
 * 自检：任务数、名字唯一、cron 可解析、P0 任务必须存在。
 * scheduler.start() 与测试都会调用；配置错误应该启动时炸，而不是静默不调度。
 */
export function assertCollectTaskCatalog(
  tasks: readonly TaskDefinition[] = COLLECTOR_TASKS,
  options: { requireFullCatalog?: boolean } = {},
): void {
  const requireFullCatalog = options.requireFullCatalog ?? true;
  if (requireFullCatalog && tasks.length !== 14) {
    throw new Error(`采集任务必须是 14 个，当前 ${tasks.length} 个`);
  }
  if (tasks.length === 0) throw new Error("采集任务注册表为空");
  const names = new Set<string>();
  for (const task of tasks) {
    if (names.has(task.name)) throw new Error(`任务名重复：${task.name}`);
    names.add(task.name);
    if (task.crons.length === 0) throw new Error(`任务 ${task.name} 没有 cron`);
    for (const cron of task.crons) {
      if (!isValidCron(cron)) throw new Error(`任务 ${task.name} 的 cron 非法：${cron}`);
    }
    if (task.maxAttempts < 1) throw new Error(`任务 ${task.name} 的 maxAttempts 必须 ≥ 1`);
    if (task.timeoutMs <= 0) throw new Error(`任务 ${task.name} 的 timeoutMs 必须 > 0`);
  }
  if (!tasks.some((task) => task.priority === "P0")) {
    throw new Error("至少需要一个 P0 任务，否则配额降级时全站停摆");
  }
}
