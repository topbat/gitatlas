/**
 * 采集任务的公共类型（handler 签名）。
 *
 * 放在 tasks.ts 之外是为了打断循环依赖：tasks.ts 组装注册表 → import handlers，
 * 而 handlers 需要 TaskContext 类型。类型模块没有任何运行时代码，谁都可以依赖它。
 */

import type { CollectPriority, CollectTaskName, CollectTaskSpec } from "@gitatlas/shared";
import type { CollectorDb, GitHubClient } from "./client.js";

/** handler 可用的仓库上下文；纯计算任务（榜单/rollup）为 null。 */
export interface TaskRepo {
  id: number;
  fullName: string;
  githubId: number;
  tier: "A" | "B" | "C";
  owner: string;
  name: string;
}

export interface TaskContext {
  /** 静态规格，handler 可读 payload 之外的约束（timeoutMs 等） */
  task: CollectTaskSpec;
  db: CollectorDb;
  /** 复用同一个客户端实例，内存 ETag 命中率才不会因任务切换归零 */
  client: GitHubClient;
  /**
   * 已入库的仓库行；repo-snapshot 是「建档任务」，首次运行时仓库还不在库里，
   * 此时为 null（handler 用下面的 fullName/owner/name 工作）。
   */
  repo: TaskRepo | null;
  /** 目标仓库 `owner/name`；纯计算任务为 null */
  repoFullName: string | null;
  owner: string | null;
  name: string | null;
  /** 任务输入（幂等键之外的可选参数，如 maxPages / since）；重放时原样回放 */
  payload: Record<string, unknown>;
  now: () => Date;
  /** 超时/优雅退出时触发；handler 若做长循环应主动检查 */
  signal: AbortSignal;
  log: (message: string) => void;
}

export interface TaskHandlerResult {
  /**
   * true = 本轮明确「无写入」（配额降级之外的正常跳过：304、源暂无数据、
   * 或 M1 尚未实现的骨架）。runner 记 status=skipped，不进成功率分母，也不进 DLQ。
   */
  skipped?: boolean;
  /** 跳过/告警的人类可读原因，直接进看板 */
  reason?: string;
  /** 本轮写入/更新的行数（看板「当日新增行数」） */
  written?: number;
  /** 结构化摘要，进 collection_runs? 不入库，仅日志/返回值 */
  details?: Record<string, unknown>;
}

export type TaskHandler = (ctx: TaskContext) => Promise<TaskHandlerResult>;

/** 重试策略：指数退避 + 抖动；maxAttempts 来自任务规格。 */
export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** 抖动比例 0..1：delay * (1 - jitter + jitter*2*random) */
  jitter: number;
}

export interface TaskDefinition extends CollectTaskSpec {
  priority: CollectPriority;
  name: CollectTaskName;
  /** true 时 runner 必须先按 repoFullName 找到 repos 行，否则 not_found */
  requiresRepo: boolean;
  /**
   * true = 该任务是「建档者」，允许目标仓库尚未入库。
   * 目前只有 repo-snapshot：它负责创建 repos 行，若也要求先有行就永远跑不起来。
   */
  bootstrapsRepo: boolean;
  handler: TaskHandler;
  retry: RetryPolicy;
}
