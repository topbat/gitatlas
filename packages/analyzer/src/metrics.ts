/**
 * 图指标：fan-in/fan-out、PageRank（damping=0.85）、Tarjan SCC。
 * 与 services/analyzer/src/gitatlas_analyzer/metrics.py 逐行同口径，
 * 保证迁移门禁比较的层/边之外，循环检测与排序也一致。
 */

import { compareStr, round } from "./util.js";

const DAMPING = 0.85;
const TOL = 1e-9;
const MAX_ITER = 300;

export function fanInOut(
  nodeIds: readonly string[],
  edges: ReadonlyArray<readonly [string, string]>,
): { fanIn: Record<string, number>; fanOut: Record<string, number> } {
  const fanIn: Record<string, number> = {};
  const fanOut: Record<string, number> = {};
  for (const id of nodeIds) {
    fanIn[id] = 0;
    fanOut[id] = 0;
  }
  for (const [src, dst] of edges) {
    if (src in fanOut) fanOut[src] += 1;
    if (dst in fanIn) fanIn[dst] += 1;
  }
  return { fanIn, fanOut };
}

/** 标准 PageRank（含 dangling 节点重分布）。边方向 src -> dst 传流。 */
export function pagerank(
  nodeIds: readonly string[],
  edges: ReadonlyArray<readonly [string, string]>,
  options: { damping?: number; tol?: number; maxIter?: number } = {},
): Record<string, number> {
  const damping = options.damping ?? DAMPING;
  const tol = options.tol ?? TOL;
  const maxIter = options.maxIter ?? MAX_ITER;
  const n = nodeIds.length;
  if (n === 0) return {};
  const outNeighbors: Record<string, string[]> = {};
  for (const id of nodeIds) outNeighbors[id] = [];
  const seen = new Set<string>();
  for (const [src, dst] of edges) {
    const key = `${src}\u0000${dst}`;
    if (src === dst || seen.has(key)) continue;
    if (!(src in outNeighbors) || !(dst in outNeighbors)) continue;
    seen.add(key);
    outNeighbors[src].push(dst);
  }
  let ranks: Record<string, number> = {};
  for (const id of nodeIds) ranks[id] = 1 / n;
  const dangling = nodeIds.filter((id) => outNeighbors[id].length === 0);
  const base = (1 - damping) / n;
  for (let iter = 0; iter < maxIter; iter += 1) {
    let danglingSum = 0;
    for (const id of dangling) danglingSum += ranks[id];
    const next: Record<string, number> = {};
    for (const id of nodeIds) next[id] = base + (damping * danglingSum) / n;
    for (const src of nodeIds) {
      const dsts = outNeighbors[src];
      if (dsts.length === 0) continue;
      const share = (damping * ranks[src]) / dsts.length;
      for (const dst of dsts) next[dst] += share;
    }
    let err = 0;
    for (const id of nodeIds) err += Math.abs(next[id] - ranks[id]);
    ranks = next;
    if (err < tol) break;
  }
  let total = 0;
  for (const id of nodeIds) total += ranks[id];
  if (total > 0) {
    for (const id of nodeIds) ranks[id] /= total;
  }
  return ranks;
}

/** 迭代版 Tarjan。返回所有 size>1 的 SCC（自环单节点也计入），内部已排序。 */
export function tarjanScc(
  nodeIds: readonly string[],
  edges: ReadonlyArray<readonly [string, string]>,
): string[][] {
  const adj: Record<string, string[]> = {};
  for (const id of nodeIds) adj[id] = [];
  for (const [src, dst] of edges) {
    if (!(src in adj)) adj[src] = [];
    if (!adj[src].includes(dst)) adj[src].push(dst);
  }
  const indexOf = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  let counter = 0;
  const sccs: string[][] = [];

  for (const root of nodeIds) {
    if (indexOf.has(root)) continue;
    const work: Array<{ node: string; pi: number }> = [{ node: root, pi: 0 }];
    while (work.length > 0) {
      const frame = work[work.length - 1];
      const { node } = frame;
      if (frame.pi === 0) {
        indexOf.set(node, counter);
        lowlink.set(node, counter);
        counter += 1;
        stack.push(node);
        onStack.add(node);
      }
      let advanced = false;
      const children = adj[node] ?? [];
      for (let i = frame.pi; i < children.length; i += 1) {
        const child = children[i];
        if (!indexOf.has(child)) {
          frame.pi = i + 1;
          work.push({ node: child, pi: 0 });
          advanced = true;
          break;
        }
        if (onStack.has(child)) {
          lowlink.set(node, Math.min(lowlink.get(node)!, indexOf.get(child)!));
        }
      }
      if (advanced) continue;
      work.pop();
      if (work.length > 0) {
        const parent = work[work.length - 1].node;
        lowlink.set(parent, Math.min(lowlink.get(parent)!, lowlink.get(node)!));
      }
      if (lowlink.get(node) === indexOf.get(node)) {
        const scc: string[] = [];
        for (;;) {
          const w = stack.pop()!;
          onStack.delete(w);
          scc.push(w);
          if (w === node) break;
        }
        if (scc.length > 1) sccs.push(scc.sort(compareStr));
        else if ((adj[node] ?? []).includes(node)) sccs.push([node]);
      }
    }
  }
  return sccs.sort((a, b) => {
    const ka = a.join("\u0000");
    const kb = b.join("\u0000");
    return compareStr(ka, kb);
  });
}

export interface GraphMetrics {
  circles: string[][];
  pagerank: Record<string, number>;
  fanIn: Record<string, number>;
  fanOut: Record<string, number>;
}

export function computeMetrics(
  nodeIds: readonly string[],
  edges: ReadonlyArray<readonly [string, string]>,
): GraphMetrics {
  const { fanIn, fanOut } = fanInOut(nodeIds, edges);
  return { circles: tarjanScc(nodeIds, edges), pagerank: pagerank(nodeIds, edges), fanIn, fanOut };
}

/** metrics 里的 pagerank 一律保留 8 位，避免浮点尾数导致 JSON 不稳定。 */
export function roundedRanks(ranks: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of Object.keys(ranks).sort(compareStr)) out[key] = round(ranks[key]);
  return out;
}
