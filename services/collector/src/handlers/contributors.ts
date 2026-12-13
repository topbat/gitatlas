/**
 * contributors：贡献者清单 + 按周窗口的贡献者聚合（PRODUCT-PLAN-v2 §9.1）。
 *
 * 数据源：REST `GET /repos/:owner/:repo/contributors?per_page=100&anon=1`
 * - 复用 `GitHubClient` 的身份、ETag 与配额池（304 不重新写库）；
 * - `anon=1` 时匿名贡献者只有 name/email，用 `anon:<email|name>` 做稳定主键，
 *   两者都没有就跳过（无法幂等去重，写入会制造重复行）。
 *
 * 写入：
 * - `contributors`：以 (repo_id, login) upsert，commits 取 `contributions`；
 * - `contributor_stats`：窗口 = 本周一 UTC，口径见 docs/METRICS.md §5：
 *   commits90d 取 metrics_daily 汇总；top1_share / bus_factor 用 contributions 排序
 *   （bus factor = 累计占比首次达到 50% 的人数）；active90d 只在有 last_commit_at
 *   时才有意义（REST 该端点不提供提交时间，GraphQL 才有）。
 *
 * 无数据一律 null，不写 0；分页达到上限时按已取页入库并在 details 标 partial。
 */

import { and, eq, gte, sql } from "drizzle-orm";
import { contributorStats, contributors, metricsDaily } from "@gitatlas/db";
import { GITHUB_API_ROOT, GitHubApiError } from "../client.js";
import type { TaskContext, TaskHandlerResult } from "../task-types.js";
import { nextLink, utcDay } from "./support.js";

interface RawContributor {
  login?: string | null;
  avatar_url?: string | null;
  contributions?: number | null;
  name?: string | null;
  email?: string | null;
  type?: string | null;
}

const PER_PAGE = 100;
const DEFAULT_MAX_PAGES = 5; // 500 名贡献者；超过视为 partial，不假装是全量
const INSERT_CHUNK = 200;
const STATS_WINDOW_DAYS = 90;

export interface ContributorsHandlerDeps {
  /** 翻页上限，测试可压低以覆盖 partial 分支 */
  maxPages?: number;
}

export function makeContributorsHandler(deps: ContributorsHandlerDeps = {}) {
  const maxPages = Math.max(1, deps.maxPages ?? DEFAULT_MAX_PAGES);

  return async (ctx: TaskContext): Promise<TaskHandlerResult> => {
    const repo = ctx.repo;
    if (!repo) throw new Error("contributors 需要仓库上下文");

    const url =
      `${GITHUB_API_ROOT}/repos/${repo.owner}/${repo.name}/contributors` +
      `?per_page=${PER_PAGE}&anon=1`;

    // 自己翻页而不是用 support.paginate：需要看到 404（空仓库）这个状态，
    // paginate 只会在解析阶段抛「期望数组响应」，handler 无法区分无贡献者与协议错误。
    const items: RawContributor[] = [];
    let pages = 0;
    let notModified = false;
    let current: string | null = url;
    while (current && pages < maxPages) {
      if (ctx.signal.aborted) break;
      const res = await ctx.client.requestJson(current);
      if (res.notModified) {
        notModified = true;
        break;
      }
      if (res.status === 404) {
        return {
          skipped: true,
          reason: "GitHub 返回 404：空仓库或没有贡献者",
          written: 0,
          details: { status: "skipped", reason: "not_found" },
        };
      }
      if (res.status !== 200) {
        throw new GitHubApiError(
          res.status,
          current,
          JSON.stringify(res.data).slice(0, 200),
          `contributors 返回 ${res.status}`,
        );
      }
      if (!Array.isArray(res.data)) {
        throw new GitHubApiError(
          200,
          current,
          JSON.stringify(res.data).slice(0, 200),
          "contributors 响应不是数组",
        );
      }
      items.push(...(res.data as RawContributor[]));
      pages += 1;
      current = nextLink(res.headers);
    }
    const truncated = current !== null;

    const now = ctx.now();
    const windowStart = weekStartUtc(now);
    const partial = truncated || ctx.signal.aborted;

    // 按 login 去重（同一页可能同时出现具名与匿名条目）
    const byLogin = new Map<string, RawContributor>();
    for (const item of items) {
      const login = contributorLogin(item);
      if (!login) continue;
      const previous = byLogin.get(login);
      // 同一 login 多次出现时取较大的 contributions（分页边界可能重复）
      if (!previous || (item.contributions ?? 0) > (previous.contributions ?? 0)) {
        byLogin.set(login, item);
      }
    }

    let written = 0;
    if (!notModified && byLogin.size > 0) {
      const rows = [...byLogin.entries()].map(([login, item]) => ({
        repoId: repo.id,
        login,
        avatarUrl: item.avatar_url ?? null,
        commits: Math.max(0, Math.trunc(item.contributions ?? 0)),
        // REST contributors 不返回提交时间；留 null，等 GraphQL 补齐
        firstCommitAt: null,
        lastCommitAt: null,
      }));
      for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
        await ctx.db
          .insert(contributors)
          .values(rows.slice(i, i + INSERT_CHUNK))
          .onConflictDoUpdate({
            target: [contributors.repoId, contributors.login],
            set: {
              avatarUrl: sql`excluded.avatar_url`,
              commits: sql`excluded.commits`,
            },
          });
      }
      written += rows.length;
    }

    const stats = await computeStats(ctx, repo.id, now, {
      partial,
      listedEmpty: items.length === 0,
    });
    await ctx.db
      .insert(contributorStats)
      .values({
        repoId: repo.id,
        windowStart,
        ...stats,
        computedAt: now,
      })
      .onConflictDoUpdate({
        target: [contributorStats.repoId, contributorStats.windowStart],
        set: {
          totalContributors: sql`excluded.total_contributors`,
          commits90d: sql`excluded.commits_90d`,
          active90d: sql`excluded.active_90d`,
          busFactor: sql`excluded.bus_factor`,
          top1Share: sql`excluded.top1_share`,
          computedAt: sql`excluded.computed_at`,
        },
      });
    written += 1;

    return {
      written,
      skipped: written === 0 ? true : undefined,
      reason: written === 0 ? "ETag 304 且没有可计算数据：本轮无写入" : undefined,
      details: {
        status: partial ? "partial" : "ok",
        partial,
        pages,
        notModified,
        contributors: byLogin.size,
        windowStart,
        ...stats,
      },
    };
  };
}

export const contributorsHandler = makeContributorsHandler();

/** 本周一（UTC，ISO 周）；2026-12-13（周日）→ 2026-12-07。 */
export function weekStartUtc(date: Date): string {
  const day = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const offset = (day.getUTCDay() + 6) % 7; // 周一 = 0
  day.setUTCDate(day.getUTCDate() - offset);
  return utcDay(day);
}

/** 稳定 login：具名 → login；匿名 → anon:<email|name>；都没有 → null（跳过）。 */
function contributorLogin(item: RawContributor): string | null {
  if (typeof item.login === "string" && item.login.trim() !== "") return item.login.trim();
  const email = typeof item.email === "string" ? item.email.trim() : "";
  const name = typeof item.name === "string" ? item.name.trim() : "";
  const identifier = email || name;
  return identifier ? `anon:${identifier}` : null;
}

interface StatsValues {
  totalContributors: number | null;
  commits90d: number | null;
  active90d: number | null;
  busFactor: number | null;
  top1Share: number | null;
}

/**
 * 从已入库数据算聚合值。所有派生指标在数据不足时为 null：
 * - 分页被截断 → totalContributors 是「已知下界」，不可当真值，写 null；
 * - 没有任何 last_commit_at → active90d = null（不是 0）；
 * - 总 commits = 0 → top1_share / bus_factor = null。
 */
async function computeStats(
  ctx: TaskContext,
  repoId: number,
  now: Date,
  coverage: { partial: boolean; listedEmpty: boolean },
): Promise<StatsValues> {
  const since = new Date(now.getTime() - STATS_WINDOW_DAYS * 86_400_000);
  const sinceDay = utcDay(since);

  const [commitAgg] = await ctx.db
    .select({
      total: sql<number | null>`sum(${metricsDaily.commits})`,
      rows: sql<number>`count(*)::int`,
    })
    .from(metricsDaily)
    .where(and(eq(metricsDaily.repoId, repoId), gte(metricsDaily.dt, sinceDay)));

  const commits90d =
    commitAgg && Number(commitAgg.rows) > 0 && commitAgg.total !== null
      ? Number(commitAgg.total)
      : null;

  const rows = await ctx.db
    .select({
      login: contributors.login,
      commits: contributors.commits,
      lastCommitAt: contributors.lastCommitAt,
    })
    .from(contributors)
    .where(eq(contributors.repoId, repoId));

  if (rows.length === 0) {
    return {
      // 分页截断时「已取页数」只是下界，不能当总数；完全没有返回条目才是确定的 0
      totalContributors: coverage.partial ? null : coverage.listedEmpty ? 0 : null,
      commits90d,
      active90d: null,
      busFactor: null,
      top1Share: null,
    };
  }

  const totalCommits = rows.reduce((sum, row) => sum + Math.max(0, row.commits), 0);
  const sorted = [...rows].sort((a, b) => b.commits - a.commits || a.login.localeCompare(b.login));

  const hasLastCommit = rows.some((row) => row.lastCommitAt !== null);
  const active90d = hasLastCommit
    ? rows.filter((row) => row.lastCommitAt !== null && row.lastCommitAt >= since).length
    : null;

  let top1Share: number | null = null;
  let busFactor: number | null = null;
  if (totalCommits > 0) {
    top1Share = (sorted[0]?.commits ?? 0) / totalCommits;
    let cumulative = 0;
    let needed = 0;
    for (const row of sorted) {
      cumulative += Math.max(0, row.commits);
      needed += 1;
      // 达到 50% 即停；单人项目（100%）返回 1
      if (cumulative * 2 >= totalCommits) break;
    }
    busFactor = needed;
  }

  return {
    // 截断时只写「已知下界」会误导健康度，直接留 null
    totalContributors: coverage.partial ? null : rows.length,
    commits90d,
    active90d,
    busFactor,
    top1Share,
  };
}
