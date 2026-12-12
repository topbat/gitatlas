/**
 * 前端数据类型：与 apps/api 返回的 Drizzle 行（JSON 序列化后）及
 * packages/shared 的 IR / DeepDive 契约对齐。
 */

export type Tier = "A" | "B" | "C";

/** repos 表行（/v1/rankings items、/v1/repos/:owner/:repo） */
export type RepoRow = {
  id: number;
  githubId: number;
  fullName: string;
  description: string | null;
  primaryLanguage: string | null;
  stars: number;
  forks: number;
  openIssues: number;
  archived: boolean;
  licenseSpdx: string | null;
  topics: string[];
  tier: Tier;
  defaultBranch: string;
  headSha: string | null;
  pushedAt: string | null;
  createdAt: string;
};

export type RankingsResponse = { board: string; asOf: string; items: RepoRow[] };

/* ---------- 深读（packages/shared/src/deepdive.ts + deep_dive_* 表） ---------- */

export type Evidence = {
  path: string;
  lines?: [number, number];
  symbolPath?: string;
  commitSha: string;
};

export type Claim = {
  kind: "pattern" | "tradeoff" | "boundary" | "violation" | "scenario" | "comparison";
  statement: string;
  evidence: Evidence[];
  factOrInference: "fact" | "inference";
  confidence: number;
};

export type ChapterDoc = {
  id: string;
  title: string;
  status: "final" | "partial" | "stale";
  confidence: number;
  claims: Claim[];
  figures: {
    c4Level?: "context" | "container" | "component";
    format: "mermaid" | "ir";
    spec: string;
  }[];
  quiz: { question: string; answerEvidence: string[] }[];
  modelUsage?: { model: string; costUsd: number };
};

export type ChapterRow = {
  id: number;
  reportId: number;
  chapterId: string;
  contentHash: string;
  confidence: number;
  doc: ChapterDoc;
  status: "final" | "partial" | "stale";
  model: string | null;
  costUsd: number;
  createdAt: string;
};

export type DeepDiveReportRow = {
  id: number;
  repoId: number;
  sourceCommit: string;
  tier: Tier;
  coverageTotal: number;
  coverageCovered: number;
  status: "pending" | "partial" | "final";
  createdAt: string;
};

export type DeepDiveResponse = { report: DeepDiveReportRow; chapters: ChapterRow[] };

/* ---------- 图 IR（packages/shared/src/ir.ts + diagram_ir 表） ---------- */

export type IrNode = {
  id: string;
  kind:
    | "module"
    | "file"
    | "class"
    | "fn"
    | "service"
    | "db"
    | "queue"
    | "external"
    | "tool";
  layer: "entry" | "api" | "svc" | "domain" | "infra" | "external";
  label: string;
  path?: string;
  line?: number;
  group?: string;
  pagerank?: number;
  confidence: number;
  summaryRef?: string;
};

export type IrEdge = {
  src: string;
  dst: string;
  type:
    | "import"
    | "call"
    | "inherit"
    | "http"
    | "sql"
    | "mq"
    | "config"
    | "tool_call";
  evidence?: { file: string; line?: number };
  confidence: number;
  origin: "static" | "derived";
};

export type IrGroup = {
  id: string;
  label: string;
  confidence: number;
  evidence: string[];
};

export type DiagramIr = {
  version: "ir/v1";
  repoId: number;
  commitSha: string;
  diagramType: string;
  nodes: IrNode[];
  edges: IrEdge[];
  groups: IrGroup[];
};

/** layout jsonb：nodeId → 坐标；缺失时前端用确定性网格兜底 */
export type DiagramLayout = Record<string, { x: number; y: number }>;

export type DiagramRow = {
  id: number;
  repoId: number;
  commitSha: string;
  diagramType: string;
  ir: DiagramIr;
  layout: DiagramLayout | null;
  svgKey: string | null;
  createdAt: string;
};

export type DiagramListItem = { diagramType: string; commitSha: string; hasLayout: boolean };
export type DiagramsListResponse = { items: DiagramListItem[] };

/* ---------- 文档翻译占位（服务不在时的兜底渲染） ---------- */

export type DocBlock = {
  heading: string;
  sourceText: string;
  translatedText: string;
};

/* ---------- 翻译服务响应（services/translator POST /v1/translate/doc） ---------- */

/** 响应里的块：只保留渲染所需字段（astMeta 体积大，前端不消费） */
export type TranslatorBlock = {
  blockIndex: number;
  heading?: string;
  sourceText: string;
  blockHash: string;
};

export type TranslatorTranslation = {
  blockHash: string;
  lang: string;
  text: string;
  model: string;
  pipelineVersion: string;
  status: "ok" | "partial";
  quality?: {
    codeIntact: boolean;
    anchorPreserved: boolean;
    termViolations: number;
  };
};

export type TranslatorDocResponse = {
  blocks: TranslatorBlock[];
  translations: TranslatorTranslation[];
  /** ok 块按偏移写回、partial 块显原文后的整篇 markdown */
  merged: string;
  calls: number;
  quality: { codeIntact: boolean; termViolations: number };
};

/* ---------- 图导出响应（services/diagram-builder POST /v1/export/mermaid） ---------- */

export type MermaidExportResponse = {
  /** sequence 类图不支持导出，返回 null */
  mermaid: string | null;
  /** 原始 IR 节点/组 id → Mermaid 安全 id 的映射表 */
  mapping: Record<string, string> | null;
};

/* ---------- 新端点（后端并行开发中，前端按契约调用 + 降级渲染） ---------- */

/** POST /v1/repos/:id/ask {question} */
export type AskCitation = { path: string; lines?: [number, number] };
export type AskResponse = { answer: string; citations: AskCitation[]; confidence: number };

/** GET /v1/repos/:id/path */
export type PathStep = { order: number; title: string; path: string; why: string };

/** GET /v1/compare?a=&b= */
export type CompareSide = {
  full_name: string;
  stars: number;
  forks: number;
  open_issues?: number;
  primary_language?: string | null;
  topics?: string[];
  description?: string | null;
  tier?: Tier;
};
export type CompareResponse = { a: CompareSide; b: CompareSide; shared_topics: string[] };

/** GET /v1/repos/:id/similar */
export type SimilarRepo = { full_name: string; stars: number; shared_topics: string[] };

/** GET /v1/skills?kind=skill|mcp（返回数组本身） */
export type SkillKind = "skill" | "mcp";
export type SkillItem = {
  slug: string;
  name: string;
  source_repo: string;
  install_cmd: string;
  security_rating: string;
  stars: number;
};

/** GET /v1/ops/usage —— byTask 可能是数组也可能是键值台账，且可能 {degraded:true}；用 unknown 由页面归一化 */
export type OpsUsage = { degraded?: boolean; byTask: unknown };
export type OpsTaskStat = { task: string; calls: number; costUsd: number; cacheHits: number };

/** GET /v1/ops/stats —— 字段名以后端为准，页面按常见命名归一化 */
export type OpsStats = {
  totalCalls: number;
  totalCostUsd: number;
  cacheHitRate: number;
  reposTracked: number;
};

/** GET/POST /v1/repos/:id/notes */
export type NoteItem = { id: number; body: string; createdAt: string };

/** GET /v1/search?q=（可能返回 {items} 也可能直接返回数组） */
export type SearchResponse = { q: string; items: RepoRow[] };
