import { describe, expect, it } from "vitest";
import {
  createTestDb,
  collectionRuns,
  deadLetters,
  metricsDaily,
  rankingSnapshots,
  releases,
  repos,
  type Db,
} from "@gitatlas/db";
import { eq, sql } from "drizzle-orm";
import {
  RankingsRecomputeError,
  computeBoard,
  loadBoardData,
  readBoardSnapshot,
  type RecomputeOutcome,
} from "@gitatlas/rankings";
import { GitHubClient, type CollectorDb } from "../src/client.js";
import { MockTransport } from "../src/transport.js";
import { runTask } from "../src/runner.js";
import { getCollectTask } from "../src/tasks.js";
import { rankingsRecomputeHandler, makeRankingsRecomputeHandler } from "../src/handlers/rankings-recompute.js";
import type { TaskContext, TaskDefinition } from "../src/task-types.js";

const NOW = new Date("2026-12-13T12:00:00.000Z");
const DT = NOW.toISOString().slice(0, 10);
const day = (daysAgo: number) =>
  new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);

const noSleep = () => Promise.resolve();
const makeClient = () => new GitHubClient({ transport: new MockTransport() });

async function seedOneRepo(db: Db) {
  const [repo] = await db
    .insert(repos)
    .values({
      githubId: 9101,
      fullName: "acme/alpha",
      description: "demo",
      primaryLanguage: "Python",
      stars: 10_000,
      forks: 1_000,
      openIssues: 10,
      confidence: 0.9,
      healthScore: 85,
      learnScore: 80,
      categories: ["agent"],
      tier: "A",
      githubCreatedAt: new Date("2026-09-01T00:00:00.000Z"),
    })
    .returning({ id: repos.id });

  const metricRows = [];
  for (let i = 0; i <= 40; i += 1) {
    metricRows.push({
      repoId: repo.id,
      dt: day(i),
      stars: 10_000 - i * 20,
      commits: 5,
    });
  }
  await db.insert(metricsDaily).values(metricRows);
  await db.insert(releases).values({
    repoId: repo.id,
    tag: "v1.0.0",
    publishedAt: new Date(NOW.getTime() - 2 * 86_400_000),
  });
  return repo;
}

function context(db: Db, log: string[] = []): TaskContext {
  return {
    task: getCollectTask("rankings-recompute")!,
    db,
    client: makeClient(),
    repo: null,
    repoFullName: null,
    owner: null,
    name: null,
    payload: {},
    now: () => NOW,
    signal: new AbortController().signal,
    log: (message) => log.push(message),
  };
}

function taskWithHandler(handler: TaskDefinition["handler"]): TaskDefinition {
  const base = getCollectTask("rankings-recompute")!;
  return {
    ...base,
    handler,
    timeoutMs: 5_000,
    // 失败用例不重试：直接断言终态 + DLQ
    retry: { ...base.retry, maxAttempts: 1 },
  };
}

async function snapshotRows(db: Db) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(rankingSnapshots);
  return row.n;
}

describe("rankings-recompute handler", () => {
  it("接在 tasks.ts 上（不再走 skeleton）", () => {
    expect(getCollectTask("rankings-recompute")?.handler).toBe(rankingsRecomputeHandler);
  });

  it("PGlite 上跑两遍：行数稳定、count 与准入条目一致、runner 记 ok", async () => {
    const { db } = await createTestDb();
    await seedOneRepo(db);

    const handler = makeRankingsRecomputeHandler();
    const logs: string[] = [];
    const ctx = context(db, logs);

    const first = await handler(ctx);
    expect(first.skipped).toBeUndefined();
    expect(first.written).toBeGreaterThan(0);

    const details = first.details as {
      dt: string;
      boards: Array<{ board: string; count: number }>;
    };
    expect(details.dt).toBe(DT);
    expect(details.boards).toHaveLength(6);
    expect(details.boards.find((b) => b.board === "trending_d7")!.count).toBeGreaterThan(0);
    // 空数据不是错误：most_used 没有代理指标，count=0 但任务仍 ok
    expect(details.boards.find((b) => b.board === "most_used")!.count).toBe(0);
    expect(logs.some((line) => line.includes("重算完成"))).toBe(true);

    const expectedRows = details.boards.reduce((sum, b) => sum + b.count, 0);
    expect(await snapshotRows(db)).toBe(expectedRows);

    // 通过 runner 再跑一遍：终态 ok，行数不增长
    const task = taskWithHandler(handler);
    const record = await runTask(
      { db, client: makeClient(), sleep: noSleep, random: () => 0.5 },
      { task },
    );
    expect(record.status).toBe("ok");
    expect(record.written).toBeGreaterThan(0);
    expect(await snapshotRows(db)).toBe(expectedRows);

    // 快照快路径与 live 条数/顺序一致
    const live = computeBoard("trending_d7", await loadBoardData(db, { now: NOW }), {
      now: NOW,
      limit: 20,
    });
    const snapshot = await readBoardSnapshot(db, "trending_d7", { now: NOW, limit: 20 });
    expect(live.items.length).toBeGreaterThan(0);
    expect(snapshot?.source).toBe("snapshot");
    expect(snapshot?.items.map((i) => i.repoId)).toEqual(live.items.map((i) => i.repoId));

    const runRows = await db
      .select()
      .from(collectionRuns)
      .where(eq(collectionRuns.task, "rankings-recompute"));
    expect(runRows).toHaveLength(1);
    expect(runRows[0].status).toBe("ok");
  });

  it("单榜失败→handler 抛错→runner 记 failed 且写 DLQ（保留 payload 供重放）", async () => {
    const { db } = await createTestDb();
    await seedOneRepo(db);

    const outcome: RecomputeOutcome = {
      dt: DT,
      asOf: `${DT}T00:00:00.000Z`,
      boards: [],
      failed: [{ board: "fastest", message: "boom" }],
      written: 0,
      removed: 0,
    };
    const handler = makeRankingsRecomputeHandler(async () => {
      throw new RankingsRecomputeError(outcome);
    });

    await expect(handler(context(db))).rejects.toThrow(/fastest/);

    const record = await runTask(
      { db, client: makeClient(), sleep: noSleep, random: () => 0.5 },
      { task: taskWithHandler(handler) },
    );
    expect(record.status).toBe("failed");
    expect(record.errorKind).toBe("unknown");
    expect(record.errorMessage).toContain("fastest");

    const [dlq] = await db
      .select()
      .from(deadLetters)
      .where(eq(deadLetters.task, "rankings-recompute"));
    expect(dlq).toBeTruthy();
    // 纯计算任务没有 repo，重放所需输入仍完整保留
    expect(dlq.payload).toEqual({ repoFullName: null, options: {} });
  });
});
