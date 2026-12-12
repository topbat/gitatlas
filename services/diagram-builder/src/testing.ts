import type { DiagramIr, IrEdge, IrNode } from "@gitatlas/shared";

/**
 * 5 节点样例 IR：entry→api→svc→infra 主链 + svc↔domain 循环边（测试用）。
 */
export function makeSampleIr(): DiagramIr {
  const nodes: IrNode[] = [
    { id: "mod:entry", kind: "module", layer: "entry", label: "入口模块", confidence: 0.95 },
    { id: "mod:api", kind: "module", layer: "api", label: "API 网关", confidence: 0.9 },
    { id: "mod:svc", kind: "module", layer: "svc", label: "服务层", group: "g_core", confidence: 0.85 },
    { id: "mod:domain", kind: "module", layer: "domain", label: "领域核心", group: "g_core", confidence: 0.9 },
    { id: "mod:infra", kind: "module", layer: "infra", label: "持久层", confidence: 0.8 },
  ];
  const edges: IrEdge[] = [
    { src: "mod:entry", dst: "mod:api", type: "import", origin: "static", confidence: 0.9 },
    { src: "mod:api", dst: "mod:svc", type: "import", origin: "static", confidence: 0.9 },
    { src: "mod:svc", dst: "mod:domain", type: "call", origin: "static", confidence: 0.85 },
    { src: "mod:domain", dst: "mod:svc", type: "call", origin: "static", confidence: 0.6 },
    { src: "mod:svc", dst: "mod:infra", type: "sql", origin: "static", confidence: 0.8 },
  ];
  return {
    version: "ir/v1",
    repoId: 1,
    commitSha: "deadbee",
    diagramType: "dep",
    nodes,
    edges,
    groups: [
      {
        id: "g_core",
        label: "核心编排",
        confidence: 0.8,
        evidence: ["mod:svc", "mod:domain"],
      },
    ],
  };
}

/**
 * n 节点链式 IR（测试用）：id 含 `:` 与 `/`（练习 id 清洗），分 5 组，
 * 每 3 个节点加一条跨链边制造度数差异；末节点度数低但 pagerank 高。
 */
export function makeChainIr(n = 70): DiagramIr {
  const nodes: IrNode[] = Array.from({ length: n }, (_, i) => ({
    id: `mod:pkg${i % 7}/unit${i}`,
    kind: "module",
    layer: i === 0 ? "entry" : i % 2 === 0 ? "svc" : "domain",
    label: `模块 ${i}`,
    group: `g${i % 5}`,
    pagerank: i === n - 1 ? 99 : undefined,
    confidence: 0.8,
  }));
  const edges: IrEdge[] = [];
  for (let i = 0; i < n - 1; i++) {
    edges.push({
      src: nodes[i].id,
      dst: nodes[i + 1].id,
      type: "import",
      origin: "static",
      confidence: 0.8,
    });
  }
  for (let i = 0; i < n; i += 3) {
    edges.push({
      src: nodes[i].id,
      dst: nodes[(i + 13) % n].id,
      type: "call",
      origin: "static",
      confidence: 0.7,
    });
  }
  const groups = Array.from({ length: 5 }, (_, g) => ({
    id: `g${g}`,
    label: `职责组 ${g}`,
    confidence: 0.7,
    evidence: [`mod:pkg${g}/*`],
  }));
  return {
    version: "ir/v1",
    repoId: 1,
    commitSha: "deadbee",
    diagramType: "dep",
    nodes,
    edges,
    groups,
  };
}
