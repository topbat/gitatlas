import type { RankingFactor } from "./ranking.js";

/**
 * 榜单合成分的纯函数层（docs/METRICS.md §3.3 / §4 / §5 / §6 / §7）。
 *
 * 所有函数只做确定性计算，不访问数据库、不读时间：
 * - 缺失维度返回 null 并按剩余权重归一，绝不回退 0 或默认 0.5；
 * - 排序分与「为什么上榜」使用同一份因子中间量（scoreFactors 的 factors），
 *   避免 UI 解释与后端排序各算一套。
 */

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/* ------------------------------ 百分位 ------------------------------ */

/**
 * 同类百分位（0–100）。并列取平均秩：PR = 100 × (#低于 v + 0.5 × #等于 v) / n。
 * 无有效样本或 v 非有限数时返回 null。
 */
export function percentileRank(values: readonly number[], value: number): number | null {
  return makePercentileRanker(values)(value);
}

/**
 * 预排序版本：一个 cohort 只排序一次，供榜单对每个仓库重复取百分位。
 */
export function makePercentileRanker(
  values: readonly number[],
): (value: number | null | undefined) => number | null {
  const sorted = values.filter(isNum).sort((a, b) => a - b);
  const n = sorted.length;
  return (value) => {
    if (!isNum(value) || n === 0) return null;
    // 首个 >= value 的位置即 #低于
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < value) lo = mid + 1;
      else hi = mid;
    }
    const below = lo;
    let upper = lo;
    while (upper < n && sorted[upper] === value) upper += 1;
    const equal = upper - below;
    return clamp((100 * (below + equal / 2)) / n, 0, 100);
  };
}

/* ------------------------------ 因子合成 ------------------------------ */

export const TRENDING_WEIGHTS = {
  growth: 0.5,
  commits: 0.2,
  releases: 0.15,
  community: 0.15,
} as const;

export const ACTIVE_WEIGHTS = {
  commits: 0.4,
  prs: 0.3,
  issues: 0.15,
  releases: 0.15,
} as const;

export const NEW_WEIGHTS = {
  growth: 0.4,
  learn: 0.3,
  health: 0.3,
} as const;

export const USAGE_WEIGHTS = {
  dependents: 0.4,
  downloads: 0.35,
  references: 0.25,
} as const;

/** 90 天活跃度的对数饱和参考值：达到该量即视为该维度 100 分 */
export const ACTIVE_CAPS = {
  commits: 500,
  prs: 120,
  issues: 120,
  releases: 12,
} as const;

/** 使用度代理指标的对数饱和参考值（没有官方 dependents API，口径见 METRICS §4） */
export const USAGE_CAPS = {
  dependents: 5_000,
  downloads: 2_000_000,
  references: 5_000,
} as const;

export type FactorInput = {
  key: string;
  label: string;
  /** 0–100 的归一化值；null 表示数据缺失 */
  value: number | null;
  /** 人类可读值，如 "+6.9k（+7.5%）" */
  display: string;
  /** 0–100 同类百分位；缺省时等于 value */
  percentile?: number | null;
  /** 相对权重，合计不必为 1 */
  weight: number;
};

export type ScoredFactor = {
  key: string;
  label: string;
  value: number;
  display: string;
  percentile: number;
  weight: number;
  /** 对最终 0–100 分的贡献点数 */
  points: number;
};

export type FactorBreakdown = {
  /** 0–100；所有维度都缺失时为 null（绝不回退 0） */
  score: number | null;
  /** 实际参与归一化的权重合计（满权重为 1） */
  coveredWeight: number;
  missing: string[];
  factors: ScoredFactor[];
};

/**
 * 加权合成。缺失维度按剩余权重归一：
 * score = Σ(value×w) / Σ(w_present)。
 * factors 同时保留每个因子的贡献点数，供 pickWhyFactors 直接复用。
 */
export function scoreFactors(factors: readonly FactorInput[]): FactorBreakdown {
  const missing: string[] = [];
  const present: Array<{ input: FactorInput; value: number; weight: number }> = [];

  for (const input of factors) {
    if (!isNum(input.value) || !isNum(input.weight) || input.weight <= 0) {
      missing.push(input.key);
      continue;
    }
    present.push({
      input,
      value: clamp(input.value, 0, 100),
      weight: input.weight,
    });
  }

  const coveredWeight = present.reduce((sum, p) => sum + p.weight, 0);
  if (coveredWeight <= 0) {
    return { score: null, coveredWeight: 0, missing, factors: [] };
  }

  const scored: ScoredFactor[] = present.map(({ input, value, weight }) => {
    const percentile = isNum(input.percentile) ? clamp(input.percentile, 0, 100) : value;
    return {
      key: input.key,
      label: input.label,
      value,
      display: input.display,
      percentile,
      weight,
      points: (value * weight) / coveredWeight,
    };
  });

  const raw = scored.reduce((sum, f) => sum + f.points, 0);
  return {
    score: clamp(raw, 0, 100),
    coveredWeight,
    missing,
    factors: scored,
  };
}

/**
 * 取贡献最大的 2 个因子。直接消费 scoreFactors 的 factors，
 * 保证「为什么上榜」与排序分同源、可复算。
 */
export function pickWhyFactors(
  breakdownOrFactors: FactorBreakdown | readonly ScoredFactor[],
  take = 2,
): RankingFactor[] {
  const factors = Array.isArray(breakdownOrFactors)
    ? breakdownOrFactors
    : (breakdownOrFactors as FactorBreakdown).factors;
  return [...factors]
    .filter((f) => isNum(f.points) && f.points > 0 && isNum(f.percentile))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.weight - a.weight ||
        b.percentile - a.percentile ||
        a.key.localeCompare(b.key),
    )
    .slice(0, Math.max(0, take))
    .map((f) => ({
      key: f.key,
      label: f.label,
      value: f.display,
      percentile: Math.round(clamp(f.percentile, 0, 100) * 10) / 10,
    }));
}

/* ------------------------------ Trending ------------------------------ */

export type CompositeInput = {
  growthPct: number | null;
  commitPct: number | null;
  releasePct: number | null;
  communityPct: number | null;
};

/**
 * Trending 今日/7 日：0.5×增长 + 0.2×commit + 0.15×release + 0.15×社区。
 * 入参已是同 cohort 百分位（0–100）；缺失项按剩余权重归一。
 */
export function compositeBreakdown(input: CompositeInput): FactorBreakdown {
  return scoreFactors([
    factor("growth", "增长", input.growthPct, TRENDING_WEIGHTS.growth),
    factor("commits", "commit 活跃", input.commitPct, TRENDING_WEIGHTS.commits),
    factor("releases", "发布节奏", input.releasePct, TRENDING_WEIGHTS.releases),
    factor("community", "社区活跃", input.communityPct, TRENDING_WEIGHTS.community),
  ]);
}

/** 只要分数时使用；需要 why 因子时用 compositeBreakdown，避免两套口径。 */
export function compositeScore(input: CompositeInput): number | null {
  return compositeBreakdown(input).score;
}

/* ------------------------------ Active ------------------------------ */

export type ActiveInput = {
  commits90d: number | null;
  prs90d: number | null;
  issues90d: number | null;
  releases90d: number | null;
};

/** 对数饱和：0 → 0，cap → 100；null 保持缺失 */
export function saturateCount(value: number | null | undefined, cap: number): number | null {
  if (!isNum(value) || value < 0 || !isNum(cap) || cap <= 0) return null;
  return clamp((100 * Math.log1p(value)) / Math.log1p(cap), 0, 100);
}

/**
 * Most Active：commit + PR + issue + release 的 90 天加权（0.4/0.3/0.15/0.15）。
 * 原始计数先做 log1p 饱和到 0–100；缺失维度按剩余权重归一。
 */
export function activeBreakdown(input: ActiveInput): FactorBreakdown {
  const make = (key: keyof typeof ACTIVE_CAPS, label: string, raw: number | null) => {
    const value = saturateCount(raw, ACTIVE_CAPS[key]);
    return {
      key,
      label,
      value,
      display: isNum(raw) ? `${formatCount(raw)} 次/90 天` : "—",
      percentile: value,
      weight: ACTIVE_WEIGHTS[key],
    } satisfies FactorInput;
  };
  return scoreFactors([
    make("commits", "90 天 commit", input.commits90d),
    make("prs", "90 天 PR", input.prs90d),
    make("issues", "90 天 issue", input.issues90d),
    make("releases", "90 天 release", input.releases90d),
  ]);
}

export function activeScore(input: ActiveInput): number | null {
  return activeBreakdown(input).score;
}

/* ------------------------------ Most Used ------------------------------ */

export type UsageInput = {
  dependents: number | null;
  /** 月下载量 */
  downloads: number | null;
  /** 生态引用（被教程 / 项目引用的次数） */
  references: number | null;
};

/**
 * Most Used：被依赖 / 下载量 / 生态引用加权（0.4/0.35/0.25）。
 * GitHub 没有官方「用户数」，而这些全是代理指标：少于 2 个可用时返回 null，
 * 不允许单指标假装使用度。
 */
export function usageBreakdown(input: UsageInput): FactorBreakdown | null {
  const present = (Object.keys(USAGE_CAPS) as Array<keyof UsageInput>).filter(
    (key) => isNum(input[key]) && (input[key] as number) >= 0,
  );
  if (present.length < 2) return null;

  const make = (key: keyof typeof USAGE_CAPS, label: string) => {
    const raw = input[key];
    const value = saturateCount(raw, USAGE_CAPS[key]);
    return {
      key,
      label,
      value,
      display: isNum(raw) ? formatCount(raw) : "—",
      percentile: value,
      weight: USAGE_WEIGHTS[key],
    } satisfies FactorInput;
  };
  return scoreFactors([
    make("dependents", "被依赖数"),
    make("downloads", "月下载量"),
    make("references", "生态引用"),
  ]);
}

/** 少于 2 个可用代理指标时为 null（不允许单指标假装使用度）。 */
export function usageScore(input: UsageInput): number | null {
  return usageBreakdown(input)?.score ?? null;
}

/* ------------------------------ New ------------------------------ */

export type NewScoreInput = {
  /** 0–100 增长百分位 */
  growth: number | null;
  /** 0–100 可学习性 */
  learn: number | null;
  /** 0–100 健康度 */
  health: number | null;
};

/** New & Noteworthy：0.4×增长 + 0.3×可学习性 + 0.3×健康；缺失维度按剩余权重归一。 */
export function newBreakdown(input: NewScoreInput): FactorBreakdown {
  return scoreFactors([
    factor("growth", "增长", input.growth, NEW_WEIGHTS.growth),
    factor("learn", "可学习性", input.learn, NEW_WEIGHTS.learn),
    factor("health", "健康度", input.health, NEW_WEIGHTS.health),
  ]);
}

export function newScore(input: NewScoreInput): number | null {
  return newBreakdown(input).score;
}

/* ------------------------------ 可信度 ------------------------------ */

/**
 * 可信度 C = clamp(1 − Σ penalty, 0.2, 1)。
 * C 的来源信号缺失时返回 null（该仓不可排名），绝不默认 0.5。
 */
export function shrinkC(penalties: readonly (number | null | undefined)[] | null | undefined): number | null {
  if (!Array.isArray(penalties) || penalties.length === 0) return null;
  if (!penalties.every(isNum)) return null;
  const sum = penalties.reduce((acc, p) => acc + (p as number), 0);
  if (!Number.isFinite(sum)) return null;
  return clamp(1 - sum, 0.2, 1);
}

/* ------------------------------ 可读格式 ------------------------------ */

export function formatCount(n: number | null | undefined): string {
  if (!isNum(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${trimZero(n / 1_000_000)}M`;
  if (abs >= 1_000) return `${trimZero(n / 1_000)}k`;
  return String(n);
}

export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (!isNum(ratio)) return "—";
  const pct = ratio * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(digits)}%`;
}

/** "+6.9k（+7.5%）"；增长未知时只给绝对值。 */
export function formatStarsDelta(
  delta: number | null | undefined,
  growth: number | null | undefined,
): string {
  if (!isNum(delta)) return "—";
  const sign = delta > 0 ? "+" : "";
  const base = `${sign}${formatCount(delta)}`;
  if (!isNum(growth)) return base;
  return `${base}（${formatPercent(growth)}）`;
}

/* ------------------------------ 内部 ------------------------------ */

function factor(
  key: string,
  label: string,
  value: number | null,
  weight: number,
): FactorInput {
  return {
    key,
    label,
    value: isNum(value) ? clamp(value, 0, 100) : null,
    display: isNum(value) ? `P${Math.round(value)}` : "—",
    percentile: isNum(value) ? clamp(value, 0, 100) : null,
    weight,
  };
}

function trimZero(n: number): string {
  return n.toFixed(1).replace(/\.0$/, "");
}
