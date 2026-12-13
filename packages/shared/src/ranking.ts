import { z } from "zod";

/**
 * 榜单与评分的唯一契约（docs/METRICS.md §3.2 / §3.4 / §7）。
 *
 * 三条硬规则，全部由本文件的纯函数保证，服务端与前端共用同一实现：
 * 1. 排序只用 rank_score = shrunk_growth × C，绝不按绝对增量排序；
 * 2. 展示的百分比用 growth_ratio（裸相对增长率），并显式区分于排序分；
 * 3. 维度分缺失时按剩余权重归一，不得用「总分 ± 常数」合成。
 */

export const RANKING_BOARDS = [
  "trending_d1",
  "trending_d7",
  "fastest",
  "most_used",
  "new",
  "active",
] as const;
export type RankingBoard = (typeof RANKING_BOARDS)[number];

/** METRICS §3.2 的默认参数：k=500 抑制小基数，α=0.6 做次线性收缩 */
export const SHRINK_K = 500;
export const SHRINK_ALPHA = 0.6;
/** METRICS §2.1：增长率分母下限，避免新仓库除零 */
export const STARS_FLOOR = 100;

export function growthRatio(delta: number, base: number): number | null {
  const denom = Math.max(base, STARS_FLOOR);
  if (!Number.isFinite(delta) || denom <= 0) return null;
  return delta / denom;
}

export function shrunkGrowth(
  delta: number,
  base: number,
  k: number = SHRINK_K,
  alpha: number = SHRINK_ALPHA,
): number | null {
  const denom = Math.pow(Math.max(base, 0) + k, alpha);
  if (!Number.isFinite(delta) || !Number.isFinite(denom) || denom <= 0) return null;
  return delta / denom;
}

/** 排序分：收缩增长率 × 可信度。C 缺失视为不可排名（null） */
export function rankScore(input: {
  delta: number;
  base: number;
  confidence: number | null;
  k?: number;
  alpha?: number;
}): number | null {
  if (input.confidence === null) return null;
  const shrunk = shrunkGrowth(input.delta, input.base, input.k, input.alpha);
  if (shrunk === null) return null;
  return shrunk * clamp01(input.confidence);
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/* ------------------------------ 维度评分 ------------------------------ */

export type DimScores = Record<string, number | null>;

export type ScoreBreakdown = {
  /** 0-100；所有维度都缺失时为 null（绝不回退成 0 或假值） */
  overall: number | null;
  /** 实际参与计算的权重合计（满权重 100） */
  coveredWeight: number;
  missing: string[];
  contributions: Array<{ key: string; value: number; weight: number; weighted: number }>;
};

/**
 * 加权分。权重用百分数（合计 100）。
 * 缺失维度按剩余权重归一：overall = Σ(dim×w) / Σ(w_present)。
 */
export function weightedScore(dims: DimScores, weights: Record<string, number>): ScoreBreakdown {
  const contributions: ScoreBreakdown["contributions"] = [];
  const missing: string[] = [];
  let coveredWeight = 0;
  let numerator = 0;

  for (const [key, weight] of Object.entries(weights)) {
    const value = dims[key];
    if (value === null || value === undefined || !Number.isFinite(value)) {
      missing.push(key);
      continue;
    }
    const clamped = Math.min(100, Math.max(0, value));
    coveredWeight += weight;
    numerator += clamped * weight;
    contributions.push({ key, value: clamped, weight, weighted: (clamped * weight) / 100 });
  }

  if (coveredWeight <= 0) {
    return { overall: null, coveredWeight: 0, missing, contributions };
  }
  return {
    overall: numerator / coveredWeight,
    coveredWeight,
    missing,
    contributions,
  };
}

/* ------------------------------ 数据结构 ------------------------------ */

export const rankingFactorSchema = z.object({
  key: z.string(),
  label: z.string(),
  /** 人类可读取值，如 "+6.9k（+7.5%）" */
  value: z.string(),
  /** 同类百分位 P0-P100，可复算的因子才允许出现 */
  percentile: z.number().min(0).max(100),
});
export type RankingFactor = z.infer<typeof rankingFactorSchema>;

export const seriesPointSchema = z.object({
  dt: z.string(),
  stars: z.number().int().nonnegative(),
});
export type SeriesPoint = z.infer<typeof seriesPointSchema>;

export const rankingItemSchema = z.object({
  repoId: z.number().int(),
  fullName: z.string(),
  description: z.string().nullable(),
  primaryLanguage: z.string().nullable(),
  archived: z.boolean(),
  tier: z.enum(["A", "B", "C"]),
  stars: z.number().int().nonnegative(),
  forks: z.number().int().nonnegative(),
  openIssues: z.number().int().nonnegative(),
  /** 无对应窗口快照时为 null，绝不回退 0 假装「没有增长」 */
  starsDelta1d: z.number().int().nullable(),
  starsDelta7d: z.number().int().nullable(),
  starsDelta30d: z.number().int().nullable(),
  /** 展示用：裸相对增长率，0.075 = 7.5% */
  growth7d: z.number().nullable(),
  /** 展示用：收缩增长率（7 日窗口） */
  shrunk7d: z.number().nullable(),
  confidence: z.number().min(0).max(1).nullable(),
  /**
   * 榜单最终排序分，前端必须按它降序。
   * 增长类榜单 = shrunk_growth × C；合成类榜单 = 0–100 分（Trending / New / Most Used / Active）。
   */
  rankScore: z.number().nullable(),
  healthScore: z.number().min(0).max(100).nullable(),
  learnScore: z.number().min(0).max(100).nullable(),
  runGrade: z.enum(["A", "B", "C", "D"]).nullable(),
  categories: z.array(z.string()),
  /** 显式时间序列；点数由端点参数决定，禁止在行内塞裸数字数组 */
  series: z.array(seriesPointSchema),
  /** 贡献最大的 2 个因子，必须与 rankScore 的分解一致 */
  why: z.array(rankingFactorSchema),
});
export type RankingItem = z.infer<typeof rankingItemSchema>;

export const rankingResponseSchema = z.object({
  board: z.enum(RANKING_BOARDS),
  asOf: z.string(),
  /** 快照快路径 / 即时计算慢路径，前端用于显示「数据截至」来源 */
  source: z.enum(["snapshot", "live"]).optional(),
  scoring: z.object({
    version: z.literal("rank/v1"),
    k: z.number(),
    alpha: z.number(),
    formula: z.string(),
  }),
  items: z.array(rankingItemSchema),
});
export type RankingResponse = z.infer<typeof rankingResponseSchema>;

/**
 * 每个榜的**真实**排序公式。
 *
 * 为什么 formula 必须逐榜给出而共用一个：trending_d1/d7 是百分位复合分（0–100），
 * fastest 才是收缩增长率 × C，两者量纲不同。前端/文档页直接展示这个字符串，
 * 若共用一条会把「7 日热门」的口径写错——这个站的卖点就是口径可验证，不能含糊。
 */
export const BOARD_META: Record<
  RankingBoard,
  { label: string; description: string; formula: string }
> = {
  trending_d1: {
    label: "今日热门",
    description: "0.5×增长百分位 + 0.2×commit 活跃 + 0.15×release 活跃 + 0.15×社区活跃；排除归档与创建 < 7 天",
    formula: "rank_score = 0.5×P(ΔS1/(S(t-1)+500)^0.6×C) + 0.2×P(commits) + 0.15×P(releases) + 0.15×P(community)",
  },
  trending_d7: {
    label: "7 日热门",
    description: "0.5×7 日增长百分位 + 0.2×commit 活跃 + 0.15×release 活跃 + 0.15×社区活跃；排除归档与创建 < 7 天",
    formula: "rank_score = 0.5×P(ΔS7/(S(t-7)+500)^0.6×C) + 0.2×P(commits) + 0.15×P(releases) + 0.15×P(community)",
  },
  fastest: {
    label: "增长最快（30d）",
    description: "30 日收缩增长率 × 可信度 C；star ≥ 500，C ≥ 0.5",
    formula: "rank_score = ΔS30 / (S(t-30) + 500)^0.6 × C",
  },
  most_used: {
    label: "使用最广",
    description: "被依赖 / 下载量 / 生态引用加权；至少 2 个代理指标可用",
    formula: "rank_score = Σ wᵢ × P(log1p(xᵢ))，缺失维度按剩余权重归一",
  },
  new: {
    label: "新项目",
    description: "0.4×增长 + 0.3×可学习性 + 0.3×健康；创建 ≤ 180 天，star ≥ 100",
    formula: "rank_score = 0.4×P(growth) + 0.3×learnability + 0.3×health",
  },
  active: {
    label: "最活跃",
    description: "commit + PR + issue + release 的 90 天加权；排除归档",
    formula: "rank_score = 0.4×P(log1p(commits90d)) + 0.3×P(prs90d) + 0.15×P(issues90d) + 0.15×P(releases90d)",
  },
};

export const SCORING_META = {
  version: "rank/v1" as const,
  k: SHRINK_K,
  alpha: SHRINK_ALPHA,
  formula: "rank_score = ΔS7 / (S(t-7) + 500)^0.6 × C",
};

/** 榜单准入规则（与 METRICS 一致，集中一处，避免 0.4/0.5/0.8 三套并存） */
export const BOARD_RULES: Record<
  RankingBoard,
  {
    minConfidence: number;
    minStars: number;
    minAgeDays?: number;
    maxAgeDays?: number;
    excludeArchived: boolean;
  }
> = {
  trending_d1: { minConfidence: 0.4, minStars: 0, minAgeDays: 7, excludeArchived: true },
  trending_d7: { minConfidence: 0.4, minStars: 0, minAgeDays: 7, excludeArchived: true },
  fastest: { minConfidence: 0.5, minStars: 500, excludeArchived: true },
  most_used: { minConfidence: 0.4, minStars: 0, excludeArchived: true },
  new: { minConfidence: 0.4, minStars: 100, maxAgeDays: 180, excludeArchived: true },
  active: { minConfidence: 0.4, minStars: 0, excludeArchived: true },
};

/** 成员准入：四个条件集中判定，前端不得自行放宽或收紧 */
export function boardAccepts(
  board: RankingBoard,
  item: { confidence: number | null; stars: number; archived: boolean; ageDays?: number | null },
): boolean {
  const rule = BOARD_RULES[board];
  if (rule.excludeArchived && item.archived) return false;
  if (item.stars < rule.minStars) return false;
  if (item.confidence === null || item.confidence < rule.minConfidence) return false;
  if (rule.maxAgeDays !== undefined) {
    if (item.ageDays === null || item.ageDays === undefined) return false;
    if (item.ageDays > rule.maxAgeDays) return false;
  }
  // 最小年龄：未知年龄不等于「太新」，只有确证不足 7 天才剔除
  if (rule.minAgeDays !== undefined && item.ageDays !== null && item.ageDays !== undefined) {
    if (item.ageDays < rule.minAgeDays) return false;
  }
  return true;
}
