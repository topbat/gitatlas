/**
 * 深读页 7 Tab 的读契约（M2）。
 *
 * 为什么单独一层：数据库里是「表」，页面要的是「回答哪几个问题」。这一层把
 * 表结构挡在 API 后面，前端只依赖这里；缺数据一律 `null` + `state: partial/empty`，
 * 不允许接口用 0 或空字符串冒充「已生成」。
 *
 * 端点（apps/api，见 docs/M2-STATUS.md）：
 *   GET /v1/repos/:owner/:repo/tabs/:tab   tab ∈ overview|arch|run|timeline|eco|docs|learn
 * 响应统一为 TabEnvelope<T>。
 */

export const DEEP_DIVE_TABS = ["overview", "arch", "run", "timeline", "eco", "docs", "learn"] as const;
export type DeepDiveTab = (typeof DEEP_DIVE_TABS)[number];

/** ready = 主要信息块都拿到了；partial = 有缺项（notes 说明缺什么）；empty = 该 Tab 暂无内容 */
export type TabState = "ready" | "partial" | "empty";

export type TabEnvelope<T> = {
  tab: DeepDiveTab;
  /** 数据截止时间（ISO）；页面必须展示，避免把旧数据当实时 */
  asOf: string;
  state: TabState;
  /** empty / partial 时解释原因；ready 时可为空数组 */
  notes: string[];
  data: T | null;
};

/* ------------------------------ 评分 ------------------------------ */

export type ScoreDimView = {
  key: string;
  label: string;
  /** 缺失维度必须是 null，不是 0 */
  value: number | null;
  /** 权重（百分数，与 dims 同 key） */
  weight: number;
};

export type ScoreView = {
  overall: number | null;
  dims: ScoreDimView[];
  /** 实际参与归一的权重合计；< 100 说明有维度缺失 */
  coveredWeight: number;
  cohort: string | null;
  cohortPercentile: number | null;
  commitSha: string;
  computedAt: string;
  version: number;
};

/* ------------------------------ overview ------------------------------ */

export type TechStackItem = {
  name: string;
  kind: "language" | "framework" | "build" | "runtime" | "other";
  confidence: number;
};

export type Positioning = {
  /** 一句话定位（AI，来自 deepdive-worker L1） */
  what: string;
  fit: string[];
  notFit: string[];
};

export type OverviewData = {
  /** AI 摘要；未生成时必须为 null，页面显示 description + 「AI 摘要未生成」 */
  summary: { text: string; model: string; sourceCommit: string; generatedAt: string } | null;
  positioning: Positioning | null;
  techStack: TechStackItem[];
  health: ScoreView | null;
  learn: ScoreView | null;
};

/* ------------------------------ arch ------------------------------ */

export type ArchModule = {
  name: string;
  path: string;
  responsibility: string;
  files: number;
  loc: number | null;
  /** 依赖的模块名（方向：本模块 → deps） */
  deps: string[];
  entry: boolean;
};

export type DiagramView = {
  type: string;
  commitSha: string;
  /** 图 IR（docs/DIAGRAMS.md §2），前端只渲染 SVG / 清单回退 */
  ir: unknown;
  steps: unknown | null;
  layout: unknown | null;
  svgKey: string | null;
};

export type ArchFlowStep = {
  order: number;
  from: string;
  to: string;
  label: string;
  /** file:line，LLM 不得新增连线（DIAGRAMS.md §8） */
  evidence: string | null;
};

export type ChapterSummary = {
  id: string;
  title: string;
  status: "final" | "partial" | "stale";
  confidence: number;
  /** 第一条 fact 断言的陈述；无内容为 null */
  summary: string | null;
};

export type ArchData = {
  diagrams: DiagramView[];
  modules: ArchModule[];
  /** 强连通分量（模块名数组）；检测不可用时为空数组 + notes 说明 */
  cycles: string[][];
  flow: ArchFlowStep[] | null;
  chapters: ChapterSummary[];
};

/* ------------------------------ run ------------------------------ */

export type RunStep = {
  order: number;
  title: string;
  cmd: string | null;
  note: string | null;
  evidence: string | null;
};

export type RunVerify = {
  cmd: string | null;
  status: "pass" | "fail" | "timeout" | "unverified";
  verifiedAt: string | null;
  result: string | null;
};

export type RunData = {
  rating: "A" | "B" | "C" | "D" | null;
  /** 评级依据：static（静态识别）/ verified（沙箱验证） */
  ratingBasis: "static" | "verified" | null;
  failReasons: string[];
  steps: RunStep[];
  env: Array<{ key: string; example: string | null; required: boolean; evidence: string | null }>;
  services: Array<{ name: string; image: string | null; port: string | null; required: boolean }>;
  verify: RunVerify | null;
  confidence: number | null;
};

/* ------------------------------ timeline ------------------------------ */

export type TimelineRelease = {
  tag: string;
  publishedAt: string;
  breaking: boolean;
  /** 人话摘要；未生成时 null（页面回退 body 原文） */
  summary: string | null;
  detail: string | null;
  perf: Array<{ area: string; before: string; after: string }>;
  migrationNote: string | null;
  summaryStatus: "final" | "partial" | null;
};

export type TimelineEvent = {
  type: string;
  occurredAt: string;
  payload: Record<string, unknown>;
};

export type TimelineData = {
  releases: TimelineRelease[];
  events: TimelineEvent[];
};

/* ------------------------------ eco ------------------------------ */

export type EcoDep = {
  ecosystem: string;
  name: string;
  versionReq: string | null;
  kind: "prod" | "dev" | "optional";
  outdated: boolean | null;
  /** 命中的公告 id（有则显示「有漏洞」） */
  advisory: string | null;
};

export type EcoAdvisory = {
  id: string;
  severity: string;
  summary: string;
  url: string | null;
  affectedRange: string | null;
  fixedVersions: string[];
  status: "affected" | "patched" | "unknown";
  publishedAt: string | null;
};

export type EcoData = {
  deps: EcoDep[];
  /** 被依赖数；无第三方源时必须 null（绝不显示 0） */
  dependents: { count: number; source: string; licenseNote: string; fetchedAt: string } | null;
  downloads: {
    count30d: number;
    ecosystem: string;
    packageName: string;
    source: string;
    fetchedAt: string;
  } | null;
  advisories: EcoAdvisory[];
  /** 公告同步时间；null = 从未同步 */
  advisoriesCheckedAt: string | null;
};

/* ------------------------------ docs ------------------------------ */

export type DocBlockView = {
  index: number;
  heading: string | null;
  sourceText: string;
  /** 中文译文；M2 未接入翻译时为 null */
  translated: string | null;
  translationStatus: "ok" | "partial" | "none" | "stale";
};

export type DocsData = {
  path: string;
  commitSha: string;
  blocks: DocBlockView[];
  translatedRatio: number | null;
  note: string;
};

/* ------------------------------ learn ------------------------------ */

export type KeyFile = {
  path: string;
  role: "entry" | "core" | "config" | "test" | "doc";
  reason: string | null;
  pagerank: number | null;
  /** 建议阅读顺序，1 起 */
  order: number;
};

export type QuizQuestion = {
  question: string;
  options: string[];
  /** 正确项下标 */
  answer: number;
  /** 可证伪的 file:line 证据 */
  evidence: string;
};

export type LearnData = {
  keyFiles: KeyFile[];
  readingOrder: string[];
  quiz: Array<{ chapterId: string; questions: QuizQuestion[] }>;
};

/* ------------------------------ 汇总类型 ------------------------------ */

export type TabDataMap = {
  overview: OverviewData;
  arch: ArchData;
  run: RunData;
  timeline: TimelineData;
  eco: EcoData;
  docs: DocsData;
  learn: LearnData;
};

export type DeepDivePayload = TabEnvelope<OverviewData | ArchData | RunData | TimelineData | EcoData | DocsData | LearnData>;

/** Tab 的中文标签与 URL 片段（前端路由与服务端 notes 共用，避免两处漂移） */
export const TAB_META: Record<DeepDiveTab, { label: string; question: string }> = {
  overview: { label: "概览", question: "这是什么？值不值得学？" },
  arch: { label: "架构", question: "代码怎么组织的？" },
  run: { label: "运行", question: "我怎么跑起来？" },
  timeline: { label: "时间轴", question: "最近变了什么？" },
  eco: { label: "生态", question: "依赖安全吗？多少人在用？" },
  docs: { label: "文档", question: "有中文资料吗？" },
  learn: { label: "学习", question: "从哪个文件开始读？" },
};

export function isDeepDiveTab(value: string): value is DeepDiveTab {
  return (DEEP_DIVE_TABS as readonly string[]).includes(value);
}
