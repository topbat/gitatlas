import type { DiagramIr } from "@gitatlas/shared";

/** 默认 top-K 上限（docs/DIAGRAMS.md §3：Mermaid 导出通道 ≤60 节点）。 */
export const DEFAULT_TOP_K = 60;

/**
 * 降维（DIAGRAMS §5）：按 pagerank 取 top-K 节点；无 pagerank 时按
 * fan-in + fan-out 度数打分。只保留两端都入选的边，以及仍有成员的
 * groups，输出可直接渲染的子 IR。相同分数按 id 字典序做稳定排序。
 */
export function topK(ir: DiagramIr, k: number = DEFAULT_TOP_K): DiagramIr {
  if (ir.nodes.length <= k) return ir;

  const fanIn = new Map<string, number>();
  const fanOut = new Map<string, number>();
  for (const n of ir.nodes) {
    fanIn.set(n.id, 0);
    fanOut.set(n.id, 0);
  }
  for (const e of ir.edges) {
    if (fanOut.has(e.src)) fanOut.set(e.src, (fanOut.get(e.src) ?? 0) + 1);
    if (fanIn.has(e.dst)) fanIn.set(e.dst, (fanIn.get(e.dst) ?? 0) + 1);
  }

  const scored = ir.nodes
    .map((n) => ({
      node: n,
      // 有 pagerank 用 pagerank，否则退化为度数（任务口径）
      score:
        typeof n.pagerank === "number"
          ? n.pagerank
          : (fanIn.get(n.id) ?? 0) + (fanOut.get(n.id) ?? 0),
    }))
    .sort((a, b) => b.score - a.score || (a.node.id < b.node.id ? -1 : 1));

  const kept = scored.slice(0, k).map((s) => s.node);
  const keptIds = new Set(kept.map((n) => n.id));
  const edges = ir.edges.filter((e) => keptIds.has(e.src) && keptIds.has(e.dst));
  const usedGroups = new Set(
    kept.map((n) => n.group).filter((g): g is string => g !== undefined),
  );
  const groups = ir.groups.filter((g) => usedGroups.has(g.id));
  return { ...ir, nodes: kept, edges, groups };
}
