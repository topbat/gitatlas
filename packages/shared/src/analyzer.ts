/**
 * 静态分析产物契约（M2.2：analyzer Python → TS 迁移）。
 *
 * 为什么要有这层：Python analyzer 与 TS analyzer 必须产出**同一份**可比较的
 * 结果，否则「100 仓 IR diff 一致率 ≥90%」的迁移门禁无从测起。这里定义
 * 归一化结果 + 规范化比较函数，迁移脚本与测试共用。
 *
 * 归一化规则（parity 判定口径）：
 * - nodes/edges 只比 id/src/dst/type/layer，按 id 排序后比较（忽略布局与标签措辞）；
 * - flow 只比 from/to/order（标签是 LLM/规则文案，不参与一致性判定）；
 * - modules 只比 name/path/deps（deps 排序后比较）。
 */
import type { DiagramIr } from "./ir.js";

export const ANALYZER_VERSION = "analyzer-ts/v1";
/** 迁移门禁：100 仓 IR 一致率下限（docs/DIAGRAMS.md §7 迁移） */
export const ANALYZER_PARITY_MIN = 0.9;

export type AnalyzerModule = {
  name: string;
  path: string;
  files: number;
  loc: number | null;
  deps: string[];
  entry: boolean;
};

export type AnalyzerFlowStep = {
  order: number;
  from: string;
  to: string;
  label: string;
  evidence: string | null;
};

export type AnalyzerKeyFile = {
  path: string;
  role: "entry" | "core" | "config" | "test" | "doc";
  pagerank: number | null;
  /** 建议阅读顺序，1 起 */
  order: number;
  reason: string | null;
};

export type AnalyzerTechItem = {
  name: string;
  kind: "language" | "framework" | "build" | "runtime" | "other";
  confidence: number;
};

export type AnalyzerDiagram = {
  type: "module_dep" | "sequence" | "c4_component";
  ir: DiagramIr;
  steps: AnalyzerFlowStep[] | null;
};

export type AnalyzerMetrics = {
  files: number;
  loc: number;
  symbols: number;
  /** 解析不了的 import 数（诚实信号，不隐藏） */
  unresolvedImports: number;
};

export type AnalyzerResult = {
  version: string;
  commitSha: string;
  /** 主语言；识别不出为 null */
  language: string | null;
  modules: AnalyzerModule[];
  /** 强连通分量（模块名数组）；analyzer 不可用时为空数组 + warnings */
  cycles: string[][];
  flow: AnalyzerFlowStep[];
  keyFiles: AnalyzerKeyFile[];
  techStack: AnalyzerTechItem[];
  diagrams: AnalyzerDiagram[];
  metrics: AnalyzerMetrics;
  /** 降级/跳过原因（如「Python 仅 regex 适配器」），页面与服务端都需要显示 */
  warnings: string[];
};

export type AnalyzerInput = {
  /** 仓库根目录（绝对路径） */
  root: string;
  commitSha: string;
  repoId: number;
  /** 只分析这些扩展名，默认按语言自动；测试可收窄 */
  includeExtensions?: string[];
  maxFiles?: number;
};

/** 规范化 IR：排序 + 只保留一致性判定需要的字段 */
export function canonicalIr(ir: DiagramIr): {
  nodes: Array<{ id: string; layer: string }>;
  edges: Array<{ src: string; dst: string; type: string }>;
} {
  const nodes = [...(ir.nodes ?? [])]
    .map((n) => ({ id: String(n.id), layer: String(n.layer) }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const edges = [...(ir.edges ?? [])]
    .map((e) => ({ src: String(e.src), dst: String(e.dst), type: String(e.type) }))
    .sort((a, b) => {
      const ka = `${a.src}\u0000${a.dst}\u0000${a.type}`;
      const kb = `${b.src}\u0000${b.dst}\u0000${b.type}`;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  return { nodes, edges };
}

/**
 * 两个分析结果的相似度（0–1），用于迁移门禁。
 * 分母 = 两侧条目总数；分子 = 完全相等的条目数（节点按 id+layer，边按三元组）。
 * 两侧都为空 → 1（一致地「没有东西」）；只有一侧为空 → 0。
 */
export function parityScore(a: DiagramIr, b: DiagramIr): number {
  const ca = canonicalIr(a);
  const cb = canonicalIr(b);
  const nodeKey = (n: { id: string; layer: string }) => `${n.id}\u0000${n.layer}`;
  const edgeKey = (e: { src: string; dst: string; type: string }) => `${e.src}\u0000${e.dst}\u0000${e.type}`;
  const total = ca.nodes.length + cb.nodes.length + ca.edges.length + cb.edges.length;
  if (total === 0) return 1;
  const bNodes = new Set(cb.nodes.map(nodeKey));
  const bEdges = new Set(cb.edges.map(edgeKey));
  let same = 0;
  for (const n of ca.nodes) if (bNodes.has(nodeKey(n))) same += 1;
  for (const e of ca.edges) if (bEdges.has(edgeKey(e))) same += 1;
  return (same * 2) / total;
}
