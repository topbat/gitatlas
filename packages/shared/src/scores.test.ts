import { describe, it, expect } from "vitest";
import {
  activeBreakdown,
  activeScore,
  compositeBreakdown,
  compositeScore,
  formatCount,
  formatPercent,
  formatStarsDelta,
  makePercentileRanker,
  newBreakdown,
  newScore,
  percentileRank,
  pickWhyFactors,
  scoreFactors,
  shrinkC,
  usageBreakdown,
  usageScore,
  type FactorInput,
} from "./scores.js";

describe("percentileRank", () => {
  it("并列取平均秩", () => {
    const values = [10, 20, 20, 30];
    expect(percentileRank(values, 10)).toBeCloseTo(12.5, 6);
    expect(percentileRank(values, 20)).toBeCloseTo(50, 6);
    expect(percentileRank(values, 30)).toBeCloseTo(87.5, 6);
  });

  it("非有限数 / 空样本返回 null", () => {
    expect(percentileRank([], 1)).toBeNull();
    expect(percentileRank([1, 2], Number.NaN)).toBeNull();
    expect(percentileRank([1, 2], Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("预排序 ranker 与单次计算一致", () => {
    const ranker = makePercentileRanker([5, 1, 3, 3, 9]);
    expect(ranker(3)).toBeCloseTo(percentileRank([5, 1, 3, 3, 9], 3)!, 6);
    expect(ranker(null)).toBeNull();
  });
});

describe("scoreFactors / compositeScore", () => {
  it("全维度存在时等于加权和", () => {
    const r = compositeBreakdown({ growthPct: 80, commitPct: 80, releasePct: 80, communityPct: 80 });
    expect(r.score).toBeCloseTo(80, 6);
    expect(compositeScore({ growthPct: 80, commitPct: 80, releasePct: 80, communityPct: 80 })).toBeCloseTo(80, 6);
    expect(r.coveredWeight).toBeCloseTo(1, 6);
    expect(r.missing).toEqual([]);
  });

  it("缺失维度按剩余权重归一，绝不回退 0", () => {
    const input = { growthPct: null, commitPct: 100, releasePct: 50, communityPct: null };
    const r = compositeBreakdown(input);
    // (100×0.2 + 50×0.15) / 0.35 = 78.571
    expect(r.score).toBeCloseTo(78.5714, 3);
    expect(compositeScore(input)).toBeCloseTo(78.5714, 3);
    expect(r.coveredWeight).toBeCloseTo(0.35, 6);
    expect(r.missing.sort()).toEqual(["community", "growth"]);
  });

  it("全缺失时 score 为 null", () => {
    const r = compositeBreakdown({ growthPct: null, commitPct: null, releasePct: null, communityPct: null });
    expect(r.score).toBeNull();
    expect(compositeScore({ growthPct: null, commitPct: null, releasePct: null, communityPct: null })).toBeNull();
    expect(r.factors).toHaveLength(0);
  });

  it("因子贡献点数之和等于最终分数", () => {
    const r = scoreFactors([
      { key: "a", label: "A", value: 90, display: "90", weight: 0.5 },
      { key: "b", label: "B", value: 40, display: "40", weight: 0.3 },
      { key: "c", label: "C", value: null, display: "—", weight: 0.2 },
    ]);
    const sum = r.factors.reduce((acc, f) => acc + f.points, 0);
    expect(sum).toBeCloseTo(r.score!, 6);
  });
});

describe("activeScore", () => {
  it("90 天计数做对数饱和并按 0.4/0.3/0.15/0.15 加权", () => {
    const full = activeBreakdown({ commits90d: 500, prs90d: 120, issues90d: 120, releases90d: 12 });
    expect(full.score).toBeCloseTo(100, 6);
    expect(activeScore({ commits90d: 500, prs90d: 120, issues90d: 120, releases90d: 12 })).toBeCloseTo(100, 6);
    expect(full.factors.map((f) => f.key)).toEqual(["commits", "prs", "issues", "releases"]);
  });

  it("缺失维度按剩余权重归一", () => {
    const input = { commits90d: 500, prs90d: null, issues90d: null, releases90d: null };
    const onlyCommits = activeBreakdown(input);
    expect(onlyCommits.score).toBeCloseTo(100, 6);
    expect(activeScore(input)).toBeCloseTo(100, 6);
    expect(onlyCommits.coveredWeight).toBeCloseTo(0.4, 6);
    expect(onlyCommits.missing).toEqual(["prs", "issues", "releases"]);
  });

  it("全缺失返回 null，零值是合法观测", () => {
    expect(activeScore({ commits90d: null, prs90d: null, issues90d: null, releases90d: null })).toBeNull();
    expect(activeScore({ commits90d: 0, prs90d: 0, issues90d: 0, releases90d: 0 })).toBe(0);
  });
});

describe("usageScore", () => {
  it("少于 2 个代理指标时返回 null", () => {
    expect(usageScore({ dependents: 100, downloads: null, references: null })).toBeNull();
    expect(usageScore({ dependents: null, downloads: null, references: null })).toBeNull();
    expect(usageBreakdown({ dependents: 100, downloads: null, references: null })).toBeNull();
  });

  it("≥2 个代理指标才计算，缺失项按剩余权重归一", () => {
    const input = { dependents: 5_000, downloads: 2_000_000, references: null };
    const r = usageBreakdown(input)!;
    expect(r.score).toBeCloseTo(100, 6);
    expect(usageScore(input)).toBeCloseTo(100, 6);
    expect(r.coveredWeight).toBeCloseTo(0.75, 6);
    expect(r.missing).toEqual(["references"]);
  });

  it("零被依赖也是有效观测", () => {
    expect(usageScore({ dependents: 0, downloads: 0, references: null })).toBe(0);
  });
});

describe("newScore", () => {
  it("0.4/0.3/0.3 加权", () => {
    const r = newBreakdown({ growth: 80, learn: 60, health: 40 });
    expect(r.score).toBeCloseTo(62, 6);
    expect(newScore({ growth: 80, learn: 60, health: 40 })).toBeCloseTo(62, 6);
  });

  it("learn/health 缺失时只用增长并按剩余权重归一", () => {
    expect(newScore({ growth: 80, learn: null, health: null })).toBe(80);
  });

  it("全缺失返回 null", () => {
    expect(newScore({ growth: null, learn: null, health: null })).toBeNull();
  });
});

describe("shrinkC", () => {
  it("1 − Σpenalty 并 clamp 到 [0.2, 1]", () => {
    expect(shrinkC([0.05])).toBeCloseTo(0.95, 6);
    expect(shrinkC([0.05, 0.03])).toBeCloseTo(0.92, 6);
    expect(shrinkC([0.9])).toBe(0.2);
    expect(shrinkC([-0.2])).toBe(1);
  });

  it("C 缺失返回 null，不默认 0.5", () => {
    expect(shrinkC(null)).toBeNull();
    expect(shrinkC(undefined)).toBeNull();
    expect(shrinkC([])).toBeNull();
    expect(shrinkC([0.1, null])).toBeNull();
  });
});

describe("pickWhyFactors", () => {
  const factors: FactorInput[] = [
    { key: "growth", label: "7 日增长", value: 90, display: "+6.9k（+7.5%）", percentile: 92, weight: 0.5 },
    { key: "commits", label: "commit 活跃", value: 50, display: "410 次/7 天", percentile: 88, weight: 0.2 },
    { key: "releases", label: "发布节奏", value: 80, display: "14 个/年", percentile: 96, weight: 0.15 },
    { key: "community", label: "社区活跃", value: 40, display: "1,890 人", percentile: 90, weight: 0.15 },
  ];

  it("按贡献点数取前 2，返回可读值与百分位", () => {
    const breakdown = scoreFactors(factors);
    const why = pickWhyFactors(breakdown);
    expect(why.map((f) => f.key)).toEqual(["growth", "releases"]);
    expect(why[0]).toEqual({
      key: "growth",
      label: "7 日增长",
      value: "+6.9k（+7.5%）",
      percentile: 92,
    });
    expect(why).toHaveLength(2);
  });

  it("主因子与分数同源：提高增长输入，分数与主因子方向一致", () => {
    const before = scoreFactors(factors);
    const after = scoreFactors(
      factors.map((f) => (f.key === "growth" ? { ...f, value: 100, percentile: 99 } : f)),
    );
    expect(after.score!).toBeGreaterThan(before.score!);
    expect(pickWhyFactors(after)[0].key).toBe("growth");
  });

  it("没有正贡献时返回空数组", () => {
    expect(pickWhyFactors(scoreFactors([]), 2)).toEqual([]);
  });
});

describe("可读格式", () => {
  it("stars 增量同时给绝对值与裸增长率", () => {
    expect(formatStarsDelta(6900, 0.0752)).toBe("+6.9k（+7.5%）");
    expect(formatStarsDelta(-200, -0.011)).toBe("-200（-1.1%）");
    expect(formatStarsDelta(null, 0.1)).toBe("—");
    expect(formatStarsDelta(950, null)).toBe("+950");
  });

  it("count / percent", () => {
    expect(formatCount(1_000)).toBe("1k");
    expect(formatCount(1_250_000)).toBe("1.3M");
    expect(formatPercent(0.0752)).toBe("+7.5%");
  });
});
