import { describe, expect, it } from "vitest";
import { estimateNodeSize, layoutDiagram } from "./layout.js";
import { makeSampleIr } from "./testing.js";

describe("layoutDiagram（ELK layered）", () => {
  it("5 节点样例（含循环边）：每个节点都有有限坐标，无 NaN", async () => {
    const layout = await layoutDiagram(makeSampleIr());
    expect(layout.nodes).toHaveLength(5);
    const ids = layout.nodes.map((n) => n.id).sort();
    expect(ids).toEqual([
      "mod:api",
      "mod:domain",
      "mod:entry",
      "mod:infra",
      "mod:svc",
    ]);
    for (const n of layout.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
      expect(Number.isFinite(n.width)).toBe(true);
      expect(Number.isFinite(n.height)).toBe(true);
      expect(Number.isNaN(n.x + n.y + n.width + n.height)).toBe(false);
      expect(n.width).toBeGreaterThanOrEqual(80);
      expect(n.height).toBe(40);
    }
  });

  it("每条边都有正交 sections，端点坐标有限", async () => {
    const layout = await layoutDiagram(makeSampleIr());
    expect(layout.edges).toHaveLength(5);
    for (const e of layout.edges) {
      expect(e.sections.length).toBeGreaterThanOrEqual(1);
      for (const s of e.sections) {
        expect(Number.isFinite(s.startPoint.x)).toBe(true);
        expect(Number.isFinite(s.startPoint.y)).toBe(true);
        expect(Number.isFinite(s.endPoint.x)).toBe(true);
        expect(Number.isFinite(s.endPoint.y)).toBe(true);
      }
    }
  });

  it("节点宽度按 label 估算：12+8×chars，最小 80", () => {
    expect(estimateNodeSize("ab")).toEqual({ width: 80, height: 40 }); // 28 → 下限 80
    expect(estimateNodeSize("abcdefghi")).toEqual({ width: 84, height: 40 }); // 12+8×9
    expect(estimateNodeSize("微服务网关聚合层组件")).toEqual({ width: 92, height: 40 }); // 12+8×10
  });

  it("悬空边（端点缺失）被过滤，不让 ELK 抛错", async () => {
    const ir = makeSampleIr();
    ir.edges.push({
      src: "mod:entry",
      dst: "mod:ghost",
      type: "call",
      origin: "static",
      confidence: 0.5,
    });
    const layout = await layoutDiagram(ir);
    expect(layout.nodes).toHaveLength(5);
    expect(layout.edges).toHaveLength(5);
  });

  it("空 IR 返回空布局", async () => {
    const ir = makeSampleIr();
    ir.nodes = [];
    ir.edges = [];
    expect(await layoutDiagram(ir)).toEqual({ nodes: [], edges: [] });
  });
});
