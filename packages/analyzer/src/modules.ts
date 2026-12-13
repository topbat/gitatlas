/**
 * 模块聚合 + 依赖边（模块级 / 文件级共用同一套 import 解析）。
 *
 * 与 Python 侧 build.py 同口径：
 * - 显式 import 经真实语法解析 = 0.9；regex 降级 / 动态 import / 名字启发 = 0.6；
 * - 同一 (src,dst) 去重保留最高 confidence（相等保留先出现者，即源码顺序靠前者）；
 * - 外部依赖与模块内自引用不建边。
 */

import type { ResolveContext } from "./aliases.js";
import { classifyLayer, hasEntryFile } from "./layers.js";
import type { GraphMetrics } from "./metrics.js";
import { computeMetrics } from "./metrics.js";
import type { ScanResult } from "./scan.js";
import {
  isInternalIntent,
  resolveImport,
  specOf,
  type ImportRecord,
  type UnresolvedImport,
} from "./resolve-imports.js";
import { compareStr, round } from "./util.js";

export interface GraphEdge {
  src: string;
  dst: string;
  type: "import";
  confidence: number;
  evidence: { file: string; line: number };
}

export interface Graph {
  scan: ScanResult;
  nodeIds: string[];
  edges: GraphEdge[];
  metrics: GraphMetrics;
  unresolved: UnresolvedImport[];
}

export interface BuildDeps {
  scan: ScanResult;
  ctx: ResolveContext | null;
  goModule: string | null;
  root: string;
}

function edgeConfidence(rec: ImportRecord, heuristic: boolean): number {
  let conf = rec.confidence;
  if (rec.mode === "regex") conf = Math.min(conf, 0.6);
  if (heuristic) conf = Math.min(conf, 0.6);
  return round(conf, 2);
}

/** 把一条 import 记录解析为边；返回 null 表示不建边（外部/自引用）。 */
function toEdge(
  rec: ImportRecord,
  src: string,
  deps: BuildDeps,
  unresolved: UnresolvedImport[],
): GraphEdge | null {
  const { unitId, heuristic } = resolveImport(rec, {
    scan: deps.scan,
    ctx: deps.ctx ?? undefined,
    goModule: deps.goModule,
    root: deps.root,
  });
  if (unitId === null) {
    if (isInternalIntent(rec, {
      scan: deps.scan,
      ctx: deps.ctx ?? undefined,
      goModule: deps.goModule,
      root: deps.root,
    })) {
      unresolved.push({ file: rec.file, line: rec.imp.line, spec: specOf(rec.imp), lang: rec.lang });
    }
    return null;
  }
  if (unitId === src) return null;
  return {
    src,
    dst: unitId,
    type: "import",
    confidence: edgeConfidence(rec, heuristic),
    evidence: { file: rec.file, line: rec.imp.line },
  };
}

function dedupeEdges(all: GraphEdge[]): GraphEdge[] {
  const map = new Map<string, GraphEdge>();
  for (const edge of all) {
    const key = `${edge.src}\u0000${edge.dst}`;
    const existing = map.get(key);
    if (!existing || edge.confidence > existing.confidence) map.set(key, edge);
  }
  return [...map.values()].sort((a, b) => compareStr(a.src, b.src) || compareStr(a.dst, b.dst));
}

/** 模块依赖图（节点 = 模块单元）。 */
export function buildModuleGraph(
  scan: ScanResult,
  records: Map<string, ImportRecord[]>,
  deps: Omit<BuildDeps, "scan">,
): Graph {
  const all: GraphEdge[] = [];
  const unresolved: UnresolvedImport[] = [];
  const full: BuildDeps = { ...deps, scan };
  for (const unitId of [...scan.units.keys()].sort(compareStr)) {
    const unit = scan.units.get(unitId)!;
    for (const file of [...unit.files].sort(compareStr)) {
      for (const rec of records.get(file) ?? []) {
        const edge = toEdge(rec, unitId, full, unresolved);
        if (edge) all.push(edge);
      }
    }
  }
  const edges = dedupeEdges(all);
  const nodeIds = [...scan.units.keys()].sort(compareStr);
  const metrics = computeMetrics(
    nodeIds,
    edges.map((edge) => [edge.src, edge.dst] as const),
  );
  return { scan, nodeIds, edges, metrics, unresolved };
}

/** 文件级 import 图（节点 = 文件单元，组件图 / 时序图共用）。 */
export function buildFileGraph(
  scan: ScanResult,
  records: Map<string, ImportRecord[]>,
  deps: Omit<BuildDeps, "scan">,
): Graph {
  const all: GraphEdge[] = [];
  const unresolved: UnresolvedImport[] = [];
  const full: BuildDeps = { ...deps, scan };
  for (const file of [...scan.fileToUnit.keys()].sort(compareStr)) {
    const src = scan.fileToUnit.get(file)!;
    for (const rec of records.get(file) ?? []) {
      const edge = toEdge(rec, src, full, unresolved);
      if (edge) all.push(edge);
    }
  }
  const edges = dedupeEdges(all);
  const nodeIds = [...scan.fileToUnit.values()].sort(compareStr);
  const metrics = computeMetrics(
    nodeIds,
    edges.map((edge) => [edge.src, edge.dst] as const),
  );
  return { scan, nodeIds, edges, metrics, unresolved };
}

export type ModuleSummary = {
  name: string;
  path: string;
  files: number;
  loc: number | null;
  deps: string[];
  entry: boolean;
};

/**
 * modules 产物：模块名/路径/文件数/LOC/依赖（依赖写成模块 path，可直接跳目录）。
 * `locOf` 由调用方传入，避免二次读盘。
 */
export function summarizeModules(
  graph: Graph,
  locOf: (file: string) => number | null,
): ModuleSummary[] {
  const depsOf = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    const dstUnit = graph.scan.units.get(edge.dst);
    if (!dstUnit) continue;
    if (!depsOf.has(edge.src)) depsOf.set(edge.src, new Set());
    depsOf.get(edge.src)!.add(dstUnit.path);
  }
  const out: ModuleSummary[] = [];
  for (const unitId of graph.nodeIds) {
    const unit = graph.scan.units.get(unitId);
    if (!unit) continue;
    let loc = 0;
    let locKnown = true;
    for (const file of unit.files) {
      const value = locOf(file);
      if (value === null) locKnown = false;
      else loc += value;
    }
    const layer = classifyLayer(unit.path);
    const entry = layer === "entry" || hasEntryFile(unit.files);
    out.push({
      name: unit.label,
      path: unit.path,
      files: unit.files.length,
      loc: locKnown ? loc : null,
      deps: [...(depsOf.get(unitId) ?? new Set<string>())].sort(compareStr),
      entry,
    });
  }
  return out.sort((a, b) => compareStr(a.path, b.path));
}
