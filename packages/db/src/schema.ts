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
