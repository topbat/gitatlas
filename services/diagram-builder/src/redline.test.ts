import { describe, expect, it } from "vitest";
import {
  validateDiagramContribution,
  type LlmDiagramContribution,
} from "@gitatlas/shared";
import { makeSampleIr } from "./testing.js";

/**
 * 红线演示（DIAGRAMS §2 硬规则）：LLM 只产 label/groups，连线必须来自
 * 静态分析。LLM 贡献里出现 IR 中不存在的边 → 校验必须拒绝。
 */
describe("validateDiagramContribution（LLM 连线红线）", () => {
  it("合法贡献（真实节点 label + 真实边 label + 组）通过", () => {
    const ir = makeSampleIr();
    const c: LlmDiagramContribution = {
      nodeLabels: [{ id: "mod:entry", label: "程序入口" }],
      edgeLabels: [{ src: "mod:entry", dst: "mod:api", label: "加载网关" }],
      groups: [
        { id: "g-llm", label: "LLM 命名组", confidence: 0.5, evidence: ["mod:entry"] },
      ],
    };
    expect(validateDiagramContribution(ir, c)).toEqual({ ok: true, errors: [] });
  });

  it("LLM 幻觉边（IR 中不存在该 src→dst）被拒绝", () => {
    const ir = makeSampleIr();
    const c: LlmDiagramContribution = {
      nodeLabels: [],
      // entry → infra 这条边在 IR 中不存在，属 LLM 造的假边
      edgeLabels: [
        { src: "mod:entry", dst: "mod:infra", label: "入口直连数据库" },
      ],
      groups: [],
    };
    const r = validateDiagramContribution(ir, c);
    expect(r.ok).toBe(false);
    expect(
      r.errors.some((e) => e.includes("no static edge mod:entry->mod:infra")),
    ).toBe(true);
  });

  it("引用未知节点 id 的 label 被拒绝", () => {
    const ir = makeSampleIr();
    const c: LlmDiagramContribution = {
      nodeLabels: [{ id: "mod:hallucinated", label: "不存在的模块" }],
      edgeLabels: [],
      groups: [],
    };
    const r = validateDiagramContribution(ir, c);
    expect(r.ok).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
  });
});
