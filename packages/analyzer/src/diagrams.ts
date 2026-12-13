/**
 * 三种 DiagramIr 产物（origin 全部 "static"，节点/边 id 稳定可复现）：
 * - module_dep：模块依赖图（节点 = 模块单元，边 = import）；
 * - c4_component：组件图（节点 = 源文件，layer 用 classifyFileLayer）；
 * - sequence：核心调用链（参与者 + 边的步骤序号在 AnalyzerResult.flow 里）。
 */

import type { DiagramIr } from "@gitatlas/shared";

import { buildSequence, fileConfidence, type SequenceResult } from "./flow.js";
import { buildIr, staticEdge, staticGroup, staticNode } from "./ir.js";
import { classifyFileLayer, classifyLayer, hasEntryFile } from "./layers.js";
import { ADAPTER_MODES, type Lang } from "./languages.js";
import type { Graph } from "./modules.js";
import { compareStr, dirname } from "./util.js";

const CONF_EXPLICIT = 0.9;
const CONF_HEURISTIC = 0.6;

function unitConfidence(langs: readonly Lang[]): number {
  return langs.some((lang) => ADAPTER_MODES[lang] === "regex")
    ? CONF_HEURISTIC
    : CONF_EXPLICIT;
}

/** 模块单元所在目录（文件单元取其目录，根为 "."）。 */
function moduleDir(rel: string): string {
  const dir = dirname(rel);
  return dir === "" ? "." : dir;
}

/** 模块依赖图。 */
export function buildModuleDepDiagram(args: {
  repoId: number;
  commitSha: string;
  graph: Graph;
}): DiagramIr {
  const { graph } = args;
  const nodes = graph.nodeIds.map((unitId) => {
    const unit = graph.scan.units.get(unitId)!;
    let layer = classifyLayer(unit.path);
    if (layer === "svc" && hasEntryFile(unit.files)) layer = "entry";
    const group = unitGroup(unit.isFileUnit, unit.isFileUnit ? moduleDir(unit.path) : unit.path, unit.path);
    return staticNode({
      id: unitId,
      kind: "module",
      layer,
      label: unit.label,
      path: unit.path,
      group: group.id,
      pagerank: graph.metrics.pagerank[unitId] ?? 0,
      confidence: unitConfidence(unit.langs),
    });
  });

  const groups = new Map<string, { label: string; evidence: string[] }>();
  for (const unitId of graph.nodeIds) {
    const unit = graph.scan.units.get(unitId)!;
    const group = unitGroup(unit.isFileUnit, unit.isFileUnit ? moduleDir(unit.path) : unit.path, unit.path);
    if (!groups.has(group.id)) {
      groups.set(group.id, { label: group.label, evidence: [group.evidence] });
    }
  }

  return buildIr({
    repoId: args.repoId,
    commitSha: args.commitSha,
    diagramType: "module_dep",
    nodes,
    edges: graph.edges.map((edge) =>
      staticEdge({
        src: edge.src,
        dst: edge.dst,
        type: "import",
        file: edge.evidence.file,
        line: edge.evidence.line,
        confidence: edge.confidence,
      }),
    ),
    groups: [...groups.keys()]
      .sort(compareStr)
      .map((id) => staticGroup(id, groups.get(id)!.label, groups.get(id)!.evidence)),
  });
}

/** c4_component（文件级组件图）。 */
export function buildComponentDiagram(args: {
  repoId: number;
  commitSha: string;
  graph: Graph;
}): DiagramIr {
  const { graph } = args;
  const nodes = graph.nodeIds.map((uid) => {
    const rel = uid.startsWith("file:") ? uid.slice("file:".length) : uid;
    const group = fileGroup(rel);
    return staticNode({
      id: uid,
      kind: "file",
      layer: classifyFileLayer(rel),
      label: rel.split("/").pop() ?? rel,
      path: rel,
      group: group.id,
      pagerank: graph.metrics.pagerank[uid] ?? 0,
      confidence: fileConfidence(rel),
    });
  });

  const groups = new Map<string, { label: string; evidence: string[] }>();
  for (const uid of graph.nodeIds) {
    const rel = uid.startsWith("file:") ? uid.slice("file:".length) : uid;
    const group = fileGroup(rel);
    if (!groups.has(group.id)) {
      groups.set(group.id, { label: group.label, evidence: [group.evidence] });
    }
  }

  return buildIr({
    repoId: args.repoId,
    commitSha: args.commitSha,
    diagramType: "c4_component",
    nodes,
    edges: graph.edges.map((edge) =>
      staticEdge({
        src: edge.src,
        dst: edge.dst,
        type: "import",
        file: edge.evidence.file,
        line: edge.evidence.line,
        confidence: edge.confidence,
      }),
    ),
    groups: [...groups.keys()]
      .sort(compareStr)
      .map((id) => staticGroup(id, groups.get(id)!.label, groups.get(id)!.evidence)),
  });
}

/** 时序图（同时返回 flow steps 与完整性 warnings）。 */
export function buildSequenceDiagram(args: {
  repoId: number;
  commitSha: string;
  fileGraph: Graph;
  sources: Map<string, string>;
}): SequenceResult {
  return buildSequence(args);
}

function unitGroup(
  isFileUnit: boolean,
  dirPath: string,
  unitPath: string,
): { id: string; label: string; evidence: string } {
  let top: string;
  if (isFileUnit) {
    if (dirPath === "" || dirPath === ".") return { id: "g:root", label: "(root)", evidence: "*" };
    top = dirPath.split("/")[0];
  } else {
    top = unitPath.split("/")[0];
  }
  return { id: `g:${top}`, label: top, evidence: `${top}/*` };
}

function fileGroup(rel: string): { id: string; label: string; evidence: string } {
  if (!rel.includes("/")) return { id: "g:root", label: "(root)", evidence: "*" };
  const top = rel.split("/")[0];
  return { id: `g:${top}`, label: top, evidence: `${top}/*` };
}
