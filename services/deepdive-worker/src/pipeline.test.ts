import { describe, it, expect } from "vitest";
import { createTestDb } from "@gitatlas/db";
import { deepDiveChapters, deepDiveReports, repos } from "@gitatlas/db";
import { generateChapter, runDeepDive, type GatewayClient, type StaticContext } from "./pipeline.js";

const SHA = "a1b2c3d4e5f6071";

function makeCtx(overrides?: Partial<StaticContext>): StaticContext {
  return {
    repoId: 1,
    fullName: "vllm-project/vllm",
    commitSha: SHA,
    tier: "A",
    modules: [
      { id: "mod:entry", label: "入口", path: "vllm/entrypoints" },
      { id: "mod:engine", label: "引擎", path: "vllm/v1/engine" },
      { id: "mod:core", label: "核心", path: "vllm/v1/core" },
    ],
    fileSummaries: [
      { path: "vllm/v1/engine/core.py", summary: "EngineCore 消息循环" },
      { path: "vllm/v1/core/sched.py", summary: "调度器" },
    ],
    knownPaths: new Set(["vllm/v1/engine/core.py", "vllm/v1/core/sched.py"]),
    ...overrides,
  };
}

function claim(kind: string, path: string, extra?: Record<string, unknown>) {
  return {
    kind,
    statement: `claim about ${kind}`,
    evidence: [{ path, lines: [1, 20], commitSha: SHA }],
    factOrInference: "fact",
    confidence: 0.9,
    ...extra,
  };
}

function chapterJson(id: string, claims: unknown[], overrides?: Record<string, unknown>) {
  return JSON.stringify({
    id,
    title: `章节 ${id}`,
    status: "final",
    confidence: 0.85,
    claims,
    figures: [],
    quiz: [],
    ...overrides,
  });
}

const a5Final = chapterJson("A5_principles", [
  claim("violation", "vllm/v1/engine/core.py"),
  claim("violation", "vllm/v1/core/sched.py"),
  claim("violation", "vllm/v1/engine/core.py", { statement: "第三条违背点" }),
]);

/** A5 第一次 0 条违背点（触发红线重试），第二次合规 */
const a5Gateway: GatewayClient = async (req) => {
  const called = (a5Gateway as unknown as { calls: number }).calls ?? 0;
  (a5Gateway as unknown as { calls: number }).calls = called + 1;
  const firstCall = called === 0;
  void req;
  return {
    content: firstCall
      ? chapterJson("A5_principles", [claim("pattern", "vllm/v1/engine/core.py")])
      : a5Final,
    model: "deepseek-v4-pro",
    usage: { costUsd: 0.02 },
  };
};

describe("generateChapter", () => {
  it("generates a valid chapter on first attempt", async () => {
    const ctx = makeCtx();
    const gateway: GatewayClient = async () => ({
      content: chapterJson("A4_abstractions", [claim("pattern", "vllm/v1/core/sched.py")]),
      model: "deepseek-flash",
      usage: { costUsd: 0.01 },
    });
    const result = await generateChapter(ctx, "A4_abstractions", gateway);
    expect(result.attempts).toBe(1);
    expect(result.chapter?.id).toBe("A4_abstractions");
    expect(result.chapter?.claims[0].evidence[0].path).toBe("vllm/v1/core/sched.py");
  });

  it("A5 red line: zero-violation report is retried until compliant", async () => {
    (a5Gateway as unknown as { calls: number }).calls = 0;
    const result = await generateChapter(makeCtx(), "A5_principles", a5Gateway);
    expect(result.attempts).toBe(2);
    expect(result.chapter?.status).toBe("final");
    const violations = result.chapter!.claims.filter((c) => c.kind === "violation");
    expect(violations.length).toBeGreaterThanOrEqual(3);
  });

  it("invalid evidence paths fail citation validation -> null", async () => {
    const ctx = makeCtx();
    const gateway: GatewayClient = async () => ({
      content: chapterJson("A3_modules", [claim("boundary", "vllm/nonexistent/file.py")]),
      model: "deepseek-flash",
      usage: { costUsd: 0.01 },
    });
    const result = await generateChapter(ctx, "A3_modules", gateway, 2);
    expect(result.chapter).toBeNull();
    expect(result.errors.length).toBe(2);
  });

  it("invalid JSON consumes attempts", async () => {
    const ctx = makeCtx();
    const gateway: GatewayClient = async () => ({
      content: "not json at all",
      model: "deepseek-flash",
      usage: { costUsd: 0.001 },
    });
    const result = await generateChapter(ctx, "A6_scenarios", gateway, 2);
    expect(result.chapter).toBeNull();
    expect(result.errors.every((e) => e.includes("invalid JSON"))).toBe(true);
  });
});

describe("runDeepDive (PGlite persistence)", () => {
  it("generates all chapters and persists report + chapters idempotently", async () => {
    const { db } = await createTestDb();
    const ctx = makeCtx();
    await db.insert(repos).values({
      githubId: 1,
      fullName: ctx.fullName,
      tier: "A",
      headSha: SHA,
    });

    // 每章都返回合法 JSON（A5 给合规版本）
    const gateway: GatewayClient = async (req) => {
      const task = req.messages[0]!.content;
      const id = /章节：(\w+_?\w*)/.exec(task)?.[1] ?? "A1_architecture";
      const claims =
        id === "A5_principles"
          ? [
              claim("violation", "vllm/v1/engine/core.py"),
              claim("violation", "vllm/v1/core/sched.py"),
              claim("violation", "vllm/v1/engine/core.py"),
            ]
          : [claim("pattern", "vllm/v1/engine/core.py")];
      return {
        content: chapterJson(id, claims),
        model: req.requirePro ? "deepseek-v4-pro" : "deepseek-flash",
        usage: { costUsd: 0.01 },
      };
    };

    const run1 = await runDeepDive(ctx, gateway, db);
    expect(run1.persisted).toBe(7);
    expect(run1.partials).toBe(0);

    const reports = await db.select().from(deepDiveReports);
    expect(reports.length).toBe(1);
    const chapters = await db.select().from(deepDiveChapters);
    expect(chapters.length).toBe(7);

    // 幂等：重跑不产生重复行
    const run2 = await runDeepDive(ctx, gateway, db);
    expect(run2.persisted).toBe(7);
    const chapters2 = await db.select().from(deepDiveChapters);
    expect(chapters2.length).toBe(7);
    const reports2 = await db.select().from(deepDiveReports);
    expect(reports2.length).toBe(1);
  });
});
