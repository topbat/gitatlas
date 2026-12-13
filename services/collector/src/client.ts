/**
 * GitHubClient（docs/ARCHITECTURE.md §4.2–4.3、docs/RESEARCH.md §9.3–9.4）。
 *
 * - 元数据：REST `GET /repos/{o}/{r}`，upsert 到 repos（onConflictDoUpdate on github_id）；
 * - star 历史：`GET /repos/{o}/{r}/stargazers/history`（每页 ≤30 周、最多 100 页、新→旧，
 *   周聚合 + 7 天数组、days 从周日开始）→ 从最新往前累减出每日总量 → 日粒度写 metrics_daily；
 * - releases：`GET /repos/{o}/{r}/releases`，解析 tag/published_at/breaking；
 * - ETag 条件请求：304 不重新解析 body、不消耗真实配额（计入 quota.used 但标记 conditional）；
 * - 重试：429 / 5xx / 403(remaining=0) 指数退避，最多 3 次，可注入 sleep。
 */

import { eq, sql, type ExtractTablesWithRelations } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT, PgTable } from "drizzle-orm/pg-core";
import { metricsDaily, repos } from "@gitatlas/db";
import type { Transport, TransportResponse } from "./transport.js";
import { QuotaPool, type QuotaPoolOptions, type QuotaSnapshot } from "./quota.js";
import { etagCoordinates, type EtagStore } from "./etag.js";

/**
 * 驱动无关的 drizzle 句柄：生产用 createDb（postgres-js），测试用 createTestDb（PGlite）。
 * 两者都是绑定同一 schema 的 PgDatabase，insert/onConflictDoUpdate 调用按表参数精确类型化。
 */
export type CollectorDb = PgDatabase<
  PgQueryResultHKT,
  Record<string, PgTable>,
  ExtractTablesWithRelations<Record<string, PgTable>>
>;

const API_ROOT = "https://api.github.com";

/** handler 自己拼 URL 时复用同一根（不要在各处硬编码 api.github.com）。 */
export const GITHUB_API_ROOT = API_ROOT;

/** 非致命失败（HTTP 错误 / 非法 JSON）统一抛出。 */
export class GitHubApiError extends Error {
  constructor(
    readonly status: number | null,
    readonly url: string,
    readonly bodySnippet: string,
    message?: string,
  ) {
    super(message ?? `GitHub API ${status ?? "error"} on ${url}: ${bodySnippet}`);
    this.name = "GitHubApiError";
  }
}

export interface RetryOptions {
  /** 最多重试次数（不含首次请求），默认 3。 */
  maxRetries?: number;
  /** 指数退避基准毫秒，默认 500（第 n 次重试等待 base * 2^(n-1)）。 */
  baseDelayMs?: number;
  /** 默认真实 setTimeout；测试注入立即返回并记录延迟。 */
  sleep?: (ms: number) => Promise<void>;
}

export interface GitHubClientOptions {
  transport: Transport;
  /** drizzle 句柄（PGlite 测试库或 createDb 生产库）；不传则只读（listReleases）。 */
  db?: CollectorDb;
  quota?: QuotaPoolOptions;
  retry?: RetryOptions;
  /** 关闭 ETag 条件请求缓存（默认开启）。 */
  disableEtag?: boolean;
  /**
   * 跨进程 ETag 账本（github_etags）。不传则退化为内存缓存——
   * 单测/CLI 足够，常驻采集器必须注入，否则重启后首小时会浪费整池配额。
   */
  etagStore?: EtagStore;
}

/** 一次 JSON GET 的结果；`notModified` 表示「账本里有 etag、但本进程没有 body」。 */
export interface JsonResponse {
  status: number;
  data: unknown;
  headers: Record<string, string>;
  /** 304 且命中了内存/cache 数据（data 可继续使用） */
  fromCache: boolean;
  /** 304 但只有 etag、没有 body：调用方应跳过写入，而不是重新解析空 body */
  notModified: boolean;
}

interface EtagEntry {
  etag: string;
  /** 缓存解析后的 JSON，304 命中时直接返回，不再解析 body。 */
  data: unknown;
  /** 缓存响应头（含 Link 翻页头）；304 命中时用它继续翻页。 */
  headers: Record<string, string>;
}

export interface QuotaAware {
  quota: QuotaSnapshot;
}

// ---------------------------------------------------------------------------
// GitHub 原始 payload 类型（只取需要的字段）
// ---------------------------------------------------------------------------

export interface RawRepo {
  id: number;
  full_name?: string;
  description?: string | null;
  language?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  archived?: boolean;
  license?: { spdx_id?: string | null } | null;
  topics?: string[];
  default_branch?: string;
  pushed_at?: string | null;
}

export interface RawRelease {
  tag_name?: string;
  name?: string | null;
  published_at?: string | null;
  prerelease?: boolean;
  draft?: boolean;
  body?: string | null;
}

export interface ParsedRelease {
  tag: string;
  name: string | null;
  publishedAt: string | null;
  prerelease: boolean;
  /** body 含 BREAKING CHANGE，或 tag 为 major 发布（v{n}.0.0）。 */
  breaking: boolean;
}

/**
 * stargazers/history 单条周记录（docs/RESEARCH.md §9.3）：
 * `week_start` 为该周周日（UTC），`days` 从周日开始、按时间升序；
 * 当周未过完时 `days` 短于 7（部分周）。
 */
export interface RawStarWeek {
  week_start?: string;
  days?: unknown;
  stars_added?: number;
}

export interface StarHistoryBackfillResult {
  repoId: number;
  fullName: string;
  pagesFetched: number;
  daysUpserted: number;
  window: { from: string | null; to: string | null };
  /** 全部周累减完后的残余总量（应接近仓库创建初期的 star 数）。 */
  residualStars: number;
  /** 首页即 304（账本命中、本进程无 body）：本轮没有任何写入 */
  notModified: boolean;
}

const MAX_STAR_HISTORY_PAGES = 100; // docs/RESEARCH.md §9.3：page ≤ 100
const METRICS_INSERT_CHUNK = 500; // 防 postgres 参数上限

export class GitHubClient {
  readonly quotaPool: QuotaPool;
  private readonly transport: Transport;
  private readonly db: CollectorDb | undefined;
  private readonly retry: Required<Pick<RetryOptions, "maxRetries" | "baseDelayMs">> & {
    sleep: (ms: number) => Promise<void>;
  };
  private readonly etags = new Map<string, EtagEntry>();
  private readonly etagEnabled: boolean;
  private readonly etagStore: EtagStore | undefined;

  constructor(options: GitHubClientOptions) {
    this.transport = options.transport;
    this.db = options.db;
    this.quotaPool = new QuotaPool(options.quota);
    this.retry = {
      maxRetries: options.retry?.maxRetries ?? 3,
      baseDelayMs: options.retry?.baseDelayMs ?? 500,
      sleep: options.retry?.sleep ?? defaultSleep,
    };
    this.etagEnabled = !options.disableEtag;
    this.etagStore = options.etagStore;
  }

  /** 配额快照（docs/ARCHITECTURE.md §4.3 配额池观测）。 */
  get quota(): QuotaSnapshot {
    return this.quotaPool.snapshot();
  }

  /** 落库前置检查：db 缺失时给出明确错误。 */
  private requireDb(): CollectorDb {
    if (!this.db) {
      throw new GitHubApiError(null, "local", "缺少 db", "GitHubClientOptions.db 未注入，无法落库");
    }
    return this.db;
  }

  // ---------------------------------------------------------------------------
  // 请求管线：配额等待 → ETag 条件头 → 重试/退避 → 配额回写
  // ---------------------------------------------------------------------------

  private async requestRaw(
    url: string,
    extraHeaders: Record<string, string> = {},
  ): Promise<TransportResponse> {
    let attempt = 0;
    for (;;) {
      await this.quotaPool.waitForReset();
      const res = await this.transport.get(url, extraHeaders);
      this.quotaPool.updateFromResponse(res.status, res.headers);

      const retryAfterMs = retryAfterDelayMs(res.headers);
      if (attempt >= this.retry.maxRetries || !isRetryable(res.status, res.headers)) {
        return res;
      }
      attempt += 1;
      // 优先 Retry-After，否则指数退避。
      await this.retry.sleep(retryAfterMs ?? this.retry.baseDelayMs * 2 ** (attempt - 1));
    }
  }

  /**
   * GET 并解析 JSON，带 ETag 条件请求：
   * - 命中 304 且本进程有解析后的数据 → 直接返回缓存（不解析空 body）；
   * - 命中 304 但只有 DB 账本里的 etag（进程刚重启）→ `notModified=true`，
   *   调用方跳过写入即可，绝不把空 body 当 JSON 解析；
   * - 200 → 解析并缓存，同时把 etag 落 `github_etags`（若注入了 etagStore）。
   *
   * `force` 用于「账本说有缓存、但本地没有数据也没法跳过」的场景（如仓库从没入库）。
   */
  async requestJson(url: string, options: { force?: boolean } = {}): Promise<JsonResponse> {
    const memory = this.etagEnabled ? this.etags.get(url) : undefined;
    const coords = this.etagEnabled && this.etagStore ? etagCoordinates(url) : null;
    const stored =
      !options.force && !memory && coords && this.etagStore
        ? await this.etagStore.get(coords.repoFullName, coords.resource)
        : null;
    const cachedEtag = memory?.etag ?? stored?.etag;

    const conditionalHeaders: Record<string, string> =
      cachedEtag && !options.force ? { "if-none-match": cachedEtag } : {};
    const res = await this.requestRaw(url, conditionalHeaders);

    if (res.status === 304 && (memory || stored)) {
      // 翻页头取自内存缓存，304 响应头（配额等权威值）覆盖其上
      return {
        status: 304,
        data: memory ? memory.data : null,
        headers: { ...(memory?.headers ?? {}), ...res.headers },
        fromCache: true,
        notModified: !memory,
      };
    }
    if (res.status === 304) {
      // 304 但没有对应缓存：条件头不可能来自我们，说明上游/账本状态不一致。
      // 直接报错而不是解析空 body，避免把「协议异常」伪装成 parse_error。
      throw new GitHubApiError(304, url, "", "收到 304 但没有缓存 body（ETag 账本与请求不一致）");
    }

    let data: unknown;
    try {
      data = JSON.parse(res.body);
    } catch {
      throw new GitHubApiError(res.status, url, snippet(res.body), "响应不是合法 JSON");
    }
    const etag = res.headers["etag"];
    if (this.etagEnabled && etag) {
      this.etags.set(url, { etag, data, headers: res.headers });
      if (coords && this.etagStore) {
        await this.etagStore.put({
          repoFullName: coords.repoFullName,
          resource: coords.resource,
          etag,
          lastModified: res.headers["last-modified"] ?? null,
        });
      }
    }
    return { status: res.status, data, headers: res.headers, fromCache: false, notModified: false };
  }

  private nextLinkUrl(headers: Record<string, string>): string | null {
    const link = headers["link"];
    if (!link) return null;
    const match = /<([^>]+)>;\s*rel="next"/.exec(link);
    return match ? match[1] : null;
  }

  // ---------------------------------------------------------------------------
  // 业务方法
  // ---------------------------------------------------------------------------

  /** 仓库元数据 → upsert repos（冲突键 github_id，docs/ARCHITECTURE.md §4.2 条件请求轮询）。 */
  async getRepoMeta(owner: string, repo: string) {
    const url = `${API_ROOT}/repos/${owner}/${repo}`;
    let res = await this.requestJson(url);
    if (res.notModified) {
      // 进程重启后的第一次条件请求：账本命中 304 但没有 body。
      // 主档已在库里就直接复用（这正是 304 想表达的事实）；否则强制拉一次。
      const [existing] = await this.requireDb()
        .select()
        .from(repos)
        .where(eq(repos.fullName, `${owner}/${repo}`))
        .limit(1);
      if (existing) return existing;
      res = await this.requestJson(url, { force: true });
    }
    const raw = assertRawRepo(res.data, `${owner}/${repo}`);
    const db = this.requireDb();

    const [row] = await db
      .insert(repos)
      .values({
        githubId: raw.id,
        fullName: raw.full_name ?? `${owner}/${repo}`,
        description: raw.description ?? null,
        primaryLanguage: raw.language ?? null,
        stars: raw.stargazers_count ?? 0,
        forks: raw.forks_count ?? 0,
        openIssues: raw.open_issues_count ?? 0,
        archived: raw.archived ?? false,
        licenseSpdx: raw.license?.spdx_id ?? null,
        topics: raw.topics ?? [],
        defaultBranch: raw.default_branch ?? "main",
        pushedAt: raw.pushed_at ? new Date(raw.pushed_at) : null,
      })
      .onConflictDoUpdate({
        target: repos.githubId,
        set: {
          fullName: sql`excluded.full_name`,
          description: sql`excluded.description`,
          primaryLanguage: sql`excluded.primary_language`,
          stars: sql`excluded.stars`,
          forks: sql`excluded.forks`,
          openIssues: sql`excluded.open_issues`,
          archived: sql`excluded.archived`,
          licenseSpdx: sql`excluded.license_spdx`,
          topics: sql`excluded.topics`,
          defaultBranch: sql`excluded.default_branch`,
          pushedAt: sql`excluded.pushed_at`,
        },
      })
      .returning();
    return row;
  }

  /**
   * star 历史回填（docs/RESEARCH.md §9.4）：
   * 1. `GET /repos` 取当前总量并确保 repos 行存在；
   * 2. `stargazers/history` 按 Link 头翻页（新→旧，每页 ≤30 周、最多 100 页）；
   * 3. 每周从周日开始按 `days` 从最新往前累减出每日 stars 总量；
   * 4. 日粒度 upsert metrics_daily（source = "stargazers_history"）。
   */
  async backfillStarHistory(
    owner: string,
    repo: string,
    options: { perPage?: number; maxPages?: number } = {},
  ): Promise<StarHistoryBackfillResult> {
    const meta = await this.getRepoMeta(owner, repo);
    const perPage = clamp(options.perPage ?? 30, 1, 30);
    const maxPages = clamp(options.maxPages ?? MAX_STAR_HISTORY_PAGES, 1, MAX_STAR_HISTORY_PAGES);
    this.requireDb(); // 提前失败，避免拉完数据才发现无处可写

    let running = meta.stars;
    let url: string | null =
      `${API_ROOT}/repos/${owner}/${repo}/stargazers/history?per_page=${perPage}&page=1`;
    let pages = 0;
    let notModified = false;
    const rows: { dt: string; stars: number }[] = [];

    while (url && pages < maxPages) {
      const page = await this.requestJson(url);
      if (page.notModified) {
        // 首页即「内容未变」且没有 body：跳过本轮，不猜任何数字。
        notModified = true;
        break;
      }
      const weeks = assertStarWeeks(page.data, url);
      for (const week of weeks) {
        const days = week.days;
        // 周内从最新日往前累减：day(i) 总量 = running - sum(days[i+1..])
        let suffix = 0;
        const weekRows: { dt: string; stars: number }[] = [];
        for (let i = days.length - 1; i >= 0; i -= 1) {
          weekRows.unshift({ dt: addDaysUtc(week.weekStart, i), stars: running - suffix });
          suffix += days[i];
        }
        running -= suffix;
        rows.push(...weekRows);
      }
      pages += 1;
      url = this.nextLinkUrl(page.headers);
    }

    await upsertMetricsDaily(this.requireDb(), meta.id, rows, "stargazers_history");

    const dts = rows.map((r) => r.dt);
    return {
      repoId: meta.id,
      fullName: meta.fullName,
      pagesFetched: pages,
      daysUpserted: rows.length,
      window: {
        from: dts.length ? dts.reduce((a, b) => (a < b ? a : b)) : null,
        to: dts.length ? dts.reduce((a, b) => (a > b ? a : b)) : null,
      },
      residualStars: running,
      notModified,
    };
  }

  /**
   * Releases 列表。`since` 按 `published_at` 客户端侧过滤（GitHub 该端点无 since 参数）。
   * breaking 判定：body 含 BREAKING CHANGE / BREAKING-CHANGE，或 tag 是 major 发布（v{n}.0.0）。
   */
  async listReleases(
    owner: string,
    repo: string,
    options: { since?: string | Date; perPage?: number } = {},
  ): Promise<ParsedRelease[]> {
    const perPage = clamp(options.perPage ?? 100, 1, 100);
    const res = await this.requestJson(
      `${API_ROOT}/repos/${owner}/${repo}/releases?per_page=${perPage}`,
    );
    // 304：内容未变。返回空数组让调用方按「本轮无新增」处理；
    // 真正的「确实没有 release」也会是空数组，但那种情况不会伴随 etagHit。
    if (res.notModified) return [];
    const data = res.data;
    if (!Array.isArray(data)) {
      throw new GitHubApiError(200, "releases", snippet(String(data)), "releases 响应不是数组");
    }
    const sinceMs = options.since ? new Date(options.since).getTime() : null;

    const releases: ParsedRelease[] = [];
    for (const item of data as RawRelease[]) {
      const tag = item.tag_name;
      if (!tag) continue;
      const publishedAt = item.published_at ?? null;
      if (sinceMs !== null) {
        if (!publishedAt || new Date(publishedAt).getTime() < sinceMs) continue;
      }
      releases.push({
        tag,
        name: item.name ?? null,
        publishedAt,
        prerelease: item.prerelease ?? false,
        breaking: isBreaking(item),
      });
    }
    return releases;
  }
}

// ---------------------------------------------------------------------------
// 工具函数
// ---------------------------------------------------------------------------

function isRetryable(status: number, headers: Record<string, string>): boolean {
  if (status === 429 || status >= 500) return true;
  // 触发主限额时 GitHub 用 403（remaining=0），与真正的权限 403 区分。
  if (status === 403 && headers["x-ratelimit-remaining"] === "0") return true;
  return false;
}

function retryAfterDelayMs(headers: Record<string, string>): number | null {
  const value = headers["retry-after"];
  if (value === undefined) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
}

function snippet(body: string): string {
  return body.length > 200 ? `${body.slice(0, 200)}…` : body;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(Math.round(n), min), max);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assertRawRepo(data: unknown, label: string): RawRepo {
  if (typeof data !== "object" || data === null || typeof (data as RawRepo).id !== "number") {
    throw new GitHubApiError(200, `/repos/${label}`, snippet(JSON.stringify(data)), "仓库响应缺少 id");
  }
  return data as RawRepo;
}

function assertStarWeeks(data: unknown, url: string) {
  if (!Array.isArray(data)) {
    throw new GitHubApiError(200, url, snippet(JSON.stringify(data)), "stargazers/history 响应不是数组");
  }
  return (data as RawStarWeek[]).map((entry, index) => {
    const weekStart = entry.week_start;
    if (typeof weekStart !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) {
      throw new GitHubApiError(200, url, `week[${index}]`, "week_start 必须是 YYYY-MM-DD（周日）");
    }
    const days = entry.days;
    if (
      !Array.isArray(days) ||
      days.length === 0 ||
      days.length > 7 ||
      days.some((d) => typeof d !== "number" || !Number.isFinite(d) || d < 0)
    ) {
      throw new GitHubApiError(200, url, `week[${index}]`, "days 必须是 1..7 个非负数字（从周日开始）");
    }
    return { weekStart, days: days as number[] };
  });
}

/** weekStart 的第 i 天（UTC，不涉及时区换算）。 */
function addDaysUtc(weekStart: string, i: number): string {
  const date = new Date(`${weekStart}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + i);
  return date.toISOString().slice(0, 10);
}

function isBreaking(release: RawRelease): boolean {
  if (release.body && /breaking[ -]changes?/i.test(release.body)) return true;
  // v{n}.0.0 形态的 tag 视为 major 发布。
  return /^v?\d+\.0\.0($|-)/.test(release.tag_name ?? "");
}

async function upsertMetricsDaily(
  db: CollectorDb,
  repoId: number,
  rows: { dt: string; stars: number }[],
  source: string,
): Promise<void> {
  for (let i = 0; i < rows.length; i += METRICS_INSERT_CHUNK) {
    const chunk = rows.slice(i, i + METRICS_INSERT_CHUNK).map((r) => ({
      repoId,
      dt: r.dt,
      stars: r.stars,
      source,
    }));
    if (chunk.length === 0) continue;
    await db
      .insert(metricsDaily)
      .values(chunk)
      .onConflictDoUpdate({
        target: [metricsDaily.repoId, metricsDaily.dt],
        set: { stars: sql`excluded.stars`, source: sql`excluded.source` },
      });
  }
}
