import { describe, it, expect, beforeAll } from "vitest";
import { rankingResponseSchema } from "@gitatlas/shared";
import { createTestDb } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import type { FastifyInstance } from "fastify";
import { buildServer } from "./server.js";
import { seed } from "./seed.js";
import { computeBoard, loadBoardData, persistBoard } from "./ranking-service.js";

let db: Db;
let app: FastifyInstance;

beforeAll(async () => {
  const created = await createTestDb();
  db = created.db;
  await seed(db);
  app = await buildServer({ db });
});

describe("GET /v1/rankings", () => {
  it("200 + rankingResponseSchema：live、降序、30 点 series 与 why", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/rankings?board=trending_d7&limit=4" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-rankings-source"]).toBe("live");

    const parsed = rankingResponseSchema.safeParse(res.json());
    expect(parsed.success).toBe(true);
    const body = parsed.data!;
    expect(body.board).toBe("trending_d7");
    expect(body.source).toBe("live");
    expect(body.scoring).toMatchObject({ version: "rank/v1", k: 500, alpha: 0.6 });
    expect(body.items).toHaveLength(4);
    for (let i = 1; i < body.items.length; i += 1) {
      expect(body.items[i - 1].rankScore!).toBeGreaterThanOrEqual(body.items[i].rankScore!);
    }
    const first = body.items[0];
    expect(first.repoId).toBeGreaterThan(0);
    expect(first.confidence).not.toBeNull();
    expect(first.series.length).toBeGreaterThan(0);
    expect(first.series.length).toBeLessThanOrEqual(30);
    expect(first.why.length).toBeGreaterThan(0);
    expect(first.why[0].value).not.toBe("—");
  });

  it("lang / category / minConfidence 过滤", async () => {
    const py = await app.inject({ method: "GET", url: "/v1/rankings?board=trending_d7&lang=Python" });
    expect(py.statusCode).toBe(200);
    expect(py.json().items.length).toBeGreaterThan(0);
    expect(py.json().items.every((i: { primaryLanguage: string }) => i.primaryLanguage === "Python")).toBe(true);

    const agent = await app.inject({ method: "GET", url: "/v1/rankings?board=trending_d7&category=agent" });
    expect(agent.json().items.every((i: { categories: string[] }) => i.categories.includes("agent"))).toBe(true);

    const strict = await app.inject({ method: "GET", url: "/v1/rankings?board=trending_d7&minConfidence=0.95" });
    expect(strict.statusCode).toBe(200);
    expect(strict.json().items).toEqual([]);
  });

  it("非法 board → 400 并列出合法值", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/rankings?board=fastest_7d" });
    expect(res.statusCode).toBe(400);
    expect(res.json().validBoards).toHaveLength(6);
    expect(res.json().validBoards).toContain("trending_d7");
  });

  it("非法 limit / minConfidence → 400", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/rankings?limit=0" })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/v1/rankings?minConfidence=1.5" })).statusCode).toBe(400);
  });

  it("6 个 board 都能算出合法响应（空榜也是空 items 而非报错）", async () => {
    for (const board of ["trending_d1", "trending_d7", "fastest", "most_used", "new", "active"]) {
      const res = await app.inject({ method: "GET", url: `/v1/rankings?board=${board}` });
      expect(res.statusCode).toBe(200);
      expect(rankingResponseSchema.safeParse(res.json()).success).toBe(true);
    }
  });

  it("movers 按 7 日增量日均值排序", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/rankings/trending_d7/movers?limit=3" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.basis).toBe("starsDelta7d / 7");
    expect(body.items.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < body.items.length; i += 1) {
      expect(body.items[i - 1].dayAvg).toBeGreaterThanOrEqual(body.items[i].dayAvg);
    }
    expect(body.items[0]).toMatchObject({ dayAvg: expect.any(Number) });
  });

  it("movers 非法 board → 400", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/rankings/nope/movers" });
    expect(res.statusCode).toBe(400);
    expect(res.json().validBoards).toHaveLength(6);
  });
});

describe("GET /v1/meta", () => {
  it("只返回真实计数；尚无快照时 snapshotsAsOf=null", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/meta" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.repos).toBe(4);
    expect(body.snapshotsAsOf).toBeNull();
    expect(body.boards).toHaveLength(6);
    expect(body.boards.every((b: { snapshots: number }) => b.snapshots === 0)).toBe(true);
  });
});

describe("GET /v1/repos/:owner/:repo", () => {
  it("保留 repos 字段，追加 series / scores / releases / why", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/repos/vllm-project/vllm" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.fullName).toBe("vllm-project/vllm");
    expect(body.id).toBeGreaterThan(0);
    expect(body.series).toHaveLength(30);
    expect(body.series[0].dt <= body.series[29].dt).toBe(true);
    expect(body.scores.health.overall).not.toBeNull();
    expect(body.scores.health.dims).toHaveProperty("activity");
    expect(body.scores.health.weights).toHaveProperty("activity");
    expect(body.scores.learn.overall).not.toBeNull();
    expect(body.releases.length).toBeGreaterThan(0);
    expect(body.releases.length).toBeLessThanOrEqual(5);
    expect(body.why).toBeNull();
  });

  it("未知仓库 404", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/repos/acme/does-not-exist" });
    expect(res.statusCode).toBe(404);
  });
});

describe("快照快路径", () => {
  it("写入当日快照后，rankings 与 repo.why 都从快照读取", async () => {
    const now = new Date();
    const dt = now.toISOString().slice(0, 10);
    const rows = await loadBoardData(db, { now });
    const computed = computeBoard("trending_d7", rows, { now, limit: 20 });
    expect(computed.items.length).toBe(4);
    await persistBoard(db, "trending_d7", computed.items, dt);

    const res = await app.inject({ method: "GET", url: "/v1/rankings?board=trending_d7" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-rankings-source"]).toBe("snapshot");
    const body = res.json();
    expect(body.source).toBe("snapshot");
    expect(body.asOf).toBe(`${dt}T00:00:00.000Z`);
    expect(body.items.map((i: { repoId: number }) => i.repoId)).toEqual(
      computed.items.map((i) => i.repoId),
    );

    const detail = await app.inject({ method: "GET", url: "/v1/repos/vllm-project/vllm" });
    expect(detail.json().why).toMatchObject({ board: "trending_d7" });
    expect(detail.json().why.factors.length).toBeGreaterThan(0);

    const meta = await app.inject({ method: "GET", url: "/v1/meta" });
    expect(meta.json().snapshotsAsOf).toBe(`${dt}T00:00:00.000Z`);
    expect(meta.json().boards.find((b: { board: string }) => b.board === "trending_d7").snapshots).toBe(4);
  });
});

describe("空库", () => {
  it("rankings 200 + 空 items；meta 返回 0 与 asOf:null", async () => {
    const { db: emptyDb } = await createTestDb();
    const emptyApp = await buildServer({ db: emptyDb });

    const rankings = await emptyApp.inject({ method: "GET", url: "/v1/rankings?board=trending_d7" });
    expect(rankings.statusCode).toBe(200);
    expect(rankings.json().items).toEqual([]);
    expect(rankingResponseSchema.safeParse(rankings.json()).success).toBe(true);

    const meta = await emptyApp.inject({ method: "GET", url: "/v1/meta" });
    expect(meta.json()).toMatchObject({ repos: 0, snapshotsAsOf: null });
    expect(meta.json().boards).toHaveLength(6);
  });
});
