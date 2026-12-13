/**
 * 榜单契约（M1 前端侧）：与 packages/shared/src/ranking.ts 的
 * RankingResponse / RankingItem 对齐，并补充 URL 筛选与容错归一化。
 *
 * 为什么在 web 内再声明一次类型：apps/web 不依赖 @gitatlas/shared
 * （避免为共享类型引入构建产物的运行期依赖）；字段名、可空性与契约逐项一致。
 *
 * 三条硬规则：
 * 1. 排序只用 rankScore（收缩增长率 × C），不按绝对增量排序；
 * 2. 展示百分比用 growth7d（裸相对增长率），与排序分显式区分；
 * 3. 缺失维度显示「—」，不合成、不补 0。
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

export type SeriesPoint = { dt: string; stars: number };

export type RankingFactor = {
  key: string;
  label: string;
  /** 人类可读值，如 "+6.9k（+7.5%）" */
  value: string;
  /** 同类百分位 P0–P100 */
  percentile: number;
};

export type RankingItem = {
  repoId: number;
  fullName: string;
  description: string | null;
  primaryLanguage: string | null;
  archived: boolean;
  tier: "A" | "B" | "C";
  stars: number;
  forks: number;
  openIssues: number;
  /** 契约是 int；后端尚未提供增量时为 null → UI 显示「—」 */
  starsDelta7d: number | null;
  starsDelta30d: number | null;
  /** 展示用裸相对增长率：0.075 = 7.5% */
  growth7d: number | null;
  shrunk7d: number | null;
  confidence: number | null;
  rankScore: number | null;
  healthScore: number | null;
  learnScore: number | null;
  runGrade: "A" | "B" | "C" | "D" | null;
  categories: string[];
  series: SeriesPoint[];
  why: RankingFactor[];
};

export type ScoringMeta = {
  version: string;
  k: number;
  alpha: number;
  formula: string;
};

export type RankingResponse = {
  board: RankingBoard;
  asOf: string;
  /** 后端若显式标注 live / demo；前端只在请求成功解析到条目时算 live */
  source?: string;
  scoring?: ScoringMeta;
  items: RankingItem[];
};

export type BoardFilters = {
  lang: string | null;
  category: string | null;
  /** 仅看高可信（C ≥ 0.8） */
  conf: boolean;
};

export const CONF_THRESHOLD = 0.8;

export const BOARD_META: Record<
  RankingBoard,
  { label: string; hint: string; desc: string; formula: string }
> = {
  trending_d1: {
    label: "今日热门",
    hint: "24h 窗口",
    desc: "0.5×增长百分位 + 0.2×commit 活跃 + 0.15×release 活跃 + 0.15×社区活跃；每小时重算，排除归档。",
    formula: "0.5×growth_pct + 0.2×commit + 0.15×release + 0.15×community",
  },
  trending_d7: {
    label: "7 日最快增长",
    hint: "7d 窗口",
    desc: "0.5×7 日增长百分位 + 0.2×commit + 0.15×release + 0.15×社区；排除归档与创建 < 7 天。",
    formula: "0.5×growth7d_pct + 0.2×commit + 0.15×release + 0.15×community",
  },
  fastest: {
    label: "增长最快（30d）",
    hint: "30d 窗口",
    desc: "30 天 rank_score 增长；要求 star ≥ 500、C ≥ 0.5，排除归档。",
    formula: "ΔS30 / (S(t-30) + 500)^0.6 × C",
  },
  most_used: {
    label: "使用最广",
    hint: "生态使用度",
    desc: "usage_score：包下载量 + dependents + 生态引用等代理指标（≥2 个可用），缺失项按剩余权重归一。",
    formula: "Σ wᵢ × percentile(log1p(xᵢ))",
  },
  new: {
    label: "新项目",
    hint: "创建 ≤ 180 天",
    desc: "0.4×增长 + 0.3×可学习性 + 0.3×健康；创建 ≤ 180 天、star ≥ 100，排除归档。",
    formula: "0.4×growth + 0.3×learnability + 0.3×health",
  },
  active: {
    label: "最活跃",
    hint: "90d 加权",
    desc: "commit + PR + issue + release 的 90 天加权；排除归档。",
    formula: "w_commit×commit + w_pr×pr + w_issue×issue + w_release×release",
  },
};

export const SCORING_META: ScoringMeta = {
  version: "rank/v1",
  k: 500,
  alpha: 0.6,
  formula: "rank_score = ΔS7 / (S(t-7) + 500)^0.6 × C",
};

export function isRankingBoard(value: string | undefined | null): value is RankingBoard {
  return !!value && (RANKING_BOARDS as readonly string[]).includes(value);
}

/* ------------------------------ URL 筛选 ------------------------------ */

type RawParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  return trimmed ? trimmed : null;
}

/** 解析 ?lang=&category=&conf=（兼容原型旧参数 cat） */
export function parseBoardFilters(params: RawParams): BoardFilters {
  const lang = first(params.lang);
  const category = first(params.category) ?? first(params.cat);
  const confRaw = first(params.conf);
  const conf = confRaw === "1" || confRaw?.toLowerCase() === "true";
  return { lang, category, conf };
}

export function filterRankingItems(items: RankingItem[], filters: BoardFilters): RankingItem[] {
  return items.filter((item) => {
    if (filters.lang) {
      if ((item.primaryLanguage ?? "").toLowerCase() !== filters.lang.toLowerCase()) return false;
    }
    if (filters.category) {
      const want = filters.category.toLowerCase();
      if (!item.categories.some((c) => c.toLowerCase() === want)) return false;
    }
    if (filters.conf) {
      if (item.confidence === null || item.confidence < CONF_THRESHOLD) return false;
    }
    return true;
  });
}

/** 生成榜单链接（只保留非默认参数，顺序稳定，便于分享与缓存） */
export function boardHref(board: RankingBoard, filters: Partial<BoardFilters> = {}): string {
  const qs = new URLSearchParams();
  if (filters.lang) qs.set("lang", filters.lang);
  if (filters.category) qs.set("category", filters.category);
  if (filters.conf) qs.set("conf", "1");
  const s = qs.toString();
  return `/trending/${board}${s ? `?${s}` : ""}`;
}

/** 点击 chip：已选中则取消，否则替换该维度（其余筛选保留） */
export function toggleFilterHref(
  board: RankingBoard,
  filters: BoardFilters,
  key: "lang" | "category",
  value: string,
): string {
  const next: BoardFilters = { ...filters };
  next[key] = filters[key] === value ? null : value;
  return boardHref(board, next);
}

export function toggleConfHref(board: RankingBoard, filters: BoardFilters): string {
  return boardHref(board, { ...filters, conf: !filters.conf });
}

/* ------------------------------ 容错归一化 ------------------------------ */

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function int(v: unknown): number | null {
  const n = num(v);
  return n === null ? null : Math.trunc(n);
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

function normalizeSeries(raw: unknown): SeriesPoint[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((p) => {
      const r = asRecord(p);
      if (!r) return null;
      const stars = num(r.stars);
      const dt = str(r.dt) ?? str(r.date) ?? str(r.t);
      if (stars === null || !dt) return null;
      return { dt, stars };
    })
    .filter((p): p is SeriesPoint => p !== null);
}

function normalizeWhy(raw: unknown): RankingFactor[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((f) => {
      const r = asRecord(f);
      if (!r) return null;
      const label = str(r.label) ?? str(r.k) ?? str(r.name);
      const value = str(r.value) ?? str(r.v);
      if (!label || !value) return null;
      const pct = num(r.percentile) ?? num(r.pct) ?? null;
      return {
        key: str(r.key) ?? label,
        label,
        value,
        percentile: pct === null ? 0 : Math.max(0, Math.min(100, pct)),
      };
    })
    .filter((f): f is RankingFactor => f !== null);
}

function normalizeItem(raw: unknown, index: number): RankingItem | null {
  const r = asRecord(raw);
  if (!r) return null;
  const fullName = str(r.fullName) ?? str(r.full_name);
  if (!fullName) return null;
  const tierRaw = str(r.tier);
  const tier: RankingItem["tier"] = tierRaw === "A" || tierRaw === "B" || tierRaw === "C" ? tierRaw : "C";
  const runRaw = str(r.runGrade) ?? str(r.run_grade) ?? str(r.run);
  const runGrade: RankingItem["runGrade"] =
    runRaw === "A" || runRaw === "B" || runRaw === "C" || runRaw === "D" ? runRaw : null;
  const categoriesRaw = r.categories ?? r.cats;
  const categories = Array.isArray(categoriesRaw)
    ? categoriesRaw.filter((c): c is string => typeof c === "string")
    : [];

  return {
    repoId: int(r.repoId ?? r.repo_id ?? r.id) ?? index + 1,
    fullName,
    description: str(r.description),
    primaryLanguage: str(r.primaryLanguage) ?? str(r.primary_language) ?? str(r.lang),
    archived: r.archived === true,
    tier,
    stars: int(r.stars) ?? 0,
    forks: int(r.forks) ?? 0,
    openIssues: int(r.openIssues ?? r.open_issues) ?? 0,
    starsDelta7d: int(r.starsDelta7d ?? r.stars_delta_7d ?? r.d7),
    starsDelta30d: int(r.starsDelta30d ?? r.stars_delta_30d ?? r.d30),
    growth7d: num(r.growth7d ?? r.growth_7d),
    shrunk7d: num(r.shrunk7d ?? r.shrunk_7d),
    confidence: num(r.confidence ?? r.conf),
    rankScore: num(r.rankScore ?? r.rank_score),
    healthScore: num(r.healthScore ?? r.health_score ?? r.health),
    learnScore: num(r.learnScore ?? r.learn_score ?? r.learn),
    runGrade,
    categories,
    series: normalizeSeries(r.series ?? r.spark),
    why: normalizeWhy(r.why),
  };
}

/**
 * 把后端响应归一化成 RankingResponse；形状不可用（没有 items 或全被过滤）返回 null，
 * 由调用方决定是否用演示数据兜底。
 */
export function normalizeRankingResponse(raw: unknown, board: RankingBoard): RankingResponse | null {
  const root = asRecord(raw);
  const arr = Array.isArray(raw) ? raw : Array.isArray(root?.items) ? (root?.items as unknown[]) : null;
  if (!arr) return null;
  /*
   * 200 + 空数组是**有效结果**（该榜无符合准入的仓库，或数据源尚未接入），
   * 不能当成"接口不可用"回落到演示数据——否则用户会看到不存在的仓库被标成"演示数据"上榜。
   * 只有请求失败 / 形状不合契约才回落。
   */
  if (arr.length === 0) {
    return {
      board,
      asOf: str(root?.asOf) ?? str(root?.as_of) ?? new Date().toISOString(),
      source: str(root?.source) ?? undefined,
      scoring: normalizeScoring(root?.scoring),
      items: [],
    };
  }
  const items = arr
    .map((item, i) => normalizeItem(item, i))
    .filter((item): item is RankingItem => item !== null);
  if (items.length === 0) return null;

  /*
   * 契约兼容性检查：旧版 /v1/rankings 只返回仓库行（无 series / why / 增量 / 可信度）。
   * 这种响应能解析出条目，但没有 M1 榜单需要的指标；视作「接口未就绪」，
   * 由调用方降级到演示数据并标注，而不是渲染一屏「—」。
   */
  const hasRankingMetrics = items.some(
    (i) => i.series.length > 0 || i.starsDelta7d !== null || i.confidence !== null || i.rankScore !== null || i.why.length > 0,
  );
  if (!hasRankingMetrics) return null;

  return {
    board,
    asOf: str(root?.asOf) ?? str(root?.as_of) ?? new Date().toISOString(),
    source: str(root?.source) ?? undefined,
    /*
     * 口径元信息必须透传后端的 scoring：六个榜的公式并不相同（趋势榜是百分位复合分，
     * 增长最快榜才是收缩增长率 × C）。此处若回填本地常量，页面就会把口径写错。
     */
    scoring: normalizeScoring(root?.scoring),
    items,
  };
}

function normalizeScoring(raw: unknown): ScoringMeta {
  const r = asRecord(raw);
  const version = str(r?.version);
  const formula = str(r?.formula);
  const k = num(r?.k);
  const alpha = num(r?.alpha);
  return {
    version: version ?? SCORING_META.version,
    k: k ?? SCORING_META.k,
    alpha: alpha ?? SCORING_META.alpha,
    formula: formula ?? SCORING_META.formula,
  };
}

/** 新上榜 / movers 用：按 rankScore 降序，缺失的排在最后（不参与 TOP 假排序） */
export function sortByRankScore(items: RankingItem[]): RankingItem[] {
  return [...items].sort((a, b) => {
    if (a.rankScore === null && b.rankScore === null) return 0;
    if (a.rankScore === null) return 1;
    if (b.rankScore === null) return -1;
    return b.rankScore - a.rankScore;
  });
}

/** 数据可用语言 / 分类（用于筛选 chips，按出现次数降序） */
export function facetValues(items: RankingItem[]): { languages: string[]; categories: string[] } {
  const langs = new Map<string, number>();
  const cats = new Map<string, number>();
  for (const item of items) {
    if (item.primaryLanguage) langs.set(item.primaryLanguage, (langs.get(item.primaryLanguage) ?? 0) + 1);
    for (const c of item.categories) cats.set(c, (cats.get(c) ?? 0) + 1);
  }
  const order = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  return { languages: order(langs), categories: order(cats) };
}
