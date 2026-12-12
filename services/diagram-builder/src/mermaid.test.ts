import { describe, expect, it } from "vitest";
import { MERMAID_MAX_NODES, toMermaid } from "./mermaid.js";
import { makeChainIr, makeSampleIr } from "./testing.js";

describe("toMermaid 降维导出", () => {
  it("70 节点 IR：自动 topK，输出恰好 ≤60 个节点且含 subgraph", () => {
    const out = toMermaid(makeChainIr(70));
    expect(out).not.toBeNull();
    // 节点行 = 非 subgraph/end/边行 的 id["label"] 行
    const nodeLines = out!.mermaid
      .split("\n")
      .filter((l) => /^\s{4,8}\S+\[".*"\]$/.test(l));
    expect(nodeLines.length).toBe(MERMAID_MAX_NODES);
    expect(Object.keys(out!.mapping).length).toBeLessThanOrEqual(65); // 60 节点 + 5 组
    expect(out!.mermaid).toContain("subgraph");
    expect(out!.mermaid).toContain("flowchart LR");
  });

  it("id 含 `:` 自动映射为 m0/m1…：映射表保留原 id，产物中无 `:`", () => {
    const out = toMermaid(makeChainIr(70))!;
    const coloned = Object.keys(out.mapping).filter((k) => k.includes(":"));
    expect(coloned.length).toBeGreaterThan(0);
    for (const orig of coloned) expect(out.mapping[orig]).toMatch(/^m\d+$/);
    // 全产物（含节点 id、subgraph id、边）不允许出现 Mermaid 非法 id 字符
    expect(out.mermaid.includes(":")).toBe(false);
  });

  it("5 节点小图全量导出：安全 id 原样保留，5 条边都在", () => {
    const out = toMermaid(makeSampleIr())!;
    expect(out.mermaid).toContain("flowchart LR");
    expect((out.mermaid.match(/-->/g) ?? []).length).toBe(5);
    expect(out.mermaid).toContain("subgraph");
    expect(out.mapping["g_core"]).toBe("g_core"); // 安全 id 不改写
    expect(out.mapping["mod:entry"]).toMatch(/^m\d+$/); // `:` 必须清洗
  });

  it("sequence 类图返回 null（调用方负责降级）", () => {
    const seqIr = makeSampleIr();
    seqIr.diagramType = "seq";
    expect(toMermaid(seqIr)).toBeNull();
    seqIr.diagramType = "sequence";
    expect(toMermaid(seqIr)).toBeNull();
  });
});
