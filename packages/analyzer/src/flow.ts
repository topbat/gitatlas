/**
 * 核心调用链（时序图）—— 入口 → 核心的静态链路，每一步带 file:line 证据。
 *
 * 框架指纹法（与 Python 侧 sequence.py 同算法，确定性、无 LLM）：
 * 1. 起点：入口文件（main/app/cli/index/server/...）与路由文件（FastAPI/Flask 装饰器、
 *    Express/Koa 的 app.get/post）；
 * 2. 沿文件级 import 图做 BFS 最短路径树扩展主链路；
 * 3. 终点：infra 层文件，或含外部 HTTP 调用点（httpx/requests/fetch/axios）的文件
 *    —— 后者注入合成参与者 ext:network；
 * 4. 每条边是一个 step，severity 不进 IR；步骤顺序即 BFS 发现顺序；
 * 5. 某起点可达集合内没有终点时，warnings 标注「链路不完整」。
 */

import type { AnalyzerFlowStep, DiagramIr, IrEdge, IrNode } from "@gitatlas/shared";

import { findCalls, findPyRoutes, findTsRoutes, isEntryFile, type CallSite, type RouteSite } from "./fingerprints.js";
import { buildIr, staticEdge, staticNode } from "./ir.js";
import { ADAPTER_MODES, langOfPath, type Lang } from "./languages.js";
import { LAYER_ORDER, classifyFileLayer, type Layer } from "./layers.js";
import type { Graph, GraphEdge } from "./modules.js";
import { compareStr } from "./util.js";

export const EXT_ID = "ext:network";
export const EXT_LABEL = "外部 HTTP 服务";

const CONF_EXPLICIT = 0.9;
const CONF_HEURISTIC = 0.6;

interface Fingerprints {
  routes: Map<string, RouteSite[]>;
  httpCalls: Map<string, CallSite[]>;
  sqlCalls: Map<string, CallSite[]>;
}

export interface SequenceResult {
  ir: DiagramIr;
  steps: AnalyzerFlowStep[];
  warnings: string[];
}

function collectFingerprints(
  fileGraph: Graph,
  sources: Map<string, string>,
): Fingerprints {
  const routes = new Map<string, RouteSite[]>();
  const httpCalls = new Map<string, CallSite[]>();
  const sqlCalls = new Map<string, CallSite[]>();
  for (const uid of [...fileGraph.scan.units.keys()].sort(compareStr)) {
    const rel = uid.startsWith("file:") ? uid.slice("file:".length) : uid;
    const lang: Lang | null = langOfPath(rel);
    if (lang === null) continue;
    const source = sources.get(rel) ?? "";
    const found = lang === "python" ? findPyRoutes(source) : findTsRoutes(source);
    if (found.length > 0) routes.set(rel, found);
    for (const call of findCalls(source, lang)) {
      if (call.kind === "http") {
        const list = httpCalls.get(rel) ?? [];
        list.push(call);
        httpCalls.set(rel, list);
      } else {
        const list = sqlCalls.get(rel) ?? [];
        list.push(call);
        sqlCalls.set(rel, list);
      }
    }
  }
  return { routes, httpCalls, sqlCalls };
}

export function buildSequence(
  args: {
    repoId: number;
    commitSha: string;
    fileGraph: Graph;
    sources: Map<string, string>;
  },
): SequenceResult {
  const { fileGraph, sources } = args;
  const fp = collectFingerprints(fileGraph, sources);

  const relOf = (uid: string): string => (uid.startsWith("file:") ? uid.slice("file:".length) : uid);
  const layerOf = (uid: string): Layer =>
    classifyFileLayer(relOf(uid), { hasRoutes: fp.routes.has(relOf(uid)) });
  const isTerminal = (uid: string): boolean =>
    layerOf(uid) === "infra" || fp.httpCalls.has(relOf(uid));

  const adj = new Map<string, GraphEdge[]>();
  for (const edge of fileGraph.edges) {
    const list = adj.get(edge.src) ?? [];
    list.push(edge);
    adj.set(edge.src, list);
  }
  for (const list of adj.values()) {
    list.sort((a, b) => compareStr(a.dst, b.dst) || a.evidence.line - b.evidence.line);
  }

  const starts = fileGraph.nodeIds
    .filter((uid) => isEntryFile(relOf(uid)) || fp.routes.has(relOf(uid)))
    .sort((a, b) => (LAYER_ORDER[layerOf(a)] ?? 9) - (LAYER_ORDER[layerOf(b)] ?? 9) || compareStr(a, b));

  const steps: AnalyzerFlowStep[] = [];
  const edges: IrEdge[] = [];
  const seenPairs = new Set<string>();
  const participants = new Map<string, Layer>();
  const warnings: string[] = [];

  const stepType = (src: string, dst: string): IrEdge["type"] => {
    if (dst === EXT_ID) return "http";
    const ls = layerOf(src);
    const ld = layerOf(dst);
    if (ld === "infra" && fp.sqlCalls.has(relOf(dst))) return "sql";
    if (ld === "api" && (ls === "entry" || ls === "api")) return "http";
    return "call";
  };

  const stepLabel = (src: string, type: IrEdge["type"]): string => {
    const rel = relOf(src);
    if (type === "http" && (fp.routes.get(rel)?.length ?? 0) > 0) {
      const site = fp.routes.get(rel)![0];
      return `${site.method} ${site.path}`.trim();
    }
    if (type === "http") return "HTTP";
    if (type === "sql") return "sql";
    return "call";
  };

  for (const start of starts) {
    if (!participants.has(start)) participants.set(start, layerOf(start));
    const visited = new Set<string>([start]);
    const parent = new Map<string, GraphEdge>();
    const order: string[] = [];
    const queue: string[] = [start];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      order.push(cur);
      if (isTerminal(cur)) continue;
      for (const edge of adj.get(cur) ?? []) {
        if (!visited.has(edge.dst)) {
          visited.add(edge.dst);
          parent.set(edge.dst, edge);
          queue.push(edge.dst);
        }
      }
    }
    const hasTerminal = [...visited].some((uid) => isTerminal(uid));
    if (!hasTerminal) {
      let deepest = [...visited][0];
      for (const uid of visited) {
        const a = LAYER_ORDER[layerOf(uid)] ?? 9;
        const b = LAYER_ORDER[layerOf(deepest)] ?? 9;
        if (a > b || (a === b && compareStr(uid, deepest) > 0)) deepest = uid;
      }
      warnings.push(`链路不完整：止于 ${layerOf(deepest)}（${relOf(deepest)}）`);
    }
    for (const uid of order) {
      if (uid === start) continue;
      const edge = parent.get(uid);
      if (!edge) continue;
      const pairKey = `${edge.src}\u0000${edge.dst}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      const type = stepType(edge.src, edge.dst);
      const orderIndex = steps.length + 1;
      edges.push(
        staticEdge({
          src: edge.src,
          dst: edge.dst,
          type,
          file: edge.evidence.file,
          line: edge.evidence.line,
          confidence: edge.confidence,
        }),
      );
      steps.push({
        order: orderIndex,
        from: edge.src,
        to: edge.dst,
        label: stepLabel(edge.src, type),
        evidence: `${edge.evidence.file}:${edge.evidence.line}`,
      });
      if (!participants.has(edge.src)) participants.set(edge.src, layerOf(edge.src));
      if (!participants.has(edge.dst)) participants.set(edge.dst, layerOf(edge.dst));
    }
  }

  // 外部调用点 -> 合成 external 参与者（仅当调用点已在链路上）
  let extUsed = false;
  for (const uid of [...participants.keys()].sort(compareStr)) {
    const calls = fp.httpCalls.get(relOf(uid));
    if (!calls || calls.length === 0) continue;
    extUsed = true;
    const site = calls[0];
    const orderIndex = steps.length + 1;
    edges.push(
      staticEdge({
        src: uid,
        dst: EXT_ID,
        type: "http",
        file: relOf(uid),
        line: site.line,
        // 指纹启发式
        confidence: CONF_HEURISTIC,
      }),
    );
    steps.push({
      order: orderIndex,
      from: uid,
      to: EXT_ID,
      label: `${site.detail}（外部调用）`,
      evidence: `${relOf(uid)}:${site.line}`,
    });
  }

  const nodes: IrNode[] = [...participants.keys()]
    .sort((a, b) => (LAYER_ORDER[participants.get(a)!] ?? 9) - (LAYER_ORDER[participants.get(b)!] ?? 9) || compareStr(a, b))
    .map((uid) =>
      staticNode({
        id: uid,
        kind: "file",
        layer: participants.get(uid)!,
        label: relOf(uid).split("/").pop() ?? relOf(uid),
        path: relOf(uid),
        confidence: fileConfidence(relOf(uid)),
      }),
    );
  if (extUsed) {
    nodes.push(
      staticNode({
        id: EXT_ID,
        kind: "external",
        layer: "external",
        label: EXT_LABEL,
        confidence: CONF_HEURISTIC,
      }),
    );
  }

  const ir = buildIr({
    repoId: args.repoId,
    commitSha: args.commitSha,
    diagramType: "sequence",
    nodes,
    edges,
    groups: [],
  });
  return { ir, steps, warnings };
}

/** 文件节点 confidence：所在语言若是 regex 适配器则 0.6，否则 0.9。 */
export function fileConfidence(rel: string): number {
  const lang = langOfPath(rel);
  return lang !== null && ADAPTER_MODES[lang] === "regex" ? CONF_HEURISTIC : CONF_EXPLICIT;
}
