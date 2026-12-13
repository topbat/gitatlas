/**
 * 关注页的数据归一（M1）：
 * GET /v1/repos/:owner/:repo 返回「仓库行 + 30 日 stars 序列 + health/learn 评分台账 + releases + why」。
 * 该端点不直接给 7 日增量 / 增长率 / 可信度，所以这里：
 * - 显式字段存在就用（契约若补齐，自动生效）；
 * - 否则由 30 日 stars 序列推算 7 日增量与裸相对增长率，并在 derived 上标记来源；
 * - 序列不够（少于 2 点 / 跨不满 7 天）一律 null，页面显示「—」，不补 0。
 *
 * 这里只做纯函数，不发请求，方便在 node:test 里直接断言。
 */

export type SeriesPoint = { dt: string; stars: number };

export type RepoDetailView = {
  fullName: string;
  description: string | null;
  primaryLanguage: string | null;
  stars: number | null;
  archived: boolean;
  /** 健康度 0–100（scores.health.overall），缺失 null */
  health: number | null;
  /** 可学习性 0–100（scores.learn.overall），缺失 null */
  learn: number | null;
  /** 可信度 C 0–1；详情端点当前不返回，未来补齐时自动展示 */
  confidence: number | null;
  /** 7 日 star 增量（可能为负） */
  delta7d: number | null;
  /** 裸相对增长率：0.075 = 7.5% */
  growth7d: number | null;
  /** 增量是否由日序列推算（而非后端显式字段） */
  derived: boolean;
  /** 序列最后一天（YYYY-MM-DD）；用于「数据截至」 */
  seriesEnd: string | null;
};

function rec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function normalizeSeries(raw: unknown): SeriesPoint[] {
  if (!Array.isArray(raw)) return [];
  const points: SeriesPoint[] = [];
  for (const item of raw) {
    const r = rec(item);
    if (!r) continue;
    const dt = str(r.dt);
    const stars = num(r.stars);
    if (!dt || stars === null) continue;
    if (Number.isNaN(Date.parse(dt))) continue;
    points.push({ dt, stars });
  }
  return points.sort((a, b) => Date.parse(a.dt) - Date.parse(b.dt));
}

/**
 * 由日序列推算「最近一点」相对 7 天前的增量。
 * 取 dt <= 最后一天 - 7d 的最后一个点作基准；没有这样的点就返回 null（数据不够 7 天）。
 */
export function derive7d(series: SeriesPoint[]): { delta7d: number | null; growth7d: number | null } {
  if (series.length < 2) return { delta7d: null, growth7d: null };
  const last = series[series.length - 1];
  const target = Date.parse(last.dt) - 7 * 86_400_000;
  let base: SeriesPoint | null = null;
  for (const p of series) {
    if (Date.parse(p.dt) <= target) base = p;
    else break;
  }
  if (!base) return { delta7d: null, growth7d: null };
  const delta = last.stars - base.stars;
  return { delta7d: delta, growth7d: base.stars > 0 ? delta / base.stars : null };
}

export function normalizeRepoDetail(raw: unknown): RepoDetailView | null {
  const r = rec(raw);
  if (!r) return null;
  const fullName = str(r.fullName) ?? str(r.full_name);
  if (!fullName) return null;

  const scores = rec(r.scores);
  const health = num(rec(scores?.health)?.overall) ?? num(r.healthScore) ?? num(r.health);
  const learn = num(rec(scores?.learn)?.overall) ?? num(r.learnScore) ?? num(r.learn);
  const confidence = num(r.confidence) ?? num(r.conf);
  const series = normalizeSeries(r.series ?? r.spark);
  const derivedWindow = derive7d(series);

  const explicitDelta = num(r.starsDelta7d ?? r.stars_delta_7d);
  const explicitGrowth = num(r.growth7d ?? r.growth_7d);
  /* 显式字段优先；缺口用日序列推算补上（推算不出就 null，页面显示「—」） */
  const delta7d = explicitDelta ?? derivedWindow.delta7d;
  const growth7d = explicitGrowth ?? derivedWindow.growth7d;

  return {
    fullName,
    description: str(r.description),
    primaryLanguage: str(r.primaryLanguage) ?? str(r.primary_language),
    stars: num(r.stars),
    archived: r.archived === true,
    health,
    learn,
    confidence,
    delta7d,
    growth7d,
    derived: explicitDelta === null && derivedWindow.delta7d !== null,
    seriesEnd: series.length > 0 ? series[series.length - 1].dt.slice(0, 10) : null,
  };
}
