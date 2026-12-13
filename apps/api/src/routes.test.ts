import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildServer } from "./server.js";
import { seed } from "./seed.js";
import { createTestDb, diagramIr } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";

async function appWithSeed() {
  const { db } = await createTestDb();
  await seed(db);
  const app = await buildServer({ db });
  const list = await app.inject({ method: "GET", url: "/v1/rankings?limit=10" });
  const bySlug: Record<string, number> = {};
  for (const r of list.json().items as Array<{ fullName: string; repoId: number }>) {
    bySlug[r.fullName] = r.repoId;
  }
  return { app, db, bySlug };
}

describe("CORS", () => {
  it("echoes request origin", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "http://localhost:5173" },
    });
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });
});

describe("GET /v1/search", () => {
  it("matches fullName via ILIKE", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: "/v1/search?q=vllm" });
    expect(res.statusCode).toBe(200);
    const items = res.json().items;
    expect(items.length).toBe(1);
    expect(items[0].fullName).toBe("vllm-project/vllm");
  });

  it("matches topics via jsonb containment", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: "/v1/search?q=agent" });
    const names = res.json().items.map((r: { fullName: string }) => r.fullName).sort();
    expect(names).toEqual(["deepseek-ai/deepseek-harness", "openai/codex"]);
  });

  it("400 without q", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: "/v1/search" });
    expect(res.statusCode).toBe(400);
  });
});

describe("GET /v1/compare", () => {
  it("returns side-by-side stats and topic intersection", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({
      method: "GET",
      url: "/v1/compare?a=openai/codex&b=deepseek-ai/deepseek-harness",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.a.fullName).toBe("openai/codex");
    expect(body.b.tier).toBe("A");
    expect(body.a.stars).toBeGreaterThan(0);
    expect(body.sharedTopics).toEqual(["agent"]);
  });

  it("404 with missing repo list", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({
      method: "GET",
      url: "/v1/compare?a=openai/codex&b=foo/bar",
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().missing).toEqual(["foo/bar"]);
  });

  it("400 without query params", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: "/v1/compare" });
    expect(res.statusCode).toBe(400);
  });
});

describe("GET /v1/repos/:id/similar", () => {
  it("ranks topic overlap first, tops at 5", async () => {
    const { app, bySlug } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: `/v1/repos/${bySlug["deepseek-ai/deepseek-harness"]}/similar` });
    expect(res.statusCode).toBe(200);
    const items = res.json().items;
    expect(items.length).toBe(3);
    expect(items[0].fullName).toBe("openai/codex");
    expect(items[0].sharedTopics).toEqual(["agent"]);
    expect(items[0].score).toBe(2); // 1 topic × 2，语言不同
  });

  it("404 unknown id", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: "/v1/repos/9999/similar" });
    expect(res.statusCode).toBe(404);
  });
});

describe("GET /v1/repos/:id/path", () => {
  // vllm 现在同时有 module_dep 与 sequence 两张图，pathRoute 会优先 sequence，
  // 所以 module_dep 的 BFS 行为用只挂了 module_dep 的 harness 来验证。
  it("builds entry→infra BFS steps from module_dep IR", async () => {
    const { app, bySlug } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: `/v1/repos/${bySlug["deepseek-ai/deepseek-harness"]}/path` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.source).toBe("module_dep");
    expect(body.steps.map((s: { title: string }) => s.title)).toEqual(["入口层", "引擎", "执行核心", "插件层"]);
    expect(body.steps[0].path).toBe("src/entrypoints");
    expect(body.steps[0].why).toContain("入口");
    expect(body.steps[3].why).toContain("最后");
    expect(body.steps.map((s: { order: number }) => s.order)).toEqual([0, 1, 2, 3]);
  });

  it("prefers sequence IR when present", async () => {
    const { app, db, bySlug } = await appWithSeed();
    const sdkId = bySlug["modelcontextprotocol/python-sdk"];
    await db.insert(diagramIr).values({
      repoId: sdkId,
      commitSha: "d4e5f60718293a4b",
      diagramType: "sequence",
      ir: {
        nodes: [
          { id: "s:user", kind: "external", layer: "entry", label: "用户" },
          { id: "s:api", kind: "service", layer: "svc", label: "API 网关" },
          { id: "s:db", kind: "db", layer: "infra", label: "PGlite" },
        ],
        edges: [
          { src: "s:user", dst: "s:api" },
          { src: "s:api", dst: "s:db" },
        ],
      },
    });
    const res = await app.inject({ method: "GET", url: `/v1/repos/${sdkId}/path` });
    expect(res.json().source).toBe("sequence");
    expect(res.json().steps.length).toBe(3);
    expect(res.json().steps[2].title).toBe("PGlite");
  });

  it("404 with hint when repo has no IR", async () => {
    const { app, bySlug } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: `/v1/repos/${bySlug["openai/codex"]}/path` });
    expect(res.statusCode).toBe(404);
    expect(res.json().hint).toContain("pnpm analyze");
  });
});

describe("GET /v1/skills", () => {
  it("lists seeded catalog (10 entries)", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: "/v1/skills" });
    const items = res.json().items;
    expect(items.length).toBe(10);
    expect(items[0].stars).toBeGreaterThanOrEqual(items[items.length - 1].stars);
  });

  it("filters by kind and security", async () => {
    const { app } = await appWithSeed();
    const mcp = await app.inject({ method: "GET", url: "/v1/skills?kind=mcp" });
    expect(mcp.json().items.length).toBe(5);
    expect(mcp.json().items.every((s: { kind: string }) => s.kind === "mcp")).toBe(true);

    const verified = await app.inject({ method: "GET", url: "/v1/skills?security=verified" });
    expect(verified.json().items.length).toBe(4);
    expect(
      verified.json().items.every((s: { securityRating: string }) => s.securityRating === "verified"),
    ).toBe(true);
    // NVIDIA SkillSpector 必须在 verified 名单（安全评级强制）
    expect(verified.json().items.some((s: { sourceRepo: string }) => s.sourceRepo === "NVIDIA/SkillSpector")).toBe(true);
  });
});

describe("GET /v1/ops/*", () => {
  let savedGatewayUrl: string | undefined;
  beforeAll(() => {
    savedGatewayUrl = process.env.GATEWAY_URL;
    process.env.GATEWAY_URL = "http://127.0.0.1:59999"; // 无人监听的端口 → 稳定降级
  });
  afterAll(() => {
    if (savedGatewayUrl === undefined) delete process.env.GATEWAY_URL;
    else process.env.GATEWAY_URL = savedGatewayUrl;
  });

  it("usage degrades when gateway is down", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: "/v1/ops/usage" });
    expect(res.statusCode).toBe(200);
    expect(res.json().degraded).toBe(true);
    expect(res.json().usage).toBeNull();
  });

  it("stats counts repos/chapters/translations and avg confidence", async () => {
    const { app } = await appWithSeed();
    const res = await app.inject({ method: "GET", url: "/v1/ops/stats" });
    expect(res.json()).toEqual({
      repos: 4,
      chapters: 5,
      translations: 0,
      avgConfidence: 0.84, // (0.90 + 0.86 + 0.82 + 0.84 + 0.78) / 5
    });
  });
});

describe("POST /v1/repos/:id/analyze", () => {
  it("409 when IR already exists", async () => {
    const { app, bySlug } = await appWithSeed();
    const res = await app.inject({ method: "POST", url: `/v1/repos/${bySlug["vllm-project/vllm"]}/analyze` });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("已有");
  });

  it("501 with CLI hint when no IR", async () => {
    const { app, bySlug } = await appWithSeed();
    const res = await app.inject({ method: "POST", url: `/v1/repos/${bySlug["openai/codex"]}/analyze` });
    expect(res.statusCode).toBe(501);
    expect(res.json().hint).toContain("pnpm analyze");
  });
});

describe("subscriptions / collections / notes (x-user-id)", () => {
  it("subscribe → list → unsubscribe flow", async () => {
    const { app, bySlug } = await appWithSeed();
    const vllm = bySlug["vllm-project/vllm"];
    const headers = { "x-user-id": "u1" };

    const sub = await app.inject({ method: "POST", url: `/v1/repos/${vllm}/subscribe`, headers });
    expect(sub.json()).toMatchObject({ ok: true, userId: "u1", repoId: vllm });

    const mine = await app.inject({ method: "GET", url: "/v1/me/subscriptions", headers });
    expect(mine.json().items.length).toBe(1);
    expect(mine.json().items[0].fullName).toBe("vllm-project/vllm");

    const unsub = await app.inject({ method: "DELETE", url: `/v1/repos/${vllm}/unsubscribe`, headers });
    expect(unsub.json().removed).toBe(1);
    const empty = await app.inject({ method: "GET", url: "/v1/me/subscriptions", headers });
    expect(empty.json().items.length).toBe(0);
  });

  it("defaults userId to anonymous", async () => {
    const { app, bySlug } = await appWithSeed();
    const sub = await app.inject({
      method: "POST",
      url: `/v1/repos/${bySlug["openai/codex"]}/subscribe`,
    });
    expect(sub.json().userId).toBe("anonymous");
  });

  it("collections upsert by (user, repo) and filter by status", async () => {
    const { app, bySlug } = await appWithSeed();
    const headers = { "x-user-id": "u2" };
    const vllm = bySlug["vllm-project/vllm"];

    const c1 = await app.inject({
      method: "POST", url: "/v1/me/collections", headers,
      payload: { repoId: vllm, status: "learning" },
    });
    expect(c1.json().status).toBe("learning");
    // 重复收藏 → 状态被更新（upsert）
    await app.inject({
      method: "POST", url: "/v1/me/collections", headers,
      payload: { repoId: vllm, status: "done" },
    });
    const learning = await app.inject({ method: "GET", url: "/v1/me/collections?status=learning", headers });
    expect(learning.json().items.length).toBe(0);
    const done = await app.inject({ method: "GET", url: "/v1/me/collections?status=done", headers });
    expect(done.json().items.length).toBe(1);
  });

  it("collections 400 on invalid body / 404 on unknown repo", async () => {
    const { app } = await appWithSeed();
    const bad = await app.inject({ method: "POST", url: "/v1/me/collections", payload: {} });
    expect(bad.statusCode).toBe(400);
    const missing = await app.inject({
      method: "POST", url: "/v1/me/collections",
      payload: { repoId: 9999 },
    });
    expect(missing.statusCode).toBe(404);
  });

  it("notes are scoped per user and repo", async () => {
    const { app, bySlug } = await appWithSeed();
    const vllm = bySlug["vllm-project/vllm"];
    const u1 = { "x-user-id": "u1" };

    const note = await app.inject({
      method: "POST", url: `/v1/repos/${vllm}/notes`, headers: u1,
      payload: { body: "先读 scheduler.py", path: "vllm/v1/core/scheduler.py" },
    });
    expect(note.json().ok).toBe(true);

    const mine = await app.inject({ method: "GET", url: `/v1/repos/${vllm}/notes`, headers: u1 });
    expect(mine.json().items.length).toBe(1);

    const other = await app.inject({
      method: "GET", url: `/v1/repos/${vllm}/notes`,
      headers: { "x-user-id": "someone-else" },
    });
    expect(other.json().items.length).toBe(0);
  });
});
