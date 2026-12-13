import { describe, expect, it } from "vitest";
import {
  createTestDb,
  dependentsCount,
  metricsDaily,
  packageMetrics,
  rankingSnapshots,
  releases,
  repos,
} from "@gitatlas/db";
import { sql } from "drizzle-orm";
import {
  RankingsRecomputeError,
  SNAPSHOT_BOARD_LIMIT,
  computeBoard,
  loadBoardData,
  persistBoard,
  readBoardSnapshot,
  recomputeAllBoards,
} from "./index.js";
import { RANKING_BOARDS, type RankingBoard } from "@gitatlas/shared";

type TestDb = Awaited<ReturnType<typeof createTestDb>>["db"];

const NOW = new Date("2026-12-13T12:00:00.000Z");
const DT = NOW.toISOString().slice(0, 10);
const day = (daysAgo: number) =>
  new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);

/** 两个仓库 × 40 天指标：足以让 trend/fastest/new/active 出榜；most_used 保持空。 */
async function seedFacts(db: TestDb) {
  const inserted = await db
    .insert(repos)
    .values([
      {
        githubId: 9001,
        fullName: "acme/alpha",
        description: "demo alpha",
        primaryLanguage: "Python",
        stars: 10_000,
        forks: 1_000,
        openIssues: 10,
        confidence: 0.9,
        healthScore: 85,
        learnScore: 80,
        categories: ["agent"],
        tier: "A" as const,
        githubCreatedAt: new Date("2026-09-01T00:00:00.000Z"),
      },
      {
        githubId: 9002,
        fullName: "acme/beta",
        description: "demo beta",
        primaryLanguage: "Rust",
        stars: 20_000,
        forks: 2_000,
        openIssues: 20,
        confidence: 0.85,
        healthScore: 75,
        learnScore: 70,
        categories: ["infra"],
        tier: "B" as const,
        githubCreatedAt: new Date("2024-01-01T00:00:00.000Z"),
      },
    ])
    .returning({ id: repos.id, fullName: repos.fullName });

  const metricRows = [];
  for (const repo of inserted) {
    const base = repo.fullName === "acme/alpha" ? 10_000 : 20_000;
    for (let i = 0; i <= 40; i += 1) {
      metricRows.push({
        repoId: repo.id,
        dt: day(i),
        stars: base - i * 20,
        commits: 5,
      });
    }
  }
  await db.insert(metricsDaily).values(metricRows);
  await db.insert(releases).values(
    inserted.map((repo) => ({
      repoId: repo.id,
      tag: "v1.0.0",
      publishedAt: new Date(NOW.getTime() - 2 * 86_400_000),
    })),
  );
  return inserted;
}

async function snapshotCount(db: TestDb, board: RankingBoard) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(rankingSnapshots)
    .where(
      sql`${rankingSnapshots.board} = ${board} and ${rankingSnapshots.dt} = ${DT}`,
    );
  return row.n;
}

describe("persistBoard 幂等与淘汰", () => {
  it("同一天重复写不重复行；条目减少时删除当日淘汰行", async () => {
    const { db } = await createTestDb();
    const [alpha] = await seedFacts(db);
    const rows = await loadBoardData(db, { now: NOW });
    const computed = computeBoard("trending_d7", rows, { now: NOW, limit: 20 });
    expect(computed.items).toHaveLength(2);

    await persistBoard(db, "trending_d7", computed.items, DT);
    expect(await snapshotCount(db, "trending_d7")).toBe(2);

    await persistBoard(db, "trending_d7", computed.items, DT);
    expect(await snapshotCount(db, "trending_d7")).toBe(2);

    // 只剩 alpha：beta 的当日快照行必须被删掉，而不是留着变成幽灵条目
    const onlyAlpha = computed.items.filter((item) => item.repoId === alpha.id);
    expect(onlyAlpha).toHaveLength(1);
    const kept = await persistBoard(db, "trending_d7", onlyAlpha, DT);
    expect(kept).toMatchObject({ written: 1, removed: 1 });
    expect(await snapshotCount(db, "trending_d7")).toBe(1);

    const snapshot = await readBoardSnapshot(db, "trending_d7", { now: NOW });
    expect(snapshot?.source).toBe("snapshot");
    expect(snapshot?.items.map((item) => item.repoId)).toEqual([alpha.id]);
  });
});

describe("recomputeAllBoards", () => {
  it("6 个榜逐榜落盘；空榜写空；重复跑行数稳定；快照与 live 一致", async () => {
    const { db } = await createTestDb();
    await seedFacts(db);

    const first = await recomputeAllBoards(db, { now: NOW });
    expect(first.failed).toEqual([]);
    expect(first.boards.map((b) => b.board)).toEqual([...RANKING_BOARDS]);
    expect(first.dt).toBe(DT);
    expect(first.written).toBeGreaterThan(0);

    // most_used 没有代理指标：正确行为是写空，而不是报错或塞假数据
    const mostUsed = first.boards.find((b) => b.board === "most_used")!;
    expect(mostUsed.count).toBe(0);
    expect(await snapshotCount(db, "most_used")).toBe(0);

    // 每个榜的落盘行数 = 本轮准入条目数
    for (const board of first.boards) {
      expect(await snapshotCount(db, board.board)).toBe(board.count);
    }

    const countsAfterFirst = await Promise.all(
      RANKING_BOARDS.map((board) => snapshotCount(db, board)),
    );
    const second = await recomputeAllBoards(db, { now: NOW });
    const countsAfterSecond = await Promise.all(
      RANKING_BOARDS.map((board) => snapshotCount(db, board)),
    );
    expect(countsAfterSecond).toEqual(countsAfterFirst);
    expect(second.boards.map((b) => b.count)).toEqual(first.boards.map((b) => b.count));

    // 快照快路径与 live 的条目/分数一致（limit 20 < 写入额度 100）
    const rows = await loadBoardData(db, { now: NOW });
    const live = computeBoard("trending_d7", rows, { now: NOW, limit: 20 });
    const snapshot = await readBoardSnapshot(db, "trending_d7", { now: NOW, limit: 20 });
    expect(live.items.length).toBeGreaterThan(0);
    expect(snapshot?.source).toBe("snapshot");
    expect(snapshot?.items.map((i) => i.repoId)).toEqual(live.items.map((i) => i.repoId));
    expect(snapshot?.items[0].rankScore).toBeCloseTo(live.items[0].rankScore!, 5);

    // 写入额度覆盖 API limit 上限
    expect(first.boards.every((b) => b.count <= SNAPSHOT_BOARD_LIMIT)).toBe(true);
  });

  it("全空库：6 个榜都写空且不报错（与失败明确区分）", async () => {
    const { db } = await createTestDb();
    const outcome = await recomputeAllBoards(db, { now: NOW });
    expect(outcome.failed).toEqual([]);
    expect(outcome.boards).toHaveLength(6);
    expect(outcome.boards.every((b) => b.count === 0 && b.written === 0)).toBe(true);
    expect(await readBoardSnapshot(db, "trending_d7", { now: NOW })).toBeNull();
  });

  it("单榜失败不中断其它榜，最后抛 RankingsRecomputeError 并保留 partial outcome", async () => {
    const { db } = await createTestDb();
    await seedFacts(db);
    let calls = 0;

    const error = await recomputeAllBoards(
      db,
      { now: NOW },
      {
        // RANKING_BOARDS 的第 3 个是 fastest：模拟它 load 失败
        load: async (innerDb, opts) => {
          calls += 1;
          if (calls === 3) throw new Error("fastest load boom");
          return loadBoardData(innerDb, opts);
        },
      },
    ).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(RankingsRecomputeError);
    const failed = error as RankingsRecomputeError;
    expect(failed.outcome.failed).toEqual([
      { board: "fastest", message: "fastest load boom" },
    ]);
    expect(failed.outcome.boards.map((b) => b.board)).toEqual([
      "trending_d1",
      "trending_d7",
      "most_used",
      "new",
      "active",
    ]);
    expect(failed.outcome.written).toBeGreaterThan(0);
    expect(failed.message).toContain("fastest");
    // 失败的那个榜没有留下半截快照；其它榜正常落盘
    expect(await snapshotCount(db, "fastest")).toBe(0);
    expect(await snapshotCount(db, "trending_d7")).toBeGreaterThan(0);
  });
});

/**
 * most_used 的两个新代理指标：dependents_count（ecosyste.ms）与 package_metrics
 * （npm / pypistats 下载量）。admission 规则不变：至少 2 个指标可用。
 */
describe("most_used 代理指标接入", () => {
  async function seedUsageRepos(db: TestDb) {
    return db
      .insert(repos)
      .values([
        {
          githubId: 9201,
          fullName: "acme/used-both",
          description: "两个指标",
          primaryLanguage: "Python",
          stars: 5_000,
          confidence: 0.9,
          tier: "A" as const,
          githubCreatedAt: new Date("2024-01-01T00:00:00.000Z"),
        },
        {
          githubId: 9202,
          fullName: "acme/only-downloads",
          description: "只有下载量",
          primaryLanguage: "TypeScript",
          stars: 4_000,
          confidence: 0.9,
          tier: "B" as const,
          githubCreatedAt: new Date("2024-01-01T00:00:00.000Z"),
        },
        {
          githubId: 9203,
          fullName: "acme/only-dependents",
          description: "只有被依赖数",
          primaryLanguage: "Rust",
          stars: 3_000,
          confidence: 0.9,
          tier: "B" as const,
          githubCreatedAt: new Date("2024-01-01T00:00:00.000Z"),
        },
      ])
      .returning({ id: repos.id, fullName: repos.fullName });
  }

  it("loadBoardData：被依赖数取最新 fetchedAt，下载量取同仓最大值，缺数据保持 null", async () => {
    const { db } = await createTestDb();
    const [both, onlyDownloads] = await seedUsageRepos(db);

    await db.insert(dependentsCount).values([
      // 旧快照：不得覆盖新值
      {
        repoId: both.id,
        source: "ecosyste.ms",
        count: 100,
        fetchedAt: new Date("2026-12-01T00:00:00.000Z"),
      },
      {
        repoId: both.id,
        source: "mirror",
        count: 200,
        fetchedAt: new Date("2026-12-10T00:00:00.000Z"),
      },
    ]);
    await db.insert(packageMetrics).values([
      {
        repoId: both.id,
        ecosystem: "pypi",
        packageName: "used-both",
        downloads30d: 5_000,
        source: "pypistats",
      },
      {
        repoId: both.id,
        ecosystem: "npm",
        packageName: "used-both",
        downloads30d: 1_000_000,
        source: "npm",
      },
      // 同一仓库多包：取 downloads30d 最大的一条
      {
        repoId: onlyDownloads.id,
        ecosystem: "npm",
        packageName: "only-downloads",
        downloads30d: 50_000,
        source: "npm",
      },
    ]);

    const rows = await loadBoardData(db, { now: NOW });
    const byName = new Map(rows.map((row) => [row.fullName, row]));

    expect(byName.get("acme/used-both")?.dependents).toBe(200);
    expect(byName.get("acme/used-both")?.downloads).toBe(1_000_000);
    expect(byName.get("acme/used-both")?.references).toBeNull();

    expect(byName.get("acme/only-downloads")?.dependents).toBeNull();
    expect(byName.get("acme/only-downloads")?.downloads).toBe(50_000);

    expect(byName.get("acme/only-dependents")?.dependents).toBeNull();
    expect(byName.get("acme/only-dependents")?.downloads).toBeNull();
  });

  it("准入不放松：只有 1 个代理指标的仓库不进 most_used，2 个才进", async () => {
    const { db } = await createTestDb();
    const [both] = await seedUsageRepos(db);
    await db.insert(dependentsCount).values([
      { repoId: both.id, source: "ecosyste.ms", count: 1_200 },
    ]);
    await db.insert(packageMetrics).values([
      {
        repoId: both.id,
        ecosystem: "pypi",
        packageName: "used-both",
        downloads30d: 750_000,
        source: "pypistats",
      },
    ]);

    const rows = await loadBoardData(db, { now: NOW });
    const board = computeBoard("most_used", rows, { now: NOW, limit: 20 });

    expect(board.items).toHaveLength(1);
    expect(board.items[0].repoId).toBe(both.id);
    expect(board.items[0].rankScore).not.toBeNull();
    // 缺失的 references 维度按剩余权重归一，不补 0
    expect(board.items[0].why.map((f) => f.key)).toEqual(["dependents", "downloads"]);
  });

  it("三张源表全空：most_used 是空榜，不报错也不塞 0", async () => {
    const { db } = await createTestDb();
    await seedUsageRepos(db);

    const rows = await loadBoardData(db, { now: NOW });
    expect(rows.every((row) => row.dependents === null && row.downloads === null)).toBe(true);
    const board = computeBoard("most_used", rows, { now: NOW, limit: 20 });
    expect(board.items).toEqual([]);
  });

  it("recomputeAllBoards 把 two-metric 仓库写进 most_used 快照", async () => {
    const { db } = await createTestDb();
    const [both] = await seedUsageRepos(db);
    await db.insert(dependentsCount).values([
      { repoId: both.id, source: "ecosyste.ms", count: 1_200 },
    ]);
    await db.insert(packageMetrics).values([
      {
        repoId: both.id,
        ecosystem: "npm",
        packageName: "used-both",
        downloads30d: 750_000,
        source: "npm",
      },
    ]);

    const outcome = await recomputeAllBoards(db, { now: NOW });
    const mostUsed = outcome.boards.find((b) => b.board === "most_used")!;
    expect(mostUsed.count).toBe(1);
    expect(await snapshotCount(db, "most_used")).toBe(1);

    const snapshot = await readBoardSnapshot(db, "most_used", { now: NOW });
    expect(snapshot?.items[0].repoId).toBe(both.id);
    expect(snapshot?.items[0].why.map((f) => f.key)).toEqual(["dependents", "downloads"]);
  });
});
