import { describe, it, expect } from "vitest";
import { createTestDb, rankingSnapshots, repos } from "@gitatlas/db";
import { sql } from "drizzle-orm";
import { computeBoard, buildBoardRows, loadBoardData, persistBoard, readBoardSnapshot, type BoardRow } from "./ranking-service.js";

const NOW = new Date("2026-12-13T12:00:00.000Z");
const DT = NOW.toISOString().slice(0, 10);
const dayAgo = (days: number) =>
  new Date(NOW.getTime() - days * 86_400_000).toISOString().slice(0, 10);

const row = (overrides: Partial<BoardRow> = {}): BoardRow => ({
  repoId: 1,
  fullName: "acme/alpha",
  description: "demo",
  primaryLanguage: "Python",
  archived: false,
  tier: "A",
  stars: 10_000,
  forks: 1_000,
  openIssues: 50,
  categories: ["agent"],
  runGrade: "A",
  confidence: 0.9,
  healthScore: 85,
  learnScore: 80,
  ageDays: 400,
  starsAt1d: 9_900,
  starsAt7d: 9_500,
  starsAt30d: 8_000,
  commits1d: 12,
  commits7d: 80,
  commits90d: 900,
  prs90d: null,
  issues90d: null,
  releases1d: 0,
  releases7d: 1,
  releases90d: 5,
  releases365d: 14,
  contributors90d: null,
  dependents: null,
  downloads: null,
  references: null,
  series: [{ dt: dayAgo(7), stars: 9_500 }],
  ...overrides,
});

describe("buildBoardRows", () => {
  it("从日快照算 1d/7d/30d 增量与 30 点 series", () => {
    const metrics = Array.from({ length: 40 }, (_, i) => ({
      repoId: 1,
      dt: dayAgo(i),
      stars: 10_000 - i * 10,
      commits: 5,
    }));
    const [built] = buildBoardRows({
      now: NOW,
      repos: [
        {
          id: 1,
          fullName: "acme/alpha",
          description: null,
          primaryLanguage: "Python",
          stars: 10_000,
          forks: 1,
          openIssues: 0,
          archived: false,
          tier: "A",
          categories: [],
          runGrade: null,
          confidence: 0.9,
          healthScore: null,
          learnScore: null,
          githubCreatedAt: new Date("2024-01-01T00:00:00Z"),
        },
      ],
      metrics,
      scores: [],
      releases: [],
    });

    expect(built.starsAt7d).toBe(9_930);
    expect(built.starsAt30d).toBe(9_700);
    expect(built.commits7d).toBe(35);
    expect(built.series).toHaveLength(30);
    expect(built.ageDays).toBeGreaterThan(0);
  });

  it("缺失窗口基线保持 null，不伪造 0", () => {
    const [built] = buildBoardRows({
      now: NOW,
      repos: [
        {
          id: 2,
          fullName: "acme/beta",
          description: null,
          primaryLanguage: null,
          stars: 500,
          forks: 0,
          openIssues: 0,
          archived: false,
          tier: "C",
          categories: [],
          runGrade: null,
          confidence: null,
          healthScore: null,
          learnScore: null,
          githubCreatedAt: null,
        },
      ],
      metrics: [{ repoId: 2, dt: dayAgo(1), stars: 490, commits: 2 }],
      scores: [],
      releases: [],
    });
    expect(built.starsAt7d).toBeNull();
    expect(built.commits1d).toBeNull();
    expect(built.ageDays).toBeNull();
    expect(built.healthScore).toBeNull();
  });
});

describe("榜单准入", () => {
  it("archived 不进榜", () => {
    const res = computeBoard("trending_d7", [
      row({ repoId: 1, archived: true, stars: 900_000 }),
      row({ repoId: 2, fullName: "acme/beta" }),
    ], { now: NOW });
    expect(res.items.map((i) => i.repoId)).toEqual([2]);
  });

  it("new 的 age > 180 排除，age = 180 保留", () => {
    const res = computeBoard("new", [
      row({ repoId: 1, ageDays: 181 }),
      row({ repoId: 2, fullName: "acme/beta", ageDays: 180 }),
      row({ repoId: 3, fullName: "acme/gamma", ageDays: null }),
    ], { now: NOW });
    expect(res.items.map((i) => i.repoId).sort()).toEqual([2]);
  });

  it("fastest star < 500 排除，= 500 保留", () => {
    const res = computeBoard("fastest", [
      row({ repoId: 1, stars: 499, starsAt30d: 400 }),
      row({ repoId: 2, fullName: "acme/beta", stars: 500, starsAt30d: 400 }),
    ], { now: NOW });
    expect(res.items.map((i) => i.repoId)).toEqual([2]);
  });

  it("C < 0.4 不进主榜，C 缺失也不可排名", () => {
    const trending = computeBoard("trending_d7", [
      row({ repoId: 1, confidence: 0.39 }),
      row({ repoId: 2, fullName: "acme/beta", confidence: 0.4 }),
      row({ repoId: 3, fullName: "acme/gamma", confidence: null }),
    ], { now: NOW });
    expect(trending.items.map((i) => i.repoId).sort()).toEqual([2]);

    const fastest = computeBoard("fastest", [
      row({ repoId: 1, stars: 10_000, confidence: 0.49 }),
      row({ repoId: 2, fullName: "acme/beta", stars: 10_000, confidence: 0.5 }),
    ], { now: NOW });
    expect(fastest.items.map((i) => i.repoId)).toEqual([2]);
  });

  it("lang / category 过滤", () => {
    const rows = [
      row({ repoId: 1, primaryLanguage: "Python", categories: ["agent"] }),
      row({ repoId: 2, fullName: "acme/beta", primaryLanguage: "Rust", categories: ["agent"] }),
      row({ repoId: 3, fullName: "acme/gamma", primaryLanguage: "Python", categories: ["infra"] }),
    ];
    expect(computeBoard("trending_d7", rows, { now: NOW, lang: "python" }).items.map((i) => i.repoId).sort()).toEqual([1, 3]);
    expect(computeBoard("trending_d7", rows, { now: NOW, category: "agent" }).items.map((i) => i.repoId).sort()).toEqual([1, 2]);
    expect(computeBoard("trending_d7", rows, { now: NOW, minConfidence: 0.95 }).items).toEqual([]);
  });
});

describe("评分与 why 同源", () => {
  it("fastest 用 30 日收缩增长：低基数不因裸增长率高而霸榜", () => {
    const res = computeBoard("fastest", [
      // 600 → 800：裸增长 33%，但收缩后 200/1100^0.6 ≈ 2.67
      row({ repoId: 1, stars: 800, starsAt30d: 600, confidence: 1 }),
      // 91,800 → 98,700：裸增长 7.5%，收缩后 ≈ 7.24
      row({ repoId: 2, fullName: "acme/big", stars: 98_700, starsAt30d: 91_800, confidence: 1 }),
    ], { now: NOW });
    expect(res.items[0].repoId).toBe(2);
    expect(res.items[0].shrunk7d).not.toBeNull();
    expect(res.scoring).toMatchObject({ version: "rank/v1", k: 500, alpha: 0.6 });
  });

  it("items 按 rankScore 降序，series ≤ 30，why ≤ 2 且百分位合法", () => {
    const res = computeBoard("trending_d7", [
      row({ repoId: 1 }),
      row({ repoId: 2, fullName: "acme/beta", starsAt7d: 8_000 }),
      row({ repoId: 3, fullName: "acme/gamma", starsAt7d: 9_900 }),
    ], { now: NOW, limit: 20 });
    for (let i = 1; i < res.items.length; i += 1) {
      expect(res.items[i - 1].rankScore!).toBeGreaterThanOrEqual(res.items[i].rankScore!);
    }
    for (const item of res.items) {
      expect(item.series.length).toBeLessThanOrEqual(30);
      expect(item.why.length).toBeLessThanOrEqual(2);
      for (const factor of item.why) {
        expect(factor.percentile).toBeGreaterThanOrEqual(0);
        expect(factor.percentile).toBeLessThanOrEqual(100);
        expect(factor.value.length).toBeGreaterThan(0);
      }
    }
  });

  it("提高增长输入：分数上升，why 主因子仍是增长", () => {
    const rows = [
      row({ repoId: 1, starsAt7d: 9_900 }),
      row({ repoId: 2, fullName: "acme/beta", starsAt7d: 9_000 }),
    ];
    const before = computeBoard("trending_d7", rows, { now: NOW });
    const changed = computeBoard(
      "trending_d7",
      rows.map((r) => (r.repoId === 1 ? { ...r, starsAt7d: 6_000 } : r)),
      { now: NOW },
    );
    const beforeA = before.items.find((i) => i.repoId === 1)!;
    const afterA = changed.items.find((i) => i.repoId === 1)!;
    expect(afterA.rankScore!).toBeGreaterThan(beforeA.rankScore!);
    expect(afterA.why[0].key).toBe("growth");
  });

  it("most_used：少于 2 个代理指标时整榜为空，≥2 才上榜", () => {
    const empty = computeBoard("most_used", [row()], { now: NOW });
    expect(empty.items).toEqual([]);

    const res = computeBoard("most_used", [
      row({ repoId: 1, dependents: 1_000, downloads: 200_000 }),
      row({ repoId: 2, fullName: "acme/beta", dependents: 10 }),
    ], { now: NOW });
    expect(res.items.map((i) => i.repoId)).toEqual([1]);
    expect(res.items[0].why.length).toBeGreaterThan(0);
  });

  it("active 按 90 天活跃度排序", () => {
    const res = computeBoard("active", [
      row({ repoId: 1, commits90d: 20, releases90d: 1 }),
      row({ repoId: 2, fullName: "acme/beta", commits90d: 500, releases90d: 12 }),
    ], { now: NOW });
    expect(res.items[0].repoId).toBe(2);
    expect(res.items[0].why[0].key).toBe("commits");
  });

  it("new 缺 learn/health 时按剩余权重归一而不是归零", () => {
    const res = computeBoard("new", [
      row({ repoId: 1, ageDays: 30, learnScore: null, healthScore: null }),
      row({ repoId: 2, fullName: "acme/beta", ageDays: 60, learnScore: 80, healthScore: 80 }),
    ], { now: NOW });
    expect(res.items).toHaveLength(2);
    const noScore = res.items.find((i) => i.repoId === 1)!;
    expect(noScore.rankScore).not.toBeNull();
  });
});

describe("快照快路径", () => {
  it("persistBoard 幂等 upsert，淘汰行被删除；readBoardSnapshot 命中快照", async () => {
    const { db } = await createTestDb();
    const inserted = await db
      .insert(repos)
      .values([
        { githubId: 1001, fullName: "acme/alpha", stars: 10_000, confidence: 0.9, githubCreatedAt: new Date("2024-01-01T00:00:00Z") },
        { githubId: 1002, fullName: "acme/beta", stars: 20_000, confidence: 0.9, githubCreatedAt: new Date("2024-01-01T00:00:00Z") },
      ])
      .returning({ id: repos.id, fullName: repos.fullName });
    const idOf = (name: string) => inserted.find((r) => r.fullName === name)!.id;

    const computed = computeBoard("trending_d7", [
      row({ repoId: idOf("acme/alpha") }),
      row({ repoId: idOf("acme/beta"), fullName: "acme/beta", stars: 20_000, starsAt7d: 15_000 }),
    ], { now: NOW });
    expect(computed.items).toHaveLength(2);

    await persistBoard(db, "trending_d7", computed.items, DT);
    const count = async () => {
      const [r] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(rankingSnapshots)
        .where(sql`${rankingSnapshots.board} = 'trending_d7' and ${rankingSnapshots.dt} = ${DT}`);
      return r.n;
    };
    expect(await count()).toBe(2);

    // 重放同一份结果：不产生重复行
    await persistBoard(db, "trending_d7", computed.items, DT);
    expect(await count()).toBe(2);

    const snapshot = await readBoardSnapshot(db, "trending_d7", { now: NOW });
    expect(snapshot?.source).toBe("snapshot");
    expect(snapshot?.items).toHaveLength(2);
    expect(snapshot?.items[0].rankScore).toBeCloseTo(computed.items[0].rankScore!, 5);
    expect(snapshot?.items[0].why.length).toBe(computed.items[0].why.length);

    // 本轮淘汰的 repo 应从当日快照删除
    await persistBoard(db, "trending_d7", [computed.items[0]], DT);
    expect(await count()).toBe(1);
    expect((await readBoardSnapshot(db, "trending_d7", { now: NOW }))?.items).toHaveLength(1);

    // 未命中快照 → null，由调用方回退 live
    expect(await readBoardSnapshot(db, "fastest", { now: NOW })).toBeNull();
  });

  it("空榜单重算会清空当日快照", async () => {
    const { db } = await createTestDb();
    const [repo] = await db
      .insert(repos)
      .values({ githubId: 2001, fullName: "acme/alpha", stars: 10_000, confidence: 0.9 })
      .returning({ id: repos.id });
    const computed = computeBoard("trending_d7", [row({ repoId: repo.id })], { now: NOW });
    await persistBoard(db, "trending_d7", computed.items, DT);
    await persistBoard(db, "trending_d7", [], DT);
    expect(await readBoardSnapshot(db, "trending_d7", { now: NOW })).toBeNull();
  });
});

describe("loadBoardData", () => {
  it("空库返回空数组（API 空库即 200 + 空 items）", async () => {
    const { db } = await createTestDb();
    expect(await loadBoardData(db, { now: NOW })).toEqual([]);
  });
});
