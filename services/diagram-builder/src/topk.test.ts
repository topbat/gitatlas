import { describe, expect, it } from "vitest";
import { topK } from "./topk.js";
import { makeChainIr } from "./testing.js";

describe("topK 降维", () => {
  it("70 节点降到 60：只保留两端入选的边与仍有成员的 groups", () => {
    const ir = makeChainIr(70);
    const sub = topK(ir, 60);
    expect(sub.nodes).toHaveLength(60);
    const ids = new Set(sub.nodes.map((n) => n.id));
    for (const e of sub.edges) {
      expect(ids.has(e.src)).toBe(true);
      expect(ids.has(e.dst)).toBe(true);
    }
    const groupIds = new Set(sub.nodes.map((n) => n.group));
    expect(sub.groups.length).toBeGreaterThan(0);
    for (const g of sub.groups) expect(groupIds.has(g.id)).toBe(true);
    expect(sub.version).toBe("ir/v1");
  });

  it("有 pagerank 用 pagerank：末节点度数低但 pagerank 高，仍入选", () => {
    const ir = makeChainIr(70);
    const last = ir.nodes[ir.nodes.length - 1].id;
    const sub = topK(ir, 60);
    expect(sub.nodes.some((n) => n.id === last)).toBe(true);
  });

  it("节点数不超过 K 时原样返回", () => {
    const ir = makeChainIr(70);
    expect(topK(ir, 100)).toBe(ir);
    expect(topK(ir, 70)).toBe(ir);
  });
});
