import {
  pgTable, serial, text, integer, boolean, timestamp, jsonb, real, date,
  uniqueIndex, index, bigint,
} from "drizzle-orm/pg-core";
import type { RankingBoard, RankingFactor } from "@gitatlas/shared";

/** 仓库主档（collector 落库） */
export const repos = pgTable(
  "repos",
  {
    id: serial("id").primaryKey(),
    githubId: bigint("github_id", { mode: "number" }).notNull(),
    fullName: text("full_name").notNull(),
    description: text("description"),
    primaryLanguage: text("primary_language"),
    stars: integer("stars").notNull().default(0),
    forks: integer("forks").notNull().default(0),
    openIssues: integer("open_issues").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    licenseSpdx: text("license_spdx"),
    topics: jsonb("topics").$type<string[]>().notNull().default([]),
    /**
     * 收录排名档：A = Top 5,000 / B = 5k–50k / C = 50k+（ARCHITECTURE §Tier）。
     * 只表示「收录深度」，不表示可运行度——可运行度见 runGrade。
     */
    tier: text("tier").$type<"A" | "B" | "C">().notNull().default("C"),
    /** 可运行度（VerificationResult.grade 的持久落点），未验证为 null 而不是猜一个 */
    runGrade: text("run_grade").$type<"A" | "B" | "C" | "D">(),
    /** 仓库级评分，权威值在 repo_scores；此处为最新一次计算的非规范化缓存 */
    healthScore: integer("health_score"),
    learnScore: integer("learn_score"),
    confidence: real("confidence"),
    /** 技术栈识别结果：{ items: [{ name, confidence }], version } */
    techStack: jsonb("tech_stack"),
    /** 产品分类（与 GitHub topics 分离） */
    categories: jsonb("categories").$type<string[]>().notNull().default([]),
    /** GitHub 仓库创建时间；与入库时间 createdAt 必须分开，否则「新项目 ≤180 天」永远算错 */
    githubCreatedAt: timestamp("github_created_at", { withTimezone: true }),
    defaultBranch: text("default_branch").notNull().default("main"),
    headSha: text("head_sha"),
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("repos_github_id_uq").on(t.githubId),
    uniqueIndex("repos_full_name_uq").on(t.fullName),
    index("repos_tier_idx").on(t.tier),
    index("repos_run_grade_idx").on(t.runGrade),
  ],
);

/** 指标日快照（自建核心资产，docs/ARCHITECTURE.md §4.2） */
export const metricsDaily = pgTable(
  "metrics_daily",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    dt: date("dt").notNull(),
    stars: integer("stars").notNull().default(0),
    /** stars 日增量（stars − 前一日 stars）；由 rollup 回填，避免每次窗口计算重扫 */
    starsDelta: integer("stars_delta"),
    commits: integer("commits").notNull().default(0),
    releases: integer("releases").notNull().default(0),
    source: text("source").notNull().default("api"),
    metricVersion: text("metric_version").notNull().default("v1"),
  },
  (t) => [uniqueIndex("metrics_daily_repo_dt_uq").on(t.repoId, t.dt)],
);

/**
 * 评分台账（docs/METRICS.md §3.1 / §3.3）。
 *
 * 存在的唯一理由：让「95 分」可复算。dims 与 weights 一起存，
 * overall 必须等于 Σ(dim×w)/Σ(w_present)，缺失维度按剩余权重归一，
 * 不允许用「总分 ± 常数」合成维度。
 */
export const repoScores = pgTable(
  "repo_scores",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha").notNull(),
    kind: text("kind").$type<"health" | "learn">().notNull(),
    /** 各维度分：{ 活跃度: 96, 维护响应: null, ... }，缺失必须为 null */
    dims: jsonb("dims").notNull(),
    /** 与 dims 同 key 的权重（百分数，合计 100） */
    weights: jsonb("weights").notNull(),
    overall: real("overall"),
    /** 实际参与归一化的权重合计，用于判断可信度（满权重 100） */
    coveredWeight: real("covered_weight").notNull().default(0),
    /** 分位口径：all / lang:Python / tier:A …「同类前 20%」必须能说出同类是谁 */
    cohort: text("cohort"),
    cohortPercentile: integer("cohort_percentile"),
    version: integer("version").notNull().default(1),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("repo_scores_uq").on(t.repoId, t.commitSha, t.kind, t.version),
    index("repo_scores_latest_idx").on(t.repoId, t.kind, t.version),
  ],
);

/**
 * 榜单快照（docs/METRICS.md §7）。
 *
 * 排序分在一次写盘中固化：score = shrunk_growth × C。
 * 读取路径只做一次索引扫描，且行内可以展示 score，让「为什么上榜」可复算。
 */
export const rankingSnapshots = pgTable(
  "ranking_snapshots",
  {
    id: serial("id").primaryKey(),
    board: text("board").$type<RankingBoard>().notNull(),
    dt: date("dt").notNull(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    rank: integer("rank").notNull(),
    score: real("score").notNull(),
    /** 因子分解 [{ key, label, value, percentile }]，与 RankingItem.why 同构 */
    factors: jsonb("factors").$type<RankingFactor[]>().notNull().default([]),
    /** 评分口径版本，口径变更时旧快照仍可解释 */
    scoringVersion: text("scoring_version").notNull().default("rank/v1"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ranking_snapshots_uq").on(t.board, t.dt, t.repoId),
    index("ranking_snapshots_board_idx").on(t.board, t.dt, t.rank),
  ],
);

/**
 * Release 台账（时间轴 Tab 的唯一数据源）。
 *
 * collector 已经能解析 breaking / 发布时间，但此前解析完即丢弃；
 * 这里把 9 个字段全部落盘，learning_impact 用于反标过期章节。
 */
export const releases = pgTable(
  "releases",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    tag: text("tag").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    breaking: boolean("breaking").notNull().default(false),
    summary: text("summary"),
    detail: text("detail"),
    /** [{ area, before, after }] */
    perf: jsonb("perf").$type<Array<{ area: string; before: string; after: string }>>().notNull().default([]),
    migrationNote: text("migration_note"),
    /** { affectedDocs: string[], staleLessons: string[] }，驱动章节 status='stale' */
    learningImpact: jsonb("learning_impact"),
  },
  (t) => [
    uniqueIndex("releases_uq").on(t.repoId, t.tag),
    index("releases_published_idx").on(t.repoId, t.publishedAt),
  ],
);

/** 可运行度验证记录：run_grade 的证据，替代「内存里算完就丢」 */
export const runbookVerifications = pgTable(
  "runbook_verifications",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha").notNull(),
    grade: text("grade").$type<"A" | "B" | "C" | "D">().notNull(),
    sandbox: text("sandbox"),
    /** 完成判定原文，如「HTTP 200 · 首页截图已存」 */
    result: text("result"),
    /** 逐步结果 [{ order, title, status, durationMs, output }] */
    steps: jsonb("steps").notNull().default([]),
    verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("runbook_verifications_uq").on(t.repoId, t.commitSha)],
);

/** 订阅（MVP C 组） */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    channel: text("channel").notNull().default("web"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("subscriptions_user_repo_uq").on(t.userId, t.repoId)],
);

/** 深读主记录（docs/DEEP-DIVE.md §3） */
export const deepDiveReports = pgTable(
  "deep_dive_reports",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    sourceCommit: text("source_commit").notNull(),
    tier: text("tier").$type<"A" | "B" | "C">().notNull(),
    coverageTotal: integer("coverage_total").notNull().default(0),
    coverageCovered: integer("coverage_covered").notNull().default(0),
    status: text("status").$type<"pending" | "partial" | "final">().notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("deep_dive_repo_commit_uq").on(t.repoId, t.sourceCommit)],
);

/** 深读章节：每章独立版本化 */
export const deepDiveChapters = pgTable(
  "deep_dive_chapters",
  {
    id: serial("id").primaryKey(),
    reportId: integer("report_id").notNull().references(() => deepDiveReports.id, { onDelete: "cascade" }),
    chapterId: text("chapter_id").notNull(),
    contentHash: text("content_hash").notNull(),
    confidence: real("confidence").notNull().default(0),
    doc: jsonb("doc").notNull(),
    status: text("status").$type<"final" | "partial" | "stale">().notNull().default("partial"),
    /** 引用校验统计：{ total, ok, degraded, invalid, attempts }，红线验收的唯一依据 */
    citationStats: jsonb("citation_stats"),
    model: text("model"),
    costUsd: real("cost_usd").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("deep_dive_chapter_uq").on(t.reportId, t.chapterId)],
);

/**
 * 引用校验台账（DEV-PLAN「引用准确率 ≥95%」的可审计来源）。
 *
 * 深读、问答、diff 摘要三处产物共用一张表：每次校验记一行，
 * verdict ∈ ok | degraded | invalid，被剔除的引用不再「直接丢掉」。
 */
export const citationChecks = pgTable(
  "citation_checks",
  {
    id: serial("id").primaryKey(),
    artifactKind: text("artifact_kind").$type<"chapter" | "answer" | "diff_summary">().notNull(),
    /** chapter 行 id / 问答请求 id / release tag */
    artifactId: text("artifact_id").notNull(),
    path: text("path").notNull(),
    startLine: integer("start_line"),
    endLine: integer("end_line"),
    /** 符号级引用是产品最值钱的能力，必须一等公民化 */
    symbolPath: text("symbol_path"),
    verdict: text("verdict").$type<"ok" | "degraded" | "invalid">().notNull(),
    reason: text("reason"),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("citation_checks_artifact_idx").on(t.artifactKind, t.artifactId)],
);

/** 图 IR（docs/DIAGRAMS.md §7）：旧 sha 永久保留，支撑演进 diff */
export const diagramIr = pgTable(
  "diagram_ir",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha").notNull(),
    diagramType: text("diagram_type").notNull(),
    ir: jsonb("ir").notNull(),
    /** 时序图顶层 steps（analyzer/sequence.py 的产出），此前入库即丢 */
    steps: jsonb("steps"),
    layout: jsonb("layout"),
    svgKey: text("svg_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("diagram_ir_uq").on(t.repoId, t.commitSha, t.diagramType)],
);

/** 文档块（翻译增量单元，docs/I18N.md §4） */
export const docBlocks = pgTable(
  "doc_blocks",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    commitSha: text("commit_sha").notNull(),
    blockIndex: integer("block_index").notNull(),
    heading: text("heading"),
    blockHash: text("block_hash").notNull(),
    sourceText: text("source_text").notNull(),
    astMeta: jsonb("ast_meta").notNull().default({}),
  },
  (t) => [uniqueIndex("doc_blocks_uq").on(t.repoId, t.path, t.commitSha, t.blockIndex)],
);

/** 代码 chunk（RAG 索引，docs/AI.md §5） */
export const chunks = pgTable(
  "chunks",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha").notNull(),
    path: text("path").notNull(),
    lang: text("lang"),
    symbolPath: text("symbol_path"),
    startLine: integer("start_line").notNull(),
    endLine: integer("end_line").notNull(),
    content: text("content").notNull(),
    /** 确定性哈希嵌入（mock）或真实 embedding，维度 256 */
    vec: jsonb("vec").$type<number[]>().notNull().default([]),
    contentHash: text("content_hash").notNull(),
  },
  (t) => [
    index("chunks_repo_commit_idx").on(t.repoId, t.commitSha),
    uniqueIndex("chunks_uq").on(t.repoId, t.commitSha, t.path, t.startLine),
  ],
);

/** 译文按块全局共享 */
export const translations = pgTable(
  "translations",
  {
    id: serial("id").primaryKey(),
    blockHash: text("block_hash").notNull(),
    lang: text("lang").notNull().default("zh"),
    text: text("text").notNull(),
    model: text("model").notNull(),
    pipelineVersion: text("pipeline_version").notNull(),
    status: text("status").$type<"ok" | "partial">().notNull().default("ok"),
    quality: jsonb("quality"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("translations_uq").on(t.blockHash, t.lang)],
);

/** 术语库（docs/I18N.md §3） */
export const terms = pgTable(
  "terms",
  {
    id: serial("id").primaryKey(),
    termEn: text("term_en").notNull(),
    termZh: text("term_zh").notNull(),
    domain: text("domain").notNull().default("general"),
    status: text("status").$type<"machine" | "reviewed" | "locked">().notNull().default("machine"),
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
    doNotTranslate: boolean("do_not_translate").notNull().default(false),
    source: jsonb("source"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("terms_uq").on(t.termEn, t.domain)],
);

/** 学习笔记（MVP C2） */
export const notes = pgTable(
  "notes",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    path: text("path"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notes_user_repo_idx").on(t.userId, t.repoId)],
);

/** 收藏 / 学习状态（MVP C1/C4） */
export const collections = pgTable(
  "collections",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    status: text("status").$type<"wish" | "learning" | "done">().notNull().default("wish"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("collections_user_repo_uq").on(t.userId, t.repoId)],
);

/** Skill / MCP 目录（PRD D8，安全评级强制） */
export const skills = pgTable(
  "skills",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    kind: text("kind").$type<"skill" | "mcp">().notNull(),
    sourceRepo: text("source_repo").notNull(),
    installCmd: text("install_cmd"),
    summary: text("summary"),
    securityRating: text("security_rating").$type<"verified" | "reviewed" | "unrated" | "flagged">().notNull().default("unrated"),
    stars: integer("stars").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("skills_slug_uq").on(t.slug), index("skills_kind_idx").on(t.kind)],
);

// ---------------------------------------------------------------------------
// 采集可观测（M1，docs/PRODUCT-PLAN-v2.md §9.2–9.3 / §10.6）
//
// 计划里的表名是 task_runs / quota_usage；M1 落成 collection_runs / quota_ledger，
// 语义一致、字段按实际查询路径收敛（见每张表的注释），避免同一事实两张表。
// ---------------------------------------------------------------------------

/**
 * 采集运行记录（看板成功率、耗时、ETag 命中、配额成本的唯一事实源）。
 *
 * 一次「任务执行」写一行，而不是一次 HTTP 请求写一行：
 * - `attempts` 记录这次执行总共投递了几次（>1 即发生过重试），
 *   成功率分母才不会因为内部重试被稀释；
 * - `status=skipped` 代表「配额降级 / ETag 未变 / handler 明确未实现」，
 *   不计入成功率分母——被跳过的任务不是失败；
 * - `costRequests` 只统计**真实消耗**（304 条件请求不计），由 runner 用
 *   QuotaPool 的 used/conditionalRequests 差值算出。
 */
export const collectionRuns = pgTable(
  "collection_runs",
  {
    id: serial("id").primaryKey(),
    /** 任务名，与 shared/collect.ts 的 CollectTaskName 对齐（text 便于回填旧名） */
    task: text("task").notNull(),
    status: text("status").$type<"ok" | "failed" | "skipped">().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    durationMs: integer("duration_ms").notNull(),
    /** 本次执行的总投递次数（含首次）；终态失败时与 dead_letters.attempts 一致 */
    attempts: integer("attempts").notNull().default(1),
    repoFullName: text("repo_full_name"),
    /** 错误分类：rate_limit | not_found | source_unavailable | parse_error | timeout | auth | unknown */
    errorKind: text("error_kind"),
    errorMessage: text("error_message"),
    /** 上游 HTTP 状态（如 404/429/503），便于区分「源没有」与「我们错了」 */
    httpStatus: integer("http_status"),
    /** 本次是否有 304 条件请求命中（看板 ETag 命中率分子） */
    etagHit: boolean("etag_hit").notNull().default(false),
    /** 真实配额消耗（不含 304），用于 quota 水位与成本归因 */
    costRequests: integer("cost_requests").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("collection_runs_task_started_idx").on(t.task, t.startedAt)],
);

/**
 * 死信队列：终态失败的任务输入原样保留，管理台可一键重放。
 *
 * 与 collection_runs 的分工：run 是「发生过什么」，dead letter 是「还欠什么」。
 * 重放成功后写 `replayedRunId` 并把 `resolved` 置真；`payload` 存的是**任务输入**
 * （repo + options），不是上游响应——上游响应可以重新拉，输入丢了就再也拼不回来。
 */
export const deadLetters = pgTable(
  "dead_letters",
  {
    id: serial("id").primaryKey(),
    task: text("task").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    errorKind: text("error_kind").notNull(),
    errorMessage: text("error_message"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 指向重放产生的那次 collection_runs.id；null = 尚未重放 */
    replayedRunId: integer("replayed_run_id").references(() => collectionRuns.id, {
      onDelete: "set null",
    }),
    replayedAt: timestamp("replayed_at", { withTimezone: true }),
    resolved: boolean("resolved").notNull().default(false),
  },
  (t) => [
    index("dead_letters_resolved_idx").on(t.resolved, t.createdAt),
    index("dead_letters_task_idx").on(t.task, t.errorKind),
  ],
);

/**
 * 配额账本（按 UTC 日 + 窗口的计数）。
 *
 * GitHub 的三类限额互相独立：REST core 5000/h、GraphQL 5000 points/h、Search 30/min，
 * 所以主键是 (dt, window) 而不是单日一行。响应头仍是权威值（QuotaPool 负责同步），
 * 这张表只回答「今天这个窗口我们已经花掉多少、还剩多少、要不要降级」。
 */
export const quotaLedger = pgTable(
  "quota_ledger",
  {
    id: serial("id").primaryKey(),
    dt: date("dt").notNull(),
    /** core | graphql | search（保留 text，第三方源可自行扩窗口） */
    window: text("window").notNull(),
    used: integer("used").notNull().default(0),
    limit: integer("limit").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("quota_ledger_dt_window_uq").on(t.dt, t.window)],
);

/**
 * ETag 账本：跨进程/重启保留条件请求凭据。
 *
 * 内存 Map 只能覆盖单进程生命周期；采集器一重启，之前攒下的 ETag 全部失效，
 * 首个小时会把 5,000 次配额打满。这里只存 etag + last-modified，不存 body：
 * 304 的语义是「内容没变」，handler 据此跳过写入即可，不需要重新解析旧响应。
 */
export const githubEtags = pgTable(
  "github_etags",
  {
    id: serial("id").primaryKey(),
    repoFullName: text("repo_full_name").notNull(),
    /** GitHub 资源路径（repo / releases / stargazers-history / commits / issues …） */
    resource: text("resource").notNull(),
    etag: text("etag").notNull(),
    lastModified: text("last_modified"),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("github_etags_repo_resource_uq").on(t.repoFullName, t.resource)],
);

/**
 * 仓库事件流（只追加）：订阅匹配与「端到端新鲜度」的时间锚点。
 *
 * 与计划 §10.3 的 events 表等价，M1 只收敛仓库维度 + 五种事件类型。
 * `dedupeKey` 唯一是幂等的最后一道闸：同一 tag / 同一公告重复投递不会产生
 * 第二条事件，也就不会给订阅者发两封通知。
 */
export const repoEvents = pgTable(
  "repo_events",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    type: text("type").$type<"release" | "advisory" | "star" | "archive" | "commit">().notNull(),
    payload: jsonb("payload").notNull().default({}),
    /** 事件在源侧的发生时间（release published_at / advisory published / star 观测日） */
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    /** 幂等键，如 `42:release:v2.1.0`；全局唯一 */
    dedupeKey: text("dedupe_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("repo_events_dedupe_uq").on(t.dedupeKey),
    index("repo_events_repo_idx").on(t.repoId, t.occurredAt),
    index("repo_events_type_idx").on(t.type, t.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// M2 深读页数据（docs/PRODUCT-PLAN-v2.md §10.4–10.5）
//
// 原则：每张表只存「采集/规则/AI 真实产出」。取不到就是没有行，
// 读取层返回 null 并由页面显示「—」，不用默认值补 0。
// ---------------------------------------------------------------------------

/** 依赖清单（manifest 解析结果，生态 Tab 主数据） */
export const repoDeps = pgTable(
  "repo_deps",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    ecosystem: text("ecosystem").notNull(),
    name: text("name").notNull(),
    versionReq: text("version_req"),
    depKind: text("dep_kind").$type<"prod" | "dev" | "optional">().notNull().default("prod"),
    resolvedVersion: text("resolved_version"),
    /** null = 未检测（不是「不过时」） */
    outdated: boolean("outdated"),
    /** 与公告区间求交的结果由查询层算，这里只存原始解析时间 */
    parsedAt: timestamp("parsed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("repo_deps_uq").on(t.repoId, t.ecosystem, t.name, t.depKind),
    index("repo_deps_repo_kind_idx").on(t.repoId, t.depKind),
    index("repo_deps_eco_name_idx").on(t.ecosystem, t.name),
  ],
);

/** 被依赖数（第三方源；无官方 API，必须带来源与许可说明） */
export const dependentsCount = pgTable(
  "dependents_count",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    count: integer("count").notNull(),
    /** 如「数据来自 ecosyste.ms（CC BY-SA 4.0）」 */
    licenseNote: text("license_note").notNull().default(""),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("dependents_count_uq").on(t.repoId, t.source)],
);

/** 包下载量（npm / PyPI / crates.io）；most_used 榜的代理指标之一 */
export const packageMetrics = pgTable(
  "package_metrics",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    ecosystem: text("ecosystem").notNull(),
    packageName: text("package_name").notNull(),
    /** 最近 30 天下载量；源只给月/周口径时由采集层换算并记录 source */
    downloads30d: integer("downloads_30d"),
    source: text("source").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
    raw: jsonb("raw"),
  },
  (t) => [
    uniqueIndex("package_metrics_uq").on(t.repoId, t.ecosystem, t.packageName),
    index("package_metrics_downloads_idx").on(t.downloads30d),
  ],
);

/** 安全公告（GHSA / CVE），按「生态 + 包名」索引，供依赖健康求交 */
export const advisories = pgTable(
  "advisories",
  {
    /** GHSA-xxxx / CVE-xxxx */
    id: text("id").primaryKey(),
    ecosystem: text("ecosystem").notNull(),
    packageName: text("package_name").notNull(),
    severity: text("severity").$type<"critical" | "high" | "moderate" | "low" | "unknown">().notNull().default("unknown"),
    affectedRanges: jsonb("affected_ranges").$type<string[]>().notNull().default([]),
    fixedVersions: jsonb("fixed_versions").$type<string[]>().notNull().default([]),
    summary: text("summary").notNull().default(""),
    url: text("url"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("advisories_eco_pkg_idx").on(t.ecosystem, t.packageName),
    index("advisories_published_idx").on(t.publishedAt),
  ],
);

/** 仓库 ↔ 公告关联：affected 是「版本区间求交」的结果，不是简单命中 */
export const repoAdvisories = pgTable(
  "repo_advisories",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    advisoryId: text("advisory_id").notNull().references(() => advisories.id, { onDelete: "cascade" }),
    affected: boolean("affected").notNull().default(false),
    patchedIn: text("patched_in"),
    status: text("status").$type<"affected" | "patched" | "unknown">().notNull().default("unknown"),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("repo_advisories_uq").on(t.repoId, t.advisoryId)],
);

/** 贡献者（总数 / bus factor 的原始表） */
export const contributors = pgTable(
  "contributors",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    login: text("login").notNull(),
    avatarUrl: text("avatar_url"),
    commits: integer("commits").notNull().default(0),
    firstCommitAt: timestamp("first_commit_at", { withTimezone: true }),
    lastCommitAt: timestamp("last_commit_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("contributors_uq").on(t.repoId, t.login)],
);

/** 贡献者聚合（按周窗口；bus factor 口径见 METRICS §5） */
export const contributorStats = pgTable(
  "contributor_stats",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    windowStart: date("window_start").notNull(),
    totalContributors: integer("total_contributors"),
    commits90d: integer("commits_90d"),
    active90d: integer("active_90d"),
    /** 单人项目 = 1；数据不足为 null */
    busFactor: real("bus_factor"),
    top1Share: real("top1_share"),
    prMergeMedianH: real("pr_merge_median_h"),
    firstResponseMedianH: real("first_response_median_h"),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contributor_stats_uq").on(t.repoId, t.windowStart)],
);

/** 运行方案（ARCHITECTURE §8.10 schema 落点） */
export const runbooks = pgTable(
  "runbooks",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha").notNull(),
    rating: text("rating").$type<"A" | "B" | "C" | "D">(),
    failReasons: jsonb("fail_reasons").$type<string[]>().notNull().default([]),
    /** [{ order, title, cmd, note, evidence }] */
    steps: jsonb("steps").notNull().default([]),
    env: jsonb("env").notNull().default([]),
    externalServices: jsonb("external_services").notNull().default([]),
    verifyCmd: text("verify_cmd"),
    /** [{ path, line, note }] */
    evidence: jsonb("evidence").notNull().default([]),
    confidence: real("confidence"),
    pipelineVersion: text("pipeline_version").notNull().default("run/v1"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("runbooks_uq").on(t.repoId, t.commitSha, t.pipelineVersion)],
);

/** release 人话摘要 / breaking 详情（时间轴 Tab；LLM 失败不影响规则层 results） */
export const releaseSummaries = pgTable(
  "release_summaries",
  {
    id: serial("id").primaryKey(),
    releaseId: integer("release_id").notNull().references(() => releases.id, { onDelete: "cascade" }),
    summary1l: text("summary_1l"),
    highlights: jsonb("highlights").$type<string[]>().notNull().default([]),
    breakingDetails: jsonb("breaking_details"),
    perfNumbers: jsonb("perf_numbers"),
    model: text("model"),
    costUsd: real("cost_usd").notNull().default(0),
    status: text("status").$type<"final" | "partial">().notNull().default("partial"),
    pipelineVersion: text("pipeline_version").notNull().default("release/v1"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("release_summaries_uq").on(t.releaseId, t.pipelineVersion)],
);

/**
 * 静态分析产物（模块划分 / 调用链 / 关键文件 / 技术栈 / AI 定位）。
 *
 * 为什么不给每种产物建一张表：它们都是「某次 commit 上的一份 JSON」，
 * 生命周期一致（analyze 完成即整体替换），拆表只会增加 join 与迁移噪音。
 * kind 是开放集合，新增产物不需要迁移；读取层按 kind 取最新版本。
 */
export const analysisArtifacts = pgTable(
  "analysis_artifacts",
  {
    id: serial("id").primaryKey(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha").notNull(),
    kind: text("kind").$type<
      "summary" | "positioning" | "tech_stack" | "modules" | "flow" | "key_files" | "cycles" | "metrics"
    >().notNull(),
    payload: jsonb("payload").notNull(),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("analysis_artifacts_uq").on(t.repoId, t.commitSha, t.kind, t.version),
    index("analysis_artifacts_repo_kind_idx").on(t.repoId, t.kind, t.version),
  ],
);

// ---------------------------------------------------------------------------
// M3：账号、会话与站内通知（docs/PRODUCT-PLAN-v2.md §13-2 / §13-3）
// ---------------------------------------------------------------------------

/**
 * GitHub OAuth 账号。
 *
 * `id` 用 provider 的稳定数字 id（换用户名不换身份）；`login` 只做展示与
 * 登录后回填，不作为主键。匿名期间的 userId（`anonymous`）不会自动迁移，
 * 登录时由 API 选择性合并（见 routes-auth.ts）。
 */
export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    login: text("login").notNull(),
    name: text("name"),
    avatarUrl: text("avatar_url"),
    email: text("email"),
    provider: text("provider").$type<"github">().notNull().default("github"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_login_uq").on(t.login)],
);

/**
 * 会话：只存 token 的 sha256，不存明文。
 * 过期由查询条件判定；同一浏览器多设备并存，登录不清旧会话。
 */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
  },
  (t) => [
    index("sessions_user_idx").on(t.userId),
    index("sessions_expiry_idx").on(t.expiresAt),
  ],
);

/**
 * 站内通知：`repo_events` 对某个订阅者的投影。
 *
 * `(userId, eventId)` 唯一 —— 重复扇出不会给同一个人发两条；`readAt` 为 null
 * 即未读。事件表是事实来源，通知表只记录投递结果，删通知不影响事件。
 */
export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
    eventId: integer("event_id").notNull().references(() => repoEvents.id, { onDelete: "cascade" }),
    type: text("type").$type<"release" | "advisory" | "star" | "archive" | "commit">().notNull(),
    channel: text("channel").notNull().default("web"),
    title: text("title").notNull(),
    body: text("body"),
    url: text("url"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notifications_user_event_uq").on(t.userId, t.eventId),
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
    index("notifications_user_read_idx").on(t.userId, t.readAt),
  ],
);

