/**
 * M2.1 深读页读契约测试：真实表 → TabEnvelope。
 *
 * 两类断言：
 *  1. seed 之后 vllm 的 7 个 Tab 都有内容，且关键字段来自真实表（生态的数字与 seed 一致）
 *  2. 空库时每个 Tab 必须 state=empty / data=null / notes 非空——不允许用 0 或空字符串冒充
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildServer } from "./server.js";
import { seed } from "./seed.js";
import { createTestDb } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import { DEEP_DIVE_TABS, type DeepDiveTab } from "@gitatlas/shared";

const VLLM = "vllm-project/vllm";
const TABS = [...DEEP_DIVE_TABS];

let seededApp: FastifyInstance;
let seededDb: Db;
let emptyApp: FastifyInstance;
let emptyDb: Db;

const tabUrl = (fullName: string, tab: string) => `/v1/repos/${fullName}/tabs/${tab}`;

async function readTab(app: FastifyInstance, fullName: string, tab: DeepDiveTab) {
  const res = await app.inject({ method: "GET", url: tabUrl(fullName, tab) });
  expect(res.statusCode, `${fullName} ${tab}`).toBe(200);
  return res.json();
}

beforeAll(async () => {
  const seeded = await createTestDb();
  seededDb = seeded.db;
  await seed(seeded.db);
  seededApp = await buildServer({ db: seeded.db });

  const empty = await createTestDb();
  emptyDb = empty.db;
  emptyApp = await buildServer({ db: empty.db });
}, 120_000);

afterAll(async () => {
  await seededApp?.close();
  await emptyApp?.close();
});

describe("seed 后的 vllm：7 个 Tab 都能回答自己的问题", () => {
  it("overview：summary / positioning / techStack / health / learn 全部非 null", async () => {
    const body = await readTab(seededApp, VLLM, "overview");
    expect(body.tab).toBe("overview");
    expect(body.state).not.toBe("empty");
    expect(Number.isNaN(Date.parse(body.asOf))).toBe(false);

    expect(body.data.summary).toMatchObject({ model: "deepseek-chat", sourceCommit: "a1b2c3d4e5f60718" });
    // 前端契约：四个键缺一不可，generatedAt 必须是 ISO 字符串
    expect(Object.keys(body.data.summary).sort()).toEqual(
      ["generatedAt", "model", "sourceCommit", "text"],
    );
    expect(Number.isNaN(Date.parse(body.data.summary.generatedAt))).toBe(false);
    expect(body.data.summary.text.length).toBeGreaterThan(20);
    expect(body.data.positioning.what).toContain("PagedAttention");
    expect(body.data.positioning.notFit.length).toBeGreaterThan(0);
    expect(body.data.techStack.map((t: { name: string }) => t.name)).toContain("Python");
    // techStack.kind 只能是契约里的五种
    for (const item of body.data.techStack as Array<{ name: string; kind: string; confidence: number }>) {
      expect(["language", "framework", "build", "runtime", "other"]).toContain(item.kind);
      expect(typeof item.confidence).toBe("number");
    }
    expect(body.data.health.overall).toBe(95);
    expect(body.data.learn.overall).toBe(87);
    // 维度必须带 label 与权重，缺失维度只能是 null
    expect(body.data.health.dims.length).toBeGreaterThan(0);
    expect(body.data.health.dims[0].label.length).toBeGreaterThan(0);
  });

  it("arch：三张图 + 模块 + 调用链 + 章节摘要", async () => {
    const body = await readTab(seededApp, VLLM, "arch");
    expect(body.state).toBe("ready");
    const types = body.data.diagrams.map((d: { type: string }) => d.type);
    expect(types).toEqual(expect.arrayContaining(["c4_component", "module_dep", "sequence"]));
    expect(body.data.modules.length).toBe(4);
    expect(body.data.modules[0]).toMatchObject({ name: "入口层", entry: true });
    expect(body.data.flow.length).toBe(5);
    expect(body.data.flow[0].evidence).toContain(":118");
    expect(body.data.chapters.length).toBe(5);
    const a1 = body.data.chapters.find((c: { id: string }) => c.id === "A1_architecture");
    expect(a1.summary).toContain("EngineCore");
    expect(a1.confidence).toBeCloseTo(0.9, 5);
    // 环检测没有入库通道 → 空数组，但必须有说明
    expect(body.data.cycles).toEqual([]);
    expect(body.notes.join(" ")).toContain("循环依赖");
  });

  it("arch 的 IR 满足前端渲染契约（节点非空、边两端都在 nodes 里）", async () => {
    const body = await readTab(seededApp, VLLM, "arch");
    const EDGE_TYPES = ["import", "call", "inherit", "http", "sql", "mq", "config", "tool_call"];
    expect(body.data.diagrams.length).toBe(3);

    for (const diagram of body.data.diagrams) {
      const ir = diagram.ir as {
        version: string;
        repoId: number;
        commitSha: string;
        diagramType: string;
        nodes: Array<{ id: string; kind: string; layer: string; label: string; path?: string; confidence: number }>;
        edges: Array<{ src: string; dst: string; type: string; origin: string; evidence?: { file: string; line?: number } }>;
        groups: unknown[];
      };
      expect(ir.version).toBe("ir/v1");
      expect(ir.diagramType).toBe(diagram.type); // 类型原值，不做驼峰改写
      expect(ir.commitSha).toBe("a1b2c3d4e5f60718");
      expect(ir.nodes.length).toBeGreaterThan(0);
      expect(Array.isArray(ir.groups)).toBe(true);

      const ids = new Set(ir.nodes.map((n) => n.id));
      for (const node of ir.nodes) {
        expect(node.id.length).toBeGreaterThan(0);
        expect(node.label.length).toBeGreaterThan(0);
        expect(typeof node.layer).toBe("string");
      }
      for (const edge of ir.edges) {
        // 端点不在 nodes 里的边会被前端丢弃，所以必须两端都存在
        expect(ids.has(edge.src), `${diagram.type} ${edge.src}`).toBe(true);
        expect(ids.has(edge.dst), `${diagram.type} ${edge.dst}`).toBe(true);
        expect(EDGE_TYPES).toContain(edge.type);
        expect(["static", "derived"]).toContain(edge.origin);
        expect(edge.evidence?.file.length ?? 0).toBeGreaterThan(0);
      }
    }
  });

  it("run：A 级 + 沙箱验证依据", async () => {
    const body = await readTab(seededApp, VLLM, "run");
    expect(body.state).toBe("ready");
    expect(body.data.rating).toBe("A");
    expect(body.data.ratingBasis).toBe("verified");
    expect(body.data.steps.length).toBe(5);
    expect(body.data.steps[0].cmd).toContain("uv pip install");
    expect(body.data.env.length).toBe(3);
    expect(body.data.services[0]).toMatchObject({ name: "OpenAI 兼容 API", port: "8000" });
    expect(body.data.verify).toMatchObject({ status: "pass" });
    expect(body.data.verify.verifiedAt).not.toBeNull();
    expect(body.data.confidence).toBeCloseTo(0.93, 5);
  });

  it("timeline：release 人话摘要 + 事件流", async () => {
    const body = await readTab(seededApp, VLLM, "timeline");
    expect(body.state).toBe("ready");
    expect(body.data.releases.length).toBeGreaterThanOrEqual(2);
    const breaking = body.data.releases.find((r: { tag: string }) => r.tag === "v0.12.0");
    expect(breaking.breaking).toBe(true);
    expect(breaking.summaryStatus).toBe("final");
    expect(breaking.migrationNote).toContain("step()");
    expect(breaking.perf.length).toBe(2);
    expect(body.data.events.length).toBe(6);
    expect(body.data.events[0].occurredAt >= body.data.events[1].occurredAt).toBe(true);
  });

  it("eco：dependents / downloads 与 seed 完全一致，公告分 patched 与 affected", async () => {
    const body = await readTab(seededApp, VLLM, "eco");
    expect(body.state).toBe("ready");
    expect(body.data.dependents).toMatchObject({ count: 1842, source: "ecosyste.ms" });
    expect(body.data.dependents.licenseNote).toContain("CC BY-SA");
    expect(body.data.downloads).toMatchObject({
      count30d: 4_820_000,
      ecosystem: "pypi",
      packageName: "vllm",
    });
    expect(body.data.deps.length).toBe(8);
    expect(body.data.deps.filter((d: { outdated: boolean | null }) => d.outdated === true).length).toBe(2);
    expect(body.data.advisories.length).toBe(2);
    expect(body.data.advisories.map((a: { status: string }) => a.status).sort()).toEqual(["affected", "patched"]);
    expect(body.data.advisories.map((a: { severity: string }) => a.severity).sort()).toEqual(["high", "moderate"]);
    expect(body.data.advisoriesCheckedAt).not.toBeNull();
    // 依赖能反查到命中的公告 id
    const torch = body.data.deps.find((d: { name: string }) => d.name === "torch");
    expect(torch.advisory).toBe("GHSA-8p5q-3h4w-9c6m");
  });

  it("docs：译文一律 null、状态 none、note 指向 M3", async () => {
    const body = await readTab(seededApp, VLLM, "docs");
    expect(body.state).toBe("partial"); // 原文齐了、译文还没有
    expect(body.data.path).toContain("README");
    expect(body.data.blocks.length).toBe(6);
    expect(body.data.blocks.every((b: { translated: string | null }) => b.translated === null)).toBe(true);
    expect(body.data.blocks.every((b: { translationStatus: string }) => b.translationStatus === "none")).toBe(true);
    expect(body.data.translatedRatio).toBeNull();
    // 前端会原样展示这两句：不能声称「翻译在 M3 提供」，也不能暗示有译文
    expect(body.data.note).toContain("缺译文的块只显示原文");
    expect(body.data.note).not.toContain("M3");
    expect(body.notes.join(" ")).toContain("translations 没有该 commit 的译文");
    expect(body.notes.join(" ")).not.toContain("M3");
    expect(body.data.blocks[0].sourceText.length).toBeGreaterThan(40);
  });

  it("learn：关键文件按 order 排序，quiz 带可证伪 evidence", async () => {
    const body = await readTab(seededApp, VLLM, "learn");
    expect(body.state).toBe("ready");
    expect(body.data.keyFiles.length).toBe(8);
    expect(body.data.keyFiles.map((f: { order: number }) => f.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(body.data.readingOrder[0]).toBe("vllm/v1/core/scheduler.py");
    expect(body.data.keyFiles[0]).toMatchObject({ role: "core" });
    expect(body.data.quiz.length).toBe(5);
    const first = body.data.quiz[0].questions[0];
    expect(first.options.length).toBe(4);
    expect(first.answer).toBeGreaterThanOrEqual(0);
    expect(first.answer).toBeLessThan(first.options.length);
    expect(first.evidence).toMatch(/:\d+/);
    expect(body.data.quiz.every((q: { questions: unknown[] }) => q.questions.length === 2)).toBe(true);
  });

  it("其余三个仓的 overview / arch / run / timeline 有内容", async () => {
    for (const fullName of [
      "openai/codex",
      "deepseek-ai/deepseek-harness",
      "modelcontextprotocol/python-sdk",
    ]) {
      for (const tab of ["overview", "arch", "run", "timeline"] as const) {
        const body = await readTab(seededApp, fullName, tab);
        expect(body.state, `${fullName} ${tab}`).not.toBe("empty");
        expect(body.data, `${fullName} ${tab}`).not.toBeNull();
      }
    }
  });
});

describe("空库：不许伪造数据", () => {
  it("每个 Tab 都是 empty / data=null / notes 非空", async () => {
    // 空库先塞一个仓库主档（采集会先落 repos，深读产物随后才有）
    const { repos } = await import("@gitatlas/db");
    await emptyDb.insert(repos).values({
      githubId: 991,
      fullName: "acme/empty",
      stars: 12,
      tier: "C",
    });

    for (const tab of TABS) {
      const body = await readTab(emptyApp, "acme/empty", tab);
      expect(body.tab).toBe(tab);
      expect(body.state, tab).toBe("empty");
      expect(body.data, tab).toBeNull();
      expect(body.notes.length, tab).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(body.asOf))).toBe(false);
    }
  });

  it("仓库不存在 → 404（Tab 与详情一致）", async () => {
    const tab = await emptyApp.inject({ method: "GET", url: tabUrl("nobody/nothing", "overview") });
    expect(tab.statusCode).toBe(404);
    expect(tab.json().error).toBe("repo not found");

    const detail = await emptyApp.inject({ method: "GET", url: "/v1/repos/nobody/nothing" });
    expect(detail.statusCode).toBe(404);
  });
});

describe("参数校验", () => {
  it("非法 tab → 400 并列出合法值", async () => {
    const res = await seededApp.inject({ method: "GET", url: tabUrl(VLLM, "readme") });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.error).toBe("invalid tab");
    expect(body.validTabs).toEqual(TABS);
  });

  it("不存在的仓库 → 404", async () => {
    const res = await seededApp.inject({ method: "GET", url: tabUrl("vllm-project/nope", "overview") });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("repo not found");
  });
});

describe("仓库详情：增量字段不破坏旧字段", () => {
  it("contributorsCount / usage / runbookRating 存在，旧字段语义不变", async () => {
    const res = await seededApp.inject({ method: "GET", url: `/v1/repos/${VLLM}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    // 新增字段
    expect(body.contributorsCount).toBe(5);
    expect(body.usage).toEqual({ dependents: 1842, downloads: 4_820_000 });
    expect(body.runbookRating).toBe("A");

    // 旧字段保持不变（抽 2 个断言）
    expect(body.fullName).toBe(VLLM);
    expect(body.id).toBeGreaterThan(0);
    expect(body.scores.health.overall).toBe(95);
    expect(body.series.length).toBe(30);
    expect(Array.isArray(body.releases)).toBe(true);
  });

  it("无生态数据的仓：usage 为 null 而不是 0", async () => {
    const res = await seededApp.inject({ method: "GET", url: "/v1/repos/openai/codex" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.usage).toBeNull();
    expect(body.runbookRating).toBe("C");
    expect(body.contributorsCount).toBeNull();
  });
});

describe("幂等性", () => {
  it("重复 seed 不报错且不放大数据", async () => {
    const before = await readTab(seededApp, VLLM, "eco");
    await seed(seededDb);
    const after = await readTab(seededApp, VLLM, "eco");
    expect(after.data.deps.length).toBe(before.data.deps.length);
    expect(after.data.advisories.length).toBe(before.data.advisories.length);
    const learn = await readTab(seededApp, VLLM, "learn");
    expect(learn.data.keyFiles.length).toBe(8);
    const arch = await readTab(seededApp, VLLM, "arch");
    expect(arch.data.diagrams.length).toBe(3);
  });
});
