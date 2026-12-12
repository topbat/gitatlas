import {
  pgTable, serial, text, integer, boolean, timestamp, jsonb, real, date,
  uniqueIndex, index, bigint,
} from "drizzle-orm/pg-core";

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
    tier: text("tier").$type<"A" | "B" | "C">().notNull().default("C"),
    defaultBranch: text("default_branch").notNull().default("main"),
    headSha: text("head_sha"),
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("repos_github_id_uq").on(t.githubId),
    uniqueIndex("repos_full_name_uq").on(t.fullName),
    index("repos_tier_idx").on(t.tier),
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
    commits: integer("commits").notNull().default(0),
    releases: integer("releases").notNull().default(0),
    source: text("source").notNull().default("api"),
    metricVersion: text("metric_version").notNull().default("v1"),
  },
  (t) => [uniqueIndex("metrics_daily_repo_dt_uq").on(t.repoId, t.dt)],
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
    model: text("model"),
    costUsd: real("cost_usd").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("deep_dive_chapter_uq").on(t.reportId, t.chapterId)],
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
