import { and, asc, desc, eq, gte, inArray, notInArray, sql } from "drizzle-orm";
import type { Db } from "@gitatlas/db";
import {
  dependentsCount as dependentsCountTable,
  metricsDaily,
  packageMetrics as packageMetricsTable,
  rankingSnapshots,
  releases as releasesTable,
  repos,
  repoScores,
} from "@gitatlas/db";
import {
  BOARD_META,
  BOARD_RULES,
  RANKING_BOARDS,
  SCORING_META,
  activeBreakdown,
  boardAccepts,
  compositeBreakdown,
  formatCount,
  formatStarsDelta,
  growthRatio,
  makePercentileRanker,
  newBreakdown,
  pickWhyFactors,
  rankScore,
  shrunkGrowth,
  usageBreakdown,
  type FactorBreakdown,
  type RankingBoard,
  type RankingFactor,
  type RankingItem,
  type RankingResponse,
  type ScoredFactor,
  type SeriesPoint,
} from "@gitatlas/shared";

/**
 * 榜单计算服务（M1）。
 *
 * - computeBoard：纯函数，输入已归一的 BoardRow，输出 RankingResponse；
 * - buildBoardRows / loadBoardData：把 repos / metrics_daily / repo_scores / releases /
 *   dependents_count / package_metrics 归一成 BoardRow；
 * - readBoardSnapshot / persistBoard：当日快照快路径与每小时重算的幂等写盘。
 */

const DAY_MS = 86_400_000;

/**
 * 逐榜的 scoring 元信息。
 *
 * 为什么不能直接返回 SCORING_META：trending/new/active/most_used 的排序分是百分位复合分，
 * fastest 才是收缩增长率 × C。把一条公式写给六个榜，等于在口径页说谎。
 */
function scoringFor(board: RankingBoard) {
  return { ...SCORING_META, formula: BOARD_META[board].formula };
}

export type RepoInput = {
  id: number;
  fullName: string;
  description: string | null;
  primaryLanguage: string | null;
  stars: number;
  forks: number;
  openIssues: number;
  archived: boolean;
  tier: "A" | "B" | "C";
  categories: string[];
  runGrade: "A" | "B" | "C" | "D" | null;
  confidence: number | null;
  healthScore: number | null;
  learnScore: number | null;
  githubCreatedAt: Date | string | null;
};

export type MetricPoint = {
  repoId: number;
  dt: string;
  stars: number;
  commits: number;
};

export type ScoreSnapshot = {
  repoId: number;
  kind: "health" | "learn";
  dims: Record<string, number | null>;
  weights: Record<string, number>;
  overall: number | null;
  coveredWeight: number;
  cohortPercentile: number | null;
  version: number;
  computedAt: Date | string;
};

export type ReleaseFact = {
  repoId: number;
  tag: string;
  publishedAt: Date | string;
  breaking: boolean;
  summary: string | null;
};

/**
 * 被依赖数（dependents_count 表）。同一仓库可能有多条来源（ecosyste.ms /
 * 将来的其它源），只在「最新 fetchedAt」的一条上取值，避免把旧快照当今天的数据。
 */
export type DependentsFact = {
  repoId: number;
  count: number;
  fetchedAt: Date | string;
};

/**
 * 包下载量（package_metrics 表）。同一仓库可能有多个包/生态，取 downloads30d
 * 最大的一个作为该仓库的使用度代理；null 行直接忽略。
 */
export type PackageDownloadsFact = {
  repoId: number;
  downloads30d: number | null;
};

/** 计算榜单所需的最小事实集：缺失即 null，绝不用 0 冒充「无数据」 */
export type BoardRow = {
  repoId: number;
  fullName: string;
  description: string | null;
  primaryLanguage: string | null;
  archived: boolean;
  tier: "A" | "B" | "C";
  stars: number;
  forks: number;
  openIssues: number;
  categories: string[];
  runGrade: "A" | "B" | "C" | "D" | null;
  confidence: number | null;
  healthScore: number | null;
  learnScore: number | null;
  ageDays: number | null;
  starsAt1d: number | null;
  starsAt7d: number | null;
  starsAt30d: number | null;
  commits1d: number | null;
  commits7d: number | null;
  commits90d: number | null;
  prs90d: number | null;
  issues90d: number | null;
  releases1d: number | null;
  releases7d: number | null;
  releases90d: number | null;
  releases365d: number | null;
  contributors90d: number | null;
  dependents: number | null;
  downloads: number | null;
  references: number | null;
  series: SeriesPoint[];
};

export type BuildBoardRowsInput = {
  repos: RepoInput[];
  metrics: MetricPoint[];
  scores: ScoreSnapshot[];
  releases: ReleaseFact[];
  /** 被依赖数事实；缺省视为「无数据」（不许补 0） */
  dependentsCounts?: DependentsFact[];
  /** 包下载量事实；缺省视为「无数据」 */
  packageDownloads?: PackageDownloadsFact[];
  now?: Date;
};

export type ComputeBoardOptions = {
  now?: Date;
  asOf?: string;
  limit?: number;
  lang?: string | null;
  category?: string | null;
  /** 在 BOARD_RULES 的硬门槛之上再收紧 */
  minConfidence?: number | null;
  source?: "snapshot" | "live";
};

/* ------------------------------ 时间与格式 ------------------------------ */

const dayKey = (d: Date): string => d.toISOString().slice(0, 10);
const addDays = (d: Date, days: number): Date => new Date(d.getTime() + days * DAY_MS);
const asDate = (value: Date | string): Date => (value instanceof Date ? value : new Date(value));
const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function ageInDays(created: Date | string | null, now: Date): number | null {
  if (created === null) return null;
  const d = asDate(created);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((now.getTime() - d.getTime()) / DAY_MS));
}

function numbers(values: Array<number | null>): number[] {
  return values.filter(isNum);
}

/** 取 dt ≤ target 的最后一个快照；没有则 null（不回退到更早或 0） */
function starsAt(points: MetricPoint[], target: string): number | null {
  let found: number | null = null;
  for (const p of points) {
    if (p.dt <= target) found = p.stars;
    else break;
  }
  return found;
}

/** 窗口内求和；窗口内一条数据都没有时返回 null */
function sumWindow(
  points: MetricPoint[],
  since: string,
  field: "commits",
): number | null {
  const window = points.filter((p) => p.dt >= since);
  if (window.length === 0) return null;
  return window.reduce((sum, p) => sum + (p[field] ?? 0), 0);
}

function countReleases(facts: ReleaseFact[], since: Date): number {
  return facts.filter((r) => asDate(r.publishedAt).getTime() >= since.getTime()).length;
}

/* ------------------------------ 归一化 ------------------------------ */

/** 把数据库事实归一成 BoardRow；纯函数，测试可直接构造输入。 */
export function buildBoardRows(input: BuildBoardRowsInput): BoardRow[] {
  const now = input.now ?? new Date();
  const since90 = dayKey(addDays(now, -90));
  const since365 = addDays(now, -365);

  const metricsByRepo = new Map<number, MetricPoint[]>();
  for (const point of input.metrics) {
    const list = metricsByRepo.get(point.repoId) ?? [];
    list.push(point);
    metricsByRepo.set(point.repoId, list);
  }
  for (const list of metricsByRepo.values()) list.sort((a, b) => a.dt.localeCompare(b.dt));

  const releasesByRepo = new Map<number, ReleaseFact[]>();
  for (const fact of input.releases) {
    const list = releasesByRepo.get(fact.repoId) ?? [];
    list.push(fact);
    releasesByRepo.set(fact.repoId, list);
  }

  // 每个 repo × kind 只保留 version 最高、computedAt 最新的一条
  const latestScores = new Map<string, ScoreSnapshot>();
  for (const score of input.scores) {
    const key = `${score.repoId}:${score.kind}`;
    const prev = latestScores.get(key);
    if (!prev || score.version > prev.version) {
      latestScores.set(key, score);
      continue;
    }
    if (score.version === prev.version && asDate(score.computedAt) > asDate(prev.computedAt)) {
      latestScores.set(key, score);
    }
  }

  const sinceSeries = dayKey(addDays(now, -29));

  // 被依赖数：同仓多源时取 fetchedAt 最新的一条；下载量：取 downloads30d 最大的一条
  const dependentsByRepo = new Map<number, { count: number; fetchedAt: number }>();
  for (const fact of input.dependentsCounts ?? []) {
    if (!isNum(fact.count)) continue;
    const fetchedAt = asDate(fact.fetchedAt).getTime();
    const previous = dependentsByRepo.get(fact.repoId);
    if (!previous || fetchedAt > previous.fetchedAt) {
      dependentsByRepo.set(fact.repoId, { count: fact.count, fetchedAt });
    }
  }

  const downloadsByRepo = new Map<number, number>();
  for (const fact of input.packageDownloads ?? []) {
    if (!isNum(fact.downloads30d) || fact.downloads30d < 0) continue;
    const previous = downloadsByRepo.get(fact.repoId);
    if (previous === undefined || fact.downloads30d > previous) {
      downloadsByRepo.set(fact.repoId, fact.downloads30d);
    }
  }

  return input.repos.map((repo) => {
    const points = (metricsByRepo.get(repo.id) ?? []).filter((p) => p.dt >= since90);
    const facts = releasesByRepo.get(repo.id) ?? [];
    const health = latestScores.get(`${repo.id}:health`);
    const learn = latestScores.get(`${repo.id}:learn`);

    return {
      repoId: repo.id,
      fullName: repo.fullName,
      description: repo.description,
      primaryLanguage: repo.primaryLanguage,
      archived: repo.archived,
      tier: repo.tier,
      stars: repo.stars,
      forks: repo.forks,
      openIssues: repo.openIssues,
      categories: repo.categories ?? [],
      runGrade: repo.runGrade,
      confidence: repo.confidence,
      healthScore: health?.overall ?? repo.healthScore ?? null,
      learnScore: learn?.overall ?? repo.learnScore ?? null,
      ageDays: ageInDays(repo.githubCreatedAt, now),
      starsAt1d: starsAt(points, dayKey(addDays(now, -1))),
      starsAt7d: starsAt(points, dayKey(addDays(now, -7))),
      starsAt30d: starsAt(points, dayKey(addDays(now, -30))),
      commits1d: sumWindow(points, dayKey(now), "commits"),
      commits7d: sumWindow(points, dayKey(addDays(now, -6)), "commits"),
      commits90d: sumWindow(points, since90, "commits"),
      // GitHub 指标表当前没有 PR / issue 事件，缺失必须为 null，不能拿 openIssues 冒充
      prs90d: null,
      issues90d: null,
      releases1d: countReleases(facts, addDays(now, -1)),
      releases7d: countReleases(facts, addDays(now, -6)),
      releases90d: countReleases(facts, addDays(now, -90)),
      releases365d: countReleases(facts, since365),
      contributors90d: null,
      dependents: dependentsByRepo.get(repo.id)?.count ?? null,
      downloads: downloadsByRepo.get(repo.id) ?? null,
      // 生态引用没有可靠源（M2 不编）：null 会让 most_used 需要另外 ≥2 个指标
      references: null,
      series: points
        .filter((p) => p.dt >= sinceSeries)
        .slice(-30)
        .map((p) => ({ dt: p.dt, stars: p.stars })),
    };
  });
}

/* ------------------------------ 纯计算 ------------------------------ */

type GrowthFacts = {
  delta1: number | null;
  delta7: number | null;
  delta30: number | null;
  growth1: number | null;
  growth7: number | null;
  growth30: number | null;
  shrunk7: number | null;
  score1: number | null;
  score7: number | null;
  score30: number | null;
};

function growthFacts(row: BoardRow): GrowthFacts {
  const make = (base: number | null) => {
    if (base === null) {
      return { delta: null, growth: null, score: null, shrunk: null };
    }
    const delta = row.stars - base;
    return {
      delta,
      growth: growthRatio(delta, base),
      score: rankScore({ delta, base, confidence: row.confidence }),
      shrunk: shrunkGrowth(delta, base),
    };
  };
  const d1 = make(row.starsAt1d);
  const d7 = make(row.starsAt7d);
  const d30 = make(row.starsAt30d);
  return {
    delta1: d1.delta,
    delta7: d7.delta,
    delta30: d30.delta,
    growth1: d1.growth,
    growth7: d7.growth,
    growth30: d30.growth,
    shrunk7: d7.shrunk,
    score1: d1.score,
    score7: d7.score,
    score30: d30.score,
  };
}

function languageMatches(row: BoardRow, lang: string | null | undefined): boolean {
  if (!lang) return true;
  return (row.primaryLanguage ?? "").toLowerCase() === lang.toLowerCase();
}

function categoryMatches(row: BoardRow, category: string | null | undefined): boolean {
  if (!category) return true;
  return row.categories.some((c) => c.toLowerCase() === category.toLowerCase());
}

function displayMapForTrending(
  row: BoardRow,
  facts: GrowthFacts,
  window: 1 | 7,
): Record<string, string> {
  const delta = window === 1 ? facts.delta1 : facts.delta7;
  const growth = window === 1 ? facts.growth1 : facts.growth7;
  return {
    growth: formatStarsDelta(delta, growth),
    commits: `${formatCount(window === 1 ? row.commits1d : row.commits7d)} 次/${window} 天`,
    releases: `${formatCount(window === 1 ? row.releases1d : row.releases7d)} 个/${window} 天`,
    community: row.contributors90d === null ? "—" : `${formatCount(row.contributors90d)} 位/90 天`,
  };
}

function applyDisplays(breakdown: FactorBreakdown, displays: Record<string, string>): FactorBreakdown {
  return {
    ...breakdown,
    factors: breakdown.factors.map((f) =>
      displays[f.key] === undefined ? f : { ...f, display: displays[f.key] },
    ),
  };
}

type ScoredRow = {
  row: BoardRow;
  facts: GrowthFacts;
  score: number;
  factors: ScoredFactor[];
  why: RankingFactor[];
};

function finish(row: BoardRow, facts: GrowthFacts, breakdown: FactorBreakdown, score?: number | null): ScoredRow {
  const value = isNum(score) ? score : breakdown.score;
  if (!isNum(value)) {
    return { row, facts, score: Number.NaN, factors: breakdown.factors, why: [] };
  }
  return {
    row,
    facts,
    score: value,
    factors: breakdown.factors,
    why: pickWhyFactors(breakdown),
  };
}

function percentileOf(
  ranker: (value: number | null | undefined) => number | null,
  value: number | null,
): number | null {
  return value === null ? null : ranker(value);
}

/**
 * 榜单计算纯函数：所有百分位在本次候选集内计算，排序分与 why 因子共用同一份中间量。
 */
export function computeBoard(
  board: RankingBoard,
  rows: BoardRow[],
  opts: ComputeBoardOptions = {},
): RankingResponse {
  const now = opts.now ?? new Date();
  const asOf = opts.asOf ?? now.toISOString();
  const limit = Math.max(0, Math.min(opts.limit ?? 20, 100));
  const rule = BOARD_RULES[board];
  const minConfidence = Math.max(rule.minConfidence, opts.minConfidence ?? 0);

  const admitted = rows.filter(
    (row) =>
      languageMatches(row, opts.lang) &&
      categoryMatches(row, opts.category) &&
      boardAccepts(board, {
        confidence: row.confidence,
        stars: row.stars,
        archived: row.archived,
        ageDays: row.ageDays,
      }) &&
      row.confidence !== null &&
      row.confidence >= minConfidence,
  );

  const factsById = new Map<number, GrowthFacts>();
  for (const row of admitted) factsById.set(row.repoId, growthFacts(row));
  const factsOf = (row: BoardRow) => factsById.get(row.repoId)!;

  let scored: ScoredRow[] = [];

  if (board === "trending_d1" || board === "trending_d7") {
    const window: 1 | 7 = board === "trending_d1" ? 1 : 7;
    const scoreKey = window === 1 ? "score1" : "score7";
    const commitKey = window === 1 ? "commits1d" : "commits7d";
    const releaseKey = window === 1 ? "releases1d" : "releases7d";

    const growthRanker = makePercentileRanker(
      numbers(admitted.map((r) => factsOf(r)[scoreKey])),
    );
    const commitRanker = makePercentileRanker(numbers(admitted.map((r) => r[commitKey])));
    const releaseRanker = makePercentileRanker(numbers(admitted.map((r) => r[releaseKey])));
    const communityRanker = makePercentileRanker(
      numbers(admitted.map((r) => r.contributors90d)),
    );

    scored = admitted.map((row) => {
      const facts = factsOf(row);
      const breakdown = compositeBreakdown({
        growthPct: percentileOf(growthRanker, facts[scoreKey]),
        commitPct: percentileOf(commitRanker, row[commitKey]),
        releasePct: percentileOf(releaseRanker, row[releaseKey]),
        communityPct: percentileOf(communityRanker, row.contributors90d),
      });
      return finish(row, facts, applyDisplays(breakdown, displayMapForTrending(row, facts, window)));
    });
  } else if (board === "fastest") {
    const growthRanker = makePercentileRanker(
      numbers(admitted.map((r) => factsOf(r).score30)),
    );
    scored = admitted.map((row) => {
      const facts = factsOf(row);
      const score = facts.score30;
      if (score === null) return finish(row, facts, { score: null, coveredWeight: 0, missing: ["growth30"], factors: [] });
      const growthPct = percentileOf(growthRanker, score);
      const breakdown = {
        score,
        coveredWeight: 1,
        missing: [],
        factors: [
          {
            key: "growth30",
            label: "30 日收缩增长",
            value: score,
            display: formatStarsDelta(facts.delta30, facts.growth30),
            percentile: growthPct ?? 0,
            weight: 1,
            points: score,
          },
        ],
      } satisfies FactorBreakdown;
      return finish(row, facts, breakdown, score);
    });
  } else if (board === "most_used") {
    const breakdowns = new Map<number, FactorBreakdown | null>();
    for (const row of admitted) {
      breakdowns.set(
        row.repoId,
        usageBreakdown({
          dependents: row.dependents,
          downloads: row.downloads,
          references: row.references,
        }),
      );
    }
    const rankers = new Map<string, (v: number | null | undefined) => number | null>();
    for (const key of ["dependents", "downloads", "references"] as const) {
      rankers.set(
        key,
        makePercentileRanker(
          numbers(
            admitted.flatMap((r) => {
              const factor = breakdowns.get(r.repoId)?.factors.find((f) => f.key === key);
              return factor ? [factor.value] : [];
            }),
          ),
        ),
      );
    }
    scored = admitted.map((row) => {
      const facts = factsOf(row);
      const raw = breakdowns.get(row.repoId);
      if (!raw || raw.score === null) {
        return finish(row, facts, { score: null, coveredWeight: 0, missing: ["usage"], factors: [] });
      }
      const displays: Record<string, string> = {
        dependents: `${formatCount(row.dependents)} 个依赖`,
        downloads: `${formatCount(row.downloads)} 次/月`,
        references: `${formatCount(row.references)} 次引用`,
      };
      const withPct: FactorBreakdown = {
        ...applyDisplays(raw, displays),
        factors: raw.factors.map((f) => ({
          ...f,
          display: displays[f.key] ?? f.display,
          percentile: percentileOf(rankers.get(f.key)!, f.value) ?? f.percentile,
        })),
      };
      return finish(row, facts, withPct, raw.score);
    });
  } else if (board === "new") {
    const growthRanker = makePercentileRanker(
      numbers(admitted.map((r) => factsOf(r).score7)),
    );
    const learnRanker = makePercentileRanker(numbers(admitted.map((r) => r.learnScore)));
    const healthRanker = makePercentileRanker(numbers(admitted.map((r) => r.healthScore)));
    scored = admitted.map((row) => {
      const facts = factsOf(row);
      const growthPct = percentileOf(growthRanker, facts.score7);
      const breakdown = newBreakdown({
        growth: growthPct,
        learn: row.learnScore,
        health: row.healthScore,
      });
      const displays: Record<string, string> = {
        growth: formatStarsDelta(facts.delta7, facts.growth7),
        learn: row.learnScore === null ? "—" : `可学习性 ${Math.round(row.learnScore)}`,
        health: row.healthScore === null ? "—" : `健康度 ${Math.round(row.healthScore)}`,
      };
      const withPct: FactorBreakdown = {
        ...applyDisplays(breakdown, displays),
        factors: breakdown.factors.map((f) => ({
          ...f,
          display: displays[f.key] ?? f.display,
          percentile:
            f.key === "growth"
              ? (growthPct ?? f.percentile)
              : f.key === "learn"
                ? (percentileOf(learnRanker, row.learnScore) ?? f.percentile)
                : (percentileOf(healthRanker, row.healthScore) ?? f.percentile),
        })),
      };
      return finish(row, facts, withPct);
    });
  } else {
    // active
    const breakdowns = new Map<number, FactorBreakdown>();
    for (const row of admitted) {
      breakdowns.set(
        row.repoId,
        activeBreakdown({
          commits90d: row.commits90d,
          prs90d: row.prs90d,
          issues90d: row.issues90d,
          releases90d: row.releases90d,
        }),
      );
    }
    const rankers = new Map<string, (v: number | null | undefined) => number | null>();
    for (const key of ["commits", "prs", "issues", "releases"] as const) {
      rankers.set(
        key,
        makePercentileRanker(
          numbers(
            admitted.flatMap((r) => {
              const factor = breakdowns.get(r.repoId)?.factors.find((f) => f.key === key);
              return factor ? [factor.value] : [];
            }),
          ),
        ),
      );
    }
    scored = admitted.map((row) => {
      const facts = factsOf(row);
      const raw = breakdowns.get(row.repoId)!;
      const displays: Record<string, string> = {
        commits: `${formatCount(row.commits90d)} 次/90 天`,
        prs: `${formatCount(row.prs90d)} 个/90 天`,
        issues: `${formatCount(row.issues90d)} 个/90 天`,
        releases: `${formatCount(row.releases90d)} 个/90 天`,
      };
      const withPct: FactorBreakdown = {
        ...applyDisplays(raw, displays),
        factors: raw.factors.map((f) => ({
          ...f,
          display: displays[f.key] ?? f.display,
          percentile: percentileOf(rankers.get(f.key)!, f.value) ?? f.percentile,
        })),
      };
      return finish(row, facts, withPct);
    });
  }

  const ranked = scored
    .filter((s) => Number.isFinite(s.score))
    .sort((a, b) => b.score - a.score || b.row.stars - a.row.stars || a.row.fullName.localeCompare(b.row.fullName))
    .slice(0, limit);

  return {
    board,
    asOf,
    source: opts.source ?? "live",
    scoring: scoringFor(board),
    items: ranked.map((s) => toRankingItem(s.row, s.facts, s.score, s.why)),
  };
}

function toRankingItem(
  row: BoardRow,
  facts: GrowthFacts,
  score: number,
  why: RankingFactor[],
): RankingItem {
  return {
    repoId: row.repoId,
    fullName: row.fullName,
    description: row.description,
    primaryLanguage: row.primaryLanguage,
    archived: row.archived,
    tier: row.tier,
    stars: row.stars,
    forks: row.forks,
    openIssues: row.openIssues,
    starsDelta1d: facts.delta1,
    starsDelta7d: facts.delta7,
    starsDelta30d: facts.delta30,
    growth7d: facts.growth7,
    shrunk7d: facts.shrunk7,
    confidence: row.confidence,
    rankScore: score,
    healthScore: row.healthScore,
    learnScore: row.learnScore,
    runGrade: row.runGrade,
    categories: row.categories,
    series: row.series,
    why,
  };
}

/* ------------------------------ 数据库装载 ------------------------------ */

export type LoadBoardDataOptions = {
  repoIds?: number[];
  lang?: string | null;
  category?: string | null;
  now?: Date;
};

/** 从 DB 装载候选集；限流/分页由调用方（快照任务）决定。 */
export async function loadBoardData(db: Db, opts: LoadBoardDataOptions = {}): Promise<BoardRow[]> {
  const now = opts.now ?? new Date();

  const conds = [];
  if (opts.repoIds) {
    if (opts.repoIds.length === 0) return [];
    conds.push(inArray(repos.id, opts.repoIds));
  }
  if (opts.lang) {
    conds.push(sql`lower(${repos.primaryLanguage}) = lower(${opts.lang})`);
  }
  if (opts.category) {
    conds.push(sql`${repos.categories} @> ${JSON.stringify([opts.category])}::jsonb`);
  }

  const repoRows = await db
    .select()
    .from(repos)
    .where(conds.length > 0 ? and(...conds) : undefined);
  if (repoRows.length === 0) return [];

  const ids = repoRows.map((r) => r.id);
  const since90 = dayKey(addDays(now, -90));
  const since365 = addDays(now, -365);

  const metricRows = await db
    .select({
      repoId: metricsDaily.repoId,
      dt: metricsDaily.dt,
      stars: metricsDaily.stars,
      commits: metricsDaily.commits,
    })
    .from(metricsDaily)
    .where(and(inArray(metricsDaily.repoId, ids), gte(metricsDaily.dt, since90)));

  const releaseRows = await db
    .select({
      repoId: releasesTable.repoId,
      tag: releasesTable.tag,
      publishedAt: releasesTable.publishedAt,
      breaking: releasesTable.breaking,
      summary: releasesTable.summary,
    })
    .from(releasesTable)
    .where(
      and(
        inArray(releasesTable.repoId, ids),
        gte(releasesTable.publishedAt, new Date(`${dayKey(since365)}T00:00:00.000Z`)),
      ),
    );

  const scoreRows = await db
    .select({
      repoId: repoScores.repoId,
      kind: repoScores.kind,
      dims: repoScores.dims,
      weights: repoScores.weights,
      overall: repoScores.overall,
      coveredWeight: repoScores.coveredWeight,
      cohortPercentile: repoScores.cohortPercentile,
      version: repoScores.version,
      computedAt: repoScores.computedAt,
    })
    .from(repoScores)
    .where(inArray(repoScores.repoId, ids))
    .orderBy(desc(repoScores.version), desc(repoScores.computedAt));

  // most_used 的两个代理指标：表为空时返回 []，BoardRow 仍是 null（显示「—」）
  const dependentRows = await db
    .select({
      repoId: dependentsCountTable.repoId,
      count: dependentsCountTable.count,
      fetchedAt: dependentsCountTable.fetchedAt,
    })
    .from(dependentsCountTable)
    .where(inArray(dependentsCountTable.repoId, ids));

  const packageRows = await db
    .select({
      repoId: packageMetricsTable.repoId,
      downloads30d: packageMetricsTable.downloads30d,
    })
    .from(packageMetricsTable)
    .where(inArray(packageMetricsTable.repoId, ids));

  return buildBoardRows({
    now,
    repos: repoRows.map((r) => ({
      id: r.id,
      fullName: r.fullName,
      description: r.description,
      primaryLanguage: r.primaryLanguage,
      stars: r.stars,
      forks: r.forks,
      openIssues: r.openIssues,
      archived: r.archived,
      tier: r.tier,
      categories: r.categories,
      runGrade: r.runGrade,
      confidence: r.confidence,
      healthScore: r.healthScore,
      learnScore: r.learnScore,
      githubCreatedAt: r.githubCreatedAt,
    })),
    metrics: metricRows,
    releases: releaseRows,
    dependentsCounts: dependentRows,
    packageDownloads: packageRows,
    scores: scoreRows.map((s) => ({
      repoId: s.repoId,
      kind: s.kind,
      dims: s.dims as Record<string, number | null>,
      weights: s.weights as Record<string, number>,
      overall: s.overall,
      coveredWeight: s.coveredWeight,
      cohortPercentile: s.cohortPercentile,
      version: s.version,
      computedAt: s.computedAt,
    })),
  });
}

/* ------------------------------ 快照 ------------------------------ */

export type SnapshotOptions = ComputeBoardOptions & { dt?: string };

/**
 * 当日快照快路径：命中 ranking_snapshots 则直接用落盘的 score/rank/factors。
 * 未命中返回 null，由调用方回退 computeBoard。
 */
export async function readBoardSnapshot(
  db: Db,
  board: RankingBoard,
  opts: SnapshotOptions = {},
): Promise<RankingResponse | null> {
  const now = opts.now ?? new Date();
  const dt = opts.dt ?? dayKey(now);

  const snaps = await db
    .select()
    .from(rankingSnapshots)
    .where(and(eq(rankingSnapshots.board, board), eq(rankingSnapshots.dt, dt)))
    .orderBy(asc(rankingSnapshots.rank));
  if (snaps.length === 0) return null;

  const rows = await loadBoardData(db, {
    repoIds: snaps.map((s) => s.repoId),
    now,
  });
  const byId = new Map(rows.map((r) => [r.repoId, r]));
  const rule = BOARD_RULES[board];
  const minConfidence = Math.max(rule.minConfidence, opts.minConfidence ?? 0);
  const limit = Math.max(0, Math.min(opts.limit ?? 20, 100));

  const items: RankingItem[] = [];
  for (const snap of snaps) {
    const row = byId.get(snap.repoId);
    if (!row) continue;
    if (!languageMatches(row, opts.lang) || !categoryMatches(row, opts.category)) continue;
    if (
      !boardAccepts(board, {
        confidence: row.confidence,
        stars: row.stars,
        archived: row.archived,
        ageDays: row.ageDays,
      }) ||
      row.confidence === null ||
      row.confidence < minConfidence
    ) {
      continue;
    }
    items.push(
      toRankingItem(row, growthFacts(row), snap.score, snap.factors ?? []),
    );
    if (items.length >= limit) break;
  }

  return {
    board,
    asOf: `${dt}T00:00:00.000Z`,
    source: "snapshot",
    scoring: scoringFor(board),
    items,
  };
}

/**
 * 每小时重算的幂等写盘：同 (board, dt, repo) 更新 rank/score/factors；
 * 本轮被淘汰的旧行同时删除，避免快照越滚越大。
 */
export async function persistBoard(
  db: Db,
  board: RankingBoard,
  items: RankingItem[],
  dt: string,
): Promise<{ written: number; removed: number }> {
  const keep = items.map((it) => it.repoId);

  if (items.length === 0) {
    const removed = await db
      .delete(rankingSnapshots)
      .where(and(eq(rankingSnapshots.board, board), eq(rankingSnapshots.dt, dt)))
      .returning({ id: rankingSnapshots.id });
    return { written: 0, removed: removed.length };
  }

  const values = items.map((item, index) => ({
    board,
    dt,
    repoId: item.repoId,
    rank: index + 1,
    score: item.rankScore ?? 0,
    factors: item.why,
    scoringVersion: SCORING_META.version,
  }));

  await db
    .insert(rankingSnapshots)
    .values(values)
    .onConflictDoUpdate({
      target: [rankingSnapshots.board, rankingSnapshots.dt, rankingSnapshots.repoId],
      set: {
        rank: sql`excluded.rank`,
        score: sql`excluded.score`,
        factors: sql`excluded.factors`,
        scoringVersion: sql`excluded.scoring_version`,
      },
    });

  const removed = await db
    .delete(rankingSnapshots)
    .where(
      and(
        eq(rankingSnapshots.board, board),
        eq(rankingSnapshots.dt, dt),
        notInArray(rankingSnapshots.repoId, keep),
      ),
    )
    .returning({ id: rankingSnapshots.id });

  return { written: items.length, removed: removed.length };
}

/** 供 /meta 与重算任务使用：当日快照覆盖了哪些榜 */
export function boardsOf(): readonly RankingBoard[] {
  return RANKING_BOARDS;
}

export { BOARD_META };

/* ------------------------------ 每小时重算 ------------------------------ */

/**
 * 快照最多落 100 条（API 的 limit 上限）。
 *
 * 快路径按 rank 顺序读当日快照，因此只要写满 API 可能请求的额度，
 * 任何 `limit ≤ 100` 的请求都能命中快照，且条数与 live 一致。
 */
export const SNAPSHOT_BOARD_LIMIT = 100;

export interface RecomputeOptions {
  now?: Date;
  /** 覆盖写盘日（测试用）；默认取 now 的 UTC 日 */
  dt?: string;
  /** 榜单条数上限；默认且最大 100 */
  limit?: number;
}

export interface BoardRecomputeSummary {
  board: RankingBoard;
  /** 本轮准入后的条目数（空榜为 0，不是错误） */
  count: number;
  written: number;
  removed: number;
}

export interface RecomputeOutcome {
  dt: string;
  asOf: string;
  boards: BoardRecomputeSummary[];
  /** 单个 board 的失败；为空表示全部成功（含空榜） */
  failed: Array<{ board: RankingBoard; message: string }>;
  written: number;
  removed: number;
}

/**
 * 已知被注入的依赖（仅测试使用）：
 * 允许模拟「某一个榜 load 失败」，而无需构造会按表名随机抛错的 DB。
 */
export interface RecomputeDeps {
  load?: (db: Db, opts: LoadBoardDataOptions) => Promise<BoardRow[]>;
  compute?: typeof computeBoard;
  persist?: typeof persistBoard;
}

/**
 * 逐榜重算并写当日快照。
 *
 * - 单个 board 失败不会中断其它 board；全部跑完后若有失败，抛
 *   `RankingsRecomputeError`（含 partial outcome），由 runner 记 failed + DLQ。
 * - 空数据不是错误：该榜写空（persist 会删除当日淘汰行），仍算成功。
 * - 幂等：同一天重复跑走 `(board, dt, repo_id)` upsert，行数稳定。
 */
export async function recomputeAllBoards(
  db: Db,
  options: RecomputeOptions = {},
  deps: RecomputeDeps = {},
): Promise<RecomputeOutcome> {
  const now = options.now ?? new Date();
  const dt = options.dt ?? now.toISOString().slice(0, 10);
  const limit = Math.max(1, Math.min(options.limit ?? SNAPSHOT_BOARD_LIMIT, SNAPSHOT_BOARD_LIMIT));
  const load = deps.load ?? loadBoardData;
  const compute = deps.compute ?? computeBoard;
  const persist = deps.persist ?? persistBoard;

  const boards: BoardRecomputeSummary[] = [];
  const failed: RecomputeOutcome["failed"] = [];

  for (const board of RANKING_BOARDS) {
    try {
      const rows = await load(db, { now });
      const computed = compute(board, rows, {
        now,
        limit,
        asOf: `${dt}T00:00:00.000Z`,
        source: "live",
      });
      const result = await persist(db, board, computed.items, dt);
      boards.push({
        board,
        count: computed.items.length,
        written: result.written,
        removed: result.removed,
      });
    } catch (error) {
      failed.push({
        board,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const outcome: RecomputeOutcome = {
    dt,
    asOf: `${dt}T00:00:00.000Z`,
    boards,
    failed,
    written: boards.reduce((sum, b) => sum + b.written, 0),
    removed: boards.reduce((sum, b) => sum + b.removed, 0),
  };

  if (failed.length > 0) throw new RankingsRecomputeError(outcome);
  return outcome;
}

/** 重算失败：保留 partial outcome，失败 board 列表写进 message 供看板/DLQ 阅读。 */
export class RankingsRecomputeError extends Error {
  constructor(readonly outcome: RecomputeOutcome) {
    const total = outcome.boards.length + outcome.failed.length;
    const detail = outcome.failed.map((f) => `${f.board}: ${f.message}`).join("; ");
    super(`榜单重算失败（${outcome.failed.length}/${total}）：${detail}`);
    this.name = "RankingsRecomputeError";
  }
}
