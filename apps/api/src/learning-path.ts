/**
 * 学习路径（PRD C5）：优先最新 sequence IR，否则 module_dep IR。
 * 从 entry 层 BFS 到 infra 层，产出 [{order, title, path?, why}]。
 */

type LooseIrNode = {
  id: string;
  label?: string;
  path?: string;
  layer?: string;
};

type LooseIr = {
  nodes?: LooseIrNode[];
  edges?: Array<{ src: string; dst: string }>;
};

export type PathStep = { order: number; title: string; path?: string; why: string };

const LAYER_RANK: Record<string, number> = {
  entry: 0, api: 1, svc: 2, domain: 3, infra: 4, external: 9,
};
const LAYER_ZH: Record<string, string> = {
  entry: "入口层", api: "接口层", svc: "服务层", domain: "领域层", infra: "基础设施层", external: "外部依赖",
};

/** 任意合法 IR（nodes+edges）→ 学习步骤；无 entry→infra 通路时按层级兜底排序 */
export function buildLearningPath(ir: LooseIr): PathStep[] {
  const nodes = ir.nodes ?? [];
  if (nodes.length === 0) return [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  for (const e of ir.edges ?? []) {
    if (!byId.has(e.src) || !byId.has(e.dst)) continue;
    adj.set(e.src, [...(adj.get(e.src) ?? []), e.dst]);
  }

  const isInfra = (n: LooseIrNode) => n.layer === "infra";

  // BFS：从每个 entry 找到最近的 infra，取最短链
  let best: LooseIrNode[] | null = null;
  for (const start of nodes.filter((n) => n.layer === "entry")) {
    const prev = new Map<string, string | null>([[start.id, null]]);
    const queue: string[] = [start.id];
    while (queue.length) {
      const cur = queue.shift()!;
      if (isInfra(byId.get(cur)!)) {
        const chain: LooseIrNode[] = [];
        let p: string | null = cur;
        while (p) {
          chain.unshift(byId.get(p)!);
          p = prev.get(p) ?? null;
        }
        if (!best || chain.length < best.length) best = chain;
        break;
      }
      for (const nx of adj.get(cur) ?? []) {
        if (!prev.has(nx)) {
          prev.set(nx, cur);
          queue.push(nx);
        }
      }
    }
  }

  // 兜底：无通路（或无 entry）时按 entry→api→svc→domain→infra 排序
  const chain = best ?? [...nodes]
    .sort((a, b) => (LAYER_RANK[a.layer ?? ""] ?? 5) - (LAYER_RANK[b.layer ?? ""] ?? 5))
    .slice(0, 8);

  return chain.map((n, i) => ({
    order: i,
    title: n.label || n.id,
    path: n.path,
    why: i === 0
      ? `系统入口（${LAYER_ZH[n.layer ?? ""] ?? n.layer ?? "模块"}），从这里开始阅读`
      : isInfra(n)
        ? "最底层实现，建议最后阅读"
        : `承接上层调用，属于${LAYER_ZH[n.layer ?? ""] ?? "中间层"}`,
  }));
}
