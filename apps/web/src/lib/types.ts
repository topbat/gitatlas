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

/* ---------- 文档翻译（V1 占位，真实流水线 W14 接入） ---------- */

export type DocBlock = {
  heading: string;
  sourceText: string;
  translatedText: string;
};
