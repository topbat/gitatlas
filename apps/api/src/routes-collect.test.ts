import { describe, expect, it } from "vitest";
import { createTestDb, collectionRuns, deadLetters, quotaLedger, repoEvents, repos } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import { buildServer } from "./server.js";

function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * 60_000);
}

function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

async function seedRepo(db: Db) {
  const [row] = await db
    .insert(repos)
    .values({ githubId: 418419, fullName: "vllm/star-demo", stars: 1000 })
    .returning();
  return row;
}

async function insertRun(
  db: Db,
  values: Partial<typeof collectionRuns.$inferInsert> & Pick<typeof collectionRuns.$inferInsert, "task" | "status">,
) {
  const startedAt = values.startedAt ?? minutesAgo(30);
  await db.insert(collectionRuns).values({
    startedAt,
    finishedAt: new Date(startedAt.getTime() + 1_200),
    durationMs: 1_200,
    ...values,
  });
}

describe("GET /v1/ops/tasks", () => {
  it("返回 14 个任务、24h 成功率（skipped 不进分母）、lastRun/nextRun 与配额水位", async () => {
    const { db } = await createTestDb();
    await insertRun(db, { task: "releases", status: "ok" });
    await insertRun(db, { task: "releases", status: "failed", errorKind: "source_unavailable" });
    await insertRun(db, { task: "releases", status: "skipped" });
    await insertRun(db, { task: "repo-snapshot", status: "ok", etagHit: true, costRequests: 0 });
    await db.insert(quotaLedger).values({
      dt: utcDay(),
      window: "core",
      used: 4300,
      limit: 5000,
    });
    await db.insert(deadLetters).values({
      task: "releases",
      payload: { repoFullName: "vllm/star-demo" },
      errorKind: "source_unavailable",
      attempts: 5,
    });

    const app = await buildServer({ db });
    const res = await app.inject({ method: "GET", url: "/v1/ops/tasks" });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.tasks).toHaveLength(14);
    expect(body.tasks.map((task: { name: string }) => task.name)).toContain("repo-snapshot");
    expect(body.hint).toBeUndefined();

    const releases = body.tasks.find((task: { name: string }) => task.name === "releases");
    expect(releases.successRate24h).toBeCloseTo(0.5); // 1 ok / (1 ok + 1 failed)
    expect(releases.runs24h).toEqual({ ok: 1, failed: 1, skipped: 1 });
    expect(releases.successRate7d).toBeCloseTo(0.5);
    expect(releases.etagHitRate24h).toBe(0);
    expect(releases.failed24h).toBe(1);
    expect(releases.lastRun).toMatchObject({ task: "releases", status: "skipped" });
    expect(releases.backlog).toBe(1);
    expect(releases.nextRun).toMatch(/Z$/);

    const snapshot = body.tasks.find((task: { name: string }) => task.name === "repo-snapshot");
    expect(snapshot.lastRun).toMatchObject({ etagHit: true, costRequests: 0 });
    expect(snapshot.successRate24h).toBe(1);
    expect(snapshot.etagHitRate24h).toBe(1);
    expect(snapshot.costRequests24h).toBe(0);

    // 没有运行记录的任务：成功率必须是 null，不是 0
    const contributors = body.tasks.find((task: { name: string }) => task.name === "contributors");
    expect(contributors.successRate24h).toBeNull();
    expect(contributors.successRate7d).toBeNull();
    expect(contributors.etagHitRate24h).toBeNull();
    expect(contributors.lastRun).toBeNull();

    expect(body.quota.dt).toBe(utcDay());
    expect(body.quota.windows).toEqual([
      expect.objectContaining({ window: "core", used: 4300, limit: 5000, remaining: 700 }),
    ]);
  });

  it("空库：200 + 14 个任务 + hint，不编造数字", async () => {
    const { db } = await createTestDb();
    const app = await buildServer({ db });
    const res = await app.inject({ method: "GET", url: "/v1/ops/tasks" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.tasks).toHaveLength(14);
    expect(body.tasks.every((task: { successRate24h: unknown }) => task.successRate24h === null)).toBe(true);
    expect(body.hint).toContain("没有运行记录");
    expect(body.quota.windows).toEqual([]);
  });

  it("数据库故障 → 503 + hint", async () => {
    const broken = {
      select: () => {
        throw new Error("connection refused");
      },
    } as unknown as Db;
    const app = await buildServer({ db: broken });
    const res = await app.inject({ method: "GET", url: "/v1/ops/tasks" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: "database_unavailable" });
    expect(res.json().hint).toContain("DATABASE_URL");
  });

  it("同一毫秒入库的多次运行：lastRun 取 id 最大的那条（不随查询计划漂移）", async () => {
    const { db } = await createTestDb();
    // CI 上三条 insert 常落在同一毫秒，曾经让 lastRun 随机变成 failed
    const ts = minutesAgo(15);
    await insertRun(db, { task: "releases", status: "ok", startedAt: ts });
    await insertRun(db, { task: "releases", status: "failed", startedAt: ts });
    await insertRun(db, { task: "releases", status: "skipped", startedAt: ts });

    const app = await buildServer({ db });
    const body = (await app.inject({ method: "GET", url: "/v1/ops/tasks" })).json();
    const releases = body.tasks.find((task: { name: string }) => task.name === "releases");
    expect(releases.lastRun).toMatchObject({ task: "releases", status: "skipped" });
    expect(releases.runs24h).toEqual({ ok: 1, failed: 1, skipped: 1 });

    const runs = (await app.inject({ method: "GET", url: "/v1/ops/tasks/releases/runs?limit=2" })).json();
    expect(runs.items.map((item: { status: string }) => item.status)).toEqual(["skipped", "failed"]);
  });
});

describe("GET /v1/ops/tasks/:name/runs", () => {
  it("按任务过滤并遵守 limit；未知任务 404", async () => {
    const { db } = await createTestDb();
    await insertRun(db, { task: "releases", status: "ok", startedAt: minutesAgo(10) });
    await insertRun(db, { task: "releases", status: "failed", startedAt: minutesAgo(5) });

    const app = await buildServer({ db });
    const res = await app.inject({ method: "GET", url: "/v1/ops/tasks/releases/runs?limit=1" });
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toHaveLength(1);
    expect(res.json().items[0].status).toBe("failed"); // 最新在前

    const unknown = await app.inject({ method: "GET", url: "/v1/ops/tasks/nope/runs" });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ error: "unknown_task" });
  });
});

describe("GET /v1/ops/dlq + replay", () => {
  it("默认只返回未处理死信；已重放返回 409；不存在 404", async () => {
    const { db } = await createTestDb();
    const [openLetter] = await db
      .insert(deadLetters)
      .values({
        task: "releases",
        payload: { repoFullName: "vllm/star-demo" },
        errorKind: "source_unavailable",
        attempts: 5,
      })
      .returning();
    await db.insert(deadLetters).values({
      task: "star-history",
      payload: {},
      errorKind: "timeout",
      attempts: 5,
      resolved: true,
      replayedAt: new Date(),
    });

    const app = await buildServer({ db });
    const list = await app.inject({ method: "GET", url: "/v1/ops/dlq" });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);
    expect(list.json().items[0]).toMatchObject({ id: openLetter.id, resolved: false });

    const all = await app.inject({ method: "GET", url: "/v1/ops/dlq?includeResolved=1" });
    expect(all.json().items).toHaveLength(2);

    const replayed = await app.inject({ method: "POST", url: `/v1/ops/dlq/${openLetter.id + 1}/replay` });
    expect(replayed.statusCode).toBe(409);
    expect(replayed.json()).toMatchObject({ error: "already_replayed" });

    const missing = await app.inject({ method: "POST", url: "/v1/ops/dlq/99999/replay" });
    expect(missing.statusCode).toBe(404);

    const invalid = await app.inject({ method: "POST", url: "/v1/ops/dlq/abc/replay" });
    expect(invalid.statusCode).toBe(400);
  });
});

describe("GET /v1/ops/freshness", () => {
  it("从 repo_events / collection_runs 聚合 P50/P95；无样本返回 null", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    // 固定基准时刻：多次调用 minutesAgo 会差几毫秒，P50 断言需要精确值
    const base = Date.now();
    const at = (minutes: number) => new Date(base - minutes * 60_000);
    // release：上游发布 10 分钟前，入库 5 分钟前 → 5 分钟时延
    await db.insert(repoEvents).values({
      repoId: repo.id,
      type: "release",
      payload: { tag: "v2.1.0" },
      occurredAt: at(10),
      createdAt: at(5),
      dedupeKey: `${repo.id}:release:v2.1.0`,
    });
    // star：20 分钟前观测，10 分钟前的榜单重算完成 → 10 分钟
    await db.insert(repoEvents).values({
      repoId: repo.id,
      type: "star",
      payload: { stars: 1000 },
      occurredAt: at(20),
      createdAt: at(20),
      dedupeKey: `${repo.id}:star:2026-12-13`,
    });
    await insertRun(db, {
      task: "rankings-recompute",
      status: "ok",
      startedAt: at(12),
      finishedAt: at(10),
    });

    const app = await buildServer({ db });
    const res = await app.inject({ method: "GET", url: "/v1/ops/freshness" });
    expect(res.statusCode).toBe(200);
    const metrics = res.json().metrics;

    expect(metrics.releaseToDetail.samples).toBe(1);
    expect(metrics.releaseToDetail.p50).toBe(300_000);
    expect(metrics.releaseToDetail.p95).toBe(300_000);

    expect(metrics.starToRanking.samples).toBe(1);
    expect(metrics.starToRanking.p50).toBe(600_000);

    // 没有通知数据：null + 说明，不返回 0
    expect(metrics.releaseToNotify).toMatchObject({ p50: null, samples: 0, available: false });
    expect(metrics.advisoryToPage).toMatchObject({ p50: null, p95: null, samples: 0 });
  });

  it("空库返回 null 而不是 0", async () => {
    const { db } = await createTestDb();
    const app = await buildServer({ db });
    const res = await app.inject({ method: "GET", url: "/v1/ops/freshness" });
    expect(res.statusCode).toBe(200);
    for (const metric of Object.values(res.json().metrics) as { p50: number | null; p95: number | null }[]) {
      expect(metric.p50).toBeNull();
      expect(metric.p95).toBeNull();
    }
  });
});

describe("GET /v1/ops/quota 与 /v1/ops/ready", () => {
  it("配额窗口水位；空账本返回空数组 + hint", async () => {
    const { db } = await createTestDb();
    const app = await buildServer({ db });

    const empty = await app.inject({ method: "GET", url: "/v1/ops/quota" });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().windows).toEqual([]);
    expect(empty.json().hint).toBeDefined();

    await db.insert(quotaLedger).values({ dt: utcDay(), window: "core", used: 100, limit: 5000 });
    await db.insert(quotaLedger).values({ dt: utcDay(), window: "search", used: 3, limit: 30 });
    const res = await app.inject({ method: "GET", url: "/v1/ops/quota" });
    const windows = res.json().windows;
    expect(windows).toHaveLength(2);
    expect(windows.find((w: { window: string }) => w.window === "core")).toMatchObject({
      used: 100,
      remaining: 4900,
      ratio: 0.02,
    });

    const ready = await app.inject({ method: "GET", url: "/v1/ops/ready" });
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toEqual({ ready: true, tasks: 14 });
  });
});
