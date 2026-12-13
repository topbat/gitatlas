/**
 * 采集任务目录（docs/PRODUCT-PLAN-v2.md §9.1「14 任务 × 全字段」）。
 *
 * 这里只放**调度元数据**：名字、cron、优先级、超时、重试上限、幂等键口径。
 * 真正的 handler 在 `services/collector/src/tasks.ts`——因为 handler 依赖 GitHub
 * 客户端与 drizzle，不能塞进 shared；但看板（apps/api）也要回答「14 个任务分别是谁、
 * 下次什么时候跑」，所以元数据必须只有一处定义，否则看板与调度器会各说各话。
 *
 * 约定：
 * - cron 一律按 **UTC** 解释（服务器时区不影响调度）；
 * - 同一任务允许多条 cron（分层刷新，如 repo-snapshot 的每日 + Top 5k 每 6 小时）；
 * - `maxAttempts` 是该任务的总投递次数（含首次），与计划中的「5 次→DLQ」对齐；
 * - P0/P1/P2 只用于配额降级：≥85% 只跑 P0/P1，≥95% 只跑 P0（见 collector/quota.ts）。
 */

export type CollectTaskName =
  | "repo-snapshot"
  | "star-history"
  | "releases"
  | "commits-stats"
  | "issues-prs"
  | "contributors"
  | "manifest-deps"
  | "dependents"
  | "pkg-downloads"
  | "advisories"
  | "hf-models"
  | "rankings-recompute"
  | "metrics-rollup"
  | "analyze";

export type CollectPriority = "P0" | "P1" | "P2";

export interface CollectTaskSpec {
  name: CollectTaskName;
  /** UTC cron 表达式；一个任务可有多条（分层刷新） */
  crons: readonly string[];
  /** 是否除 cron 外还由事件触发（push 检测 / 新仓入回填队列） */
  eventDriven: boolean;
  priority: CollectPriority;
  /** 单次执行的硬超时（毫秒）；超时按 errorKind=timeout 进重试 */
  timeoutMs: number;
  /** 总投递次数（含首次）；终态失败进 dead_letters */
  maxAttempts: number;
  /** 看板/文档用的一句话说明 */
  description: string;
  /** 幂等键口径（计划 §9.1 最后一列），写库必须按此 ON CONFLICT */
  idempotencyKey: string;
}

/**
 * 14 个任务的全集。数组顺序即看板展示顺序（按数据链路：快照 → 历史 → 明细 → 生态 → 派生）。
 * 改这里等于改调度与看板，务必同步 `docs/PRODUCT-PLAN-v2.md` §9.1。
 */
export const COLLECT_TASKS: readonly CollectTaskSpec[] = [
  {
    name: "repo-snapshot",
    // 每日全量；Top 5k 另跑 6 小时一次（分层刷新在候选池侧过滤，cron 只负责节拍）
    crons: ["0 3 * * *", "0 */6 * * *"],
    eventDriven: false,
    priority: "P0",
    timeoutMs: 30_000,
    maxAttempts: 5,
    description: "REST /repos（ETag）刷新仓库主档与当日 star 快照",
    idempotencyKey: "repo_id + 快照日",
  },
  {
    name: "star-history",
    crons: ["0 4 * * *"],
    eventDriven: true,
    priority: "P0",
    timeoutMs: 180_000,
    maxAttempts: 5,
    description: "stargazers/history 日粒度回填；新仓入回填队列",
    idempotencyKey: "repo_id + week_page",
  },
  {
    name: "releases",
    crons: ["*/15 * * * *"],
    eventDriven: false,
    priority: "P0",
    timeoutMs: 30_000,
    maxAttempts: 5,
    description: "REST /releases 增量入库 + release 事件追加",
    idempotencyKey: "repo_id + tag_name",
  },
  {
    name: "commits-stats",
    crons: ["0 * * * *"],
    eventDriven: false,
    priority: "P1",
    timeoutMs: 120_000,
    maxAttempts: 5,
    description: "近 7 天提交按日聚合，写 metrics_daily.commits",
    idempotencyKey: "repo_id + ISO week",
  },
  {
    name: "issues-prs",
    crons: ["0 * * * *"],
    eventDriven: false,
    priority: "P1",
    timeoutMs: 120_000,
    maxAttempts: 5,
    description: "open issue / PR 拆分计数，刷新 repos.open_issues",
    idempotencyKey: "issue_id + updated_at",
  },
  {
    name: "contributors",
    crons: ["0 5 * * 1"],
    eventDriven: false,
    priority: "P1",
    timeoutMs: 300_000,
    maxAttempts: 5,
    description: "贡献者与 90 天活跃度（bus factor 输入）",
    idempotencyKey: "repo_id + week",
  },
  {
    name: "manifest-deps",
    crons: ["0 6 * * 1"],
    eventDriven: true,
    priority: "P2",
    timeoutMs: 120_000,
    maxAttempts: 3,
    description: "pushed_at 变化触发 git trees 解析依赖清单",
    idempotencyKey: "repo_id + tree_sha",
  },
  {
    name: "dependents",
    crons: ["0 5 * * *"],
    eventDriven: false,
    priority: "P2",
    timeoutMs: 60_000,
    maxAttempts: 3,
    description: "ecosyste.ms / deps.dev 被依赖数（源宕机标 source_unavailable）",
    idempotencyKey: "repo_id + date",
  },
  {
    name: "pkg-downloads",
    crons: ["30 5 * * *"],
    eventDriven: false,
    priority: "P2",
    timeoutMs: 60_000,
    maxAttempts: 3,
    description: "npm / PyPI / crates 下载量聚合",
    idempotencyKey: "pkg + date",
  },
  {
    name: "advisories",
    crons: ["0 6 * * *"],
    eventDriven: false,
    priority: "P0",
    timeoutMs: 120_000,
    maxAttempts: 3,
    description: "GitHub Advisory + OSV 漏洞公告（安全口径优先于时效优化）",
    idempotencyKey: "advisory_id（GHSA/CVE）",
  },
  {
    name: "hf-models",
    crons: ["0 * * * *"],
    eventDriven: false,
    priority: "P2",
    timeoutMs: 60_000,
    maxAttempts: 3,
    description: "Hugging Face API 组织雷达输入",
    idempotencyKey: "model_id + hour",
  },
  {
    name: "rankings-recompute",
    crons: ["0 * * * *"],
    eventDriven: false,
    priority: "P1",
    timeoutMs: 600_000,
    maxAttempts: 5,
    description: "小时级榜单重算（失败保留上一版，不空窗）",
    idempotencyKey: "board_key + as_of_hour",
  },
  {
    name: "metrics-rollup",
    crons: ["0 2 * * *"],
    eventDriven: false,
    priority: "P1",
    timeoutMs: 900_000,
    maxAttempts: 5,
    description: "L1/L2 汇总为 metrics_daily 派生指标",
    idempotencyKey: "repo_id + date + metric_version",
  },
  {
    name: "analyze",
    crons: ["0 7 * * 6"],
    eventDriven: true,
    priority: "P1",
    timeoutMs: 1_800_000,
    maxAttempts: 3,
    description: "代码分析（diagram_ir / chunks / 派生任务）",
    idempotencyKey: "repo_id + commit_sha",
  },
];

/** 名字 → 规格；看板与调度器共用。 */
export function getCollectTaskSpec(name: string): CollectTaskSpec | undefined {
  return COLLECT_TASKS.find((task) => task.name === name);
}

/** 14 个任务名的字面量列表（测试与看板校验完整性）。 */
export const COLLECT_TASK_NAMES = COLLECT_TASKS.map((task) => task.name);

/** 配额降级时的优先级序（数值越小越优先）。 */
export const PRIORITY_ORDER: Record<CollectPriority, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
};
