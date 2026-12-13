import { describe, it, expect } from "vitest";
import {
  growthRatio,
  shrunkGrowth,
  rankScore,
  weightedScore,
  boardAccepts,
  SCORING_META,
} from "./ranking.js";

/** 原型 data-repos.js 的 8 条 7 日榜数据，用于锁定口径 */
const ROWS = [
  { slug: "openclaw", delta: 11200, base: 57700, confidence: 0.78 },
  { slug: "harness", delta: 9400, base: 19200, confidence: 0.82 },
  { slug: "codex", delta: 8600, base: 129800, confidence: 0.9 },
  { slug: "vllm", delta: 6900, base: 91800, confidence: 0.93 },
  { slug: "browser-use", delta: 5300, base: 67100, confidence: 0.88 },
  { slug: "firecrawl", delta: 4400, base: 47700, confidence: 0.86 },
  { slug: "sglang", delta: 3100, base: 36600, confidence: 0.9 },
  { slug: "langgraph", delta: 3100, base: 43100, confidence: 0.91 },
];

describe("ranking: 增长口径", () => {
  it("裸增长率与页面展示一致", () => {
    expect(growthRatio(6900, 91800)!).toBeCloseTo(0.0752, 4);
    expect(growthRatio(9400, 19200)!).toBeCloseTo(0.4896, 4);
  });

  it("收缩增长率对低基数降权", () => {
    expect(shrunkGrowth(6900, 92300)!).toBeCloseTo(7.22, 1);
    expect(shrunkGrowth(9400, 19200)!).toBeCloseTo(24.89, 1);
  });

  it("排序分 = shrunk × C，且 harness 必须排在 openclaw 之前", () => {
    const scored = ROWS.map((r) => ({ slug: r.slug, score: rankScore(r)! })).sort(
      (a, b) => b.score - a.score,
    );
    expect(scored.map((s) => s.slug)).toEqual([
      "harness",
      "openclaw",
      "vllm",
      "codex",
      "browser-use",
      "firecrawl",
      "sglang",
      "langgraph",
    ]);
  });

  it("绝对增量排序与评分排序不同（证明旧实现按增量排序是错的）", () => {
    const byDelta = [...ROWS].sort((a, b) => b.delta - a.delta).map((r) => r.slug);
    const byScore = [...ROWS].sort((a, b) => rankScore(b)! - rankScore(a)!).map((r) => r.slug);
    expect(byDelta[0]).toBe("openclaw");
    expect(byScore[0]).toBe("harness");
  });

  it("C 缺失时不可排名", () => {
    expect(rankScore({ delta: 100, base: 1000, confidence: null })).toBeNull();
  });
});

describe("ranking: 维度评分", () => {
  const HEALTH = {
    活跃度: 20,
    维护响应: 15,
    合并效率: 15,
    发布节奏: 10,
    贡献者健康: 15,
    积压: 10,
    安全: 10,
    社区: 5,
  };

  it("全维度存在时等于加权和", () => {
    const dims = { 活跃度: 96, 维护响应: 92, 合并效率: 88, 发布节奏: 96, 贡献者健康: 90, 积压: 86, 安全: 97, 社区: 88 };
    expect(weightedScore(dims, HEALTH).overall!).toBeCloseTo(92.0, 5);
  });

  it("缺失维度按剩余权重归一，绝不回退成 0", () => {
    const dims = { 活跃度: 80, 维护响应: null, 合并效率: null, 发布节奏: null, 贡献者健康: null, 积压: null, 安全: null, 社区: null };
    const r = weightedScore(dims, HEALTH);
    expect(r.overall).toBe(80);
    expect(r.coveredWeight).toBe(20);
    expect(r.missing).toHaveLength(7);
  });

  it("全缺失时为 null（不是 0）", () => {
    const r = weightedScore({ 活跃度: null }, HEALTH);
    expect(r.overall).toBeNull();
    expect(r.missing).toHaveLength(8);
  });
});

describe("ranking: 榜单准入", () => {
  it("trending_d7 硬门是 0.4，不是 0.8", () => {
    expect(boardAccepts("trending_d7", { confidence: 0.78, stars: 68900, archived: false })).toBe(true);
    expect(boardAccepts("trending_d7", { confidence: 0.39, stars: 68900, archived: false })).toBe(false);
  });

  it("fastest 要求 star ≥ 500 且 C ≥ 0.5", () => {
    expect(boardAccepts("fastest", { confidence: 0.5, stars: 499, archived: false })).toBe(false);
    expect(boardAccepts("fastest", { confidence: 0.5, stars: 500, archived: false })).toBe(true);
  });

  it("new 要求 ≤180 天且 star ≥ 100", () => {
    expect(boardAccepts("new", { confidence: 0.8, stars: 100, archived: false, ageDays: 180 })).toBe(true);
    expect(boardAccepts("new", { confidence: 0.8, stars: 100, archived: false, ageDays: 181 })).toBe(false);
    expect(boardAccepts("new", { confidence: 0.8, stars: 100, archived: false, ageDays: null })).toBe(false);
  });

  it("归档仓库不进任何榜", () => {
    expect(boardAccepts("trending_d7", { confidence: 0.99, stars: 1e6, archived: true })).toBe(false);
  });

  it("评分元信息是唯一出处", () => {
    expect(SCORING_META.formula).toContain("500");
    expect(SCORING_META.k).toBe(500);
  });
});
