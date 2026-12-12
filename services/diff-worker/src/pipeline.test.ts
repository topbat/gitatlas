import { describe, it, expect } from "vitest";
import { summarizeChangeSet, compressChangeSet, type GatewayClient } from "./pipeline.js";

const base = {
  repoId: 1,
  fullName: "vllm-project/vllm",
  from: "v0.11.2",
  to: "v0.12.0",
  releaseTitle: "v0.12.0",
  fileStats: [{ dir: "vllm/v1/core", added: 800, removed: 120 }],
  apiDiffs: [{ kind: "signature_changed" as const, symbol: "LLM(engine=…)", before: "engine", after: "executor_class" }],
  depsChanged: ["pytorch 2.6→2.7"],
  commitMessages: ["feat!: default backend switched", "BREAKING CHANGE: LLM(engine=) removed"],
  licenseChanged: false,
};

const gateway: GatewayClient = async (req) => {
  void req;
  return {
    content: JSON.stringify({
      summary: "默认启用新 backend，移除 LLM(engine=) 参数",
      highlights: ["吞吐 +18%"],
      breaking_changes: [{
        kind: "signature_changed",
        symbol: "LLM(engine=)",
        before: "engine=…",
        after: "executor_class=…",
        migration: "改用 executor_class 参数",
        confidence: 0.9,
      }],
      deprecations: [],
      security: [],
      license_change: null,
      upgrade_effort: "medium",
      audience: ["user", "plugin_author"],
      learning_impact: {
        affected_docs: ["docs/quickstart.md"],
        stale_lessons: ["第 3 章：初始化参数"],
      },
      confidence: 0.86,
    }),
    model: "deepseek-v4-pro",
    usage: { costUsd: 0.02 },
  };
};

describe("diff-worker", () => {
  it("compresses change set without raw diff", () => {
    const text = compressChangeSet(base as never);
    expect(text).toContain("公开 API 变更");
    expect(text).toContain("v0.11.2 → v0.12.0");
    expect(text.length).toBeLessThan(2000);
  });

  it("breaking input routes to pro and parses summary", async () => {
    let capturedRequirePro = false;
    const spy: GatewayClient = async (req) => {
      capturedRequirePro = req.requirePro ?? false;
      return gateway(req);
    };
    const res = await summarizeChangeSet(base, spy);
    expect(capturedRequirePro).toBe(true);
    expect(res.summary?.breaking_changes.length).toBe(1);
    expect(res.summary?.learning_impact.stale_lessons.length).toBe(1);
  });

  it("non-breaking patch routes to flash", async () => {
    const spy: GatewayClient = async (req) => {
      expect(req.requirePro).toBe(false);
      return gateway(req);
    };
    const res = await summarizeChangeSet(
      { ...base, to: "v0.11.3", apiDiffs: [], commitMessages: ["fix: minor bug"] },
      spy,
    );
    expect(res.summary?.upgrade_effort).toBe("medium");
  });

  it("rejects invalid change set", async () => {
    const res = await summarizeChangeSet({ repoId: "x" }, gateway);
    expect(res.summary).toBeNull();
    expect(res.errors.length).toBeGreaterThan(0);
  });
});
