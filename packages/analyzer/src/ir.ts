/**
 * 统一图 IR 的构造助手（与 packages/shared 的 DiagramIr 逐字段对齐）。
 *
 * 铁律：edges.origin 恒为 "static" —— 本包不调 LLM，连线全部来自确定性静态解析
 * （docs/ARCHITECTURE.md §0.1 D15）。节点/边 id 全部由路径派生，稳定可复现。
 */

import type { DiagramIr, IrEdge, IrGroup, IrNode } from "@gitatlas/shared";

import { round } from "./util.js";

export const IR_VERSION = "ir/v1" as const;

export interface BuildIrArgs {
  repoId: number;
  commitSha: string;
  diagramType: string;
  nodes: IrNode[];
  edges: IrEdge[];
  groups?: IrGroup[];
}

export function buildIr(args: BuildIrArgs): DiagramIr {
  return {
    version: IR_VERSION,
    repoId: args.repoId,
    commitSha: args.commitSha,
    diagramType: args.diagramType,
    nodes: args.nodes,
    edges: args.edges,
    groups: args.groups ?? [],
  } as DiagramIr;
}

export function staticNode(fields: {
  id: string;
  kind: IrNode["kind"];
  layer: IrNode["layer"];
  label: string;
  path?: string;
  group?: string;
  pagerank?: number | null;
  confidence: number;
}): IrNode {
  const node: IrNode = {
    id: fields.id,
    kind: fields.kind,
    layer: fields.layer,
    label: fields.label,
    confidence: fields.confidence,
  };
  if (fields.path !== undefined) node.path = fields.path;
  if (fields.group !== undefined) node.group = fields.group;
  if (typeof fields.pagerank === "number") node.pagerank = round(fields.pagerank);
  return node;
}

export function staticEdge(fields: {
  src: string;
  dst: string;
  type: IrEdge["type"];
  file: string;
  line: number;
  confidence: number;
}): IrEdge {
  return {
    src: fields.src,
    dst: fields.dst,
    type: fields.type,
    evidence: { file: fields.file, line: fields.line },
    confidence: fields.confidence,
    origin: "static",
  };
}

export function staticGroup(id: string, label: string, evidence: string[], confidence = 0.9): IrGroup {
  return { id, label, evidence, confidence };
}
