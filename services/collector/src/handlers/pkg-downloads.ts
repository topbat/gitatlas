/**
 * pkg-downloads：包下载量（most_used 榜的第二个代理指标）。
 *
 * 数据源：
 * - npm：`GET https://api.npmjs.org/downloads/point/last-month/{pkg}`
 *   → `{ downloads, start, end, package }`（last-month = 最近 30 天，正好是
 *   `package_metrics.downloads_30d` 的口径）；
 * - PyPI：`GET https://pypistats.org/api/packages/{pkg}/recent`
 *   → `{ data: { last_day, last_week, last_month }, package }`。
 *
 * 包名来源：`resolvePackages`（显式 payload → 语言/仓库名推断 + registry 归属校验）。
 * 归属校验不过就不查——把别的包的下载量记到本仓库上，比没有数据更糟。
 *
 * 失败语义：404 → 该包 skipped（不写行、不写 0）；429/5xx/网络错误 → 抛
 * `GitHubApiError` 交给 runner 重试/DLQ；2xx 但缺少 downloads 字段 → 抛错（契约变化）。
 *
 * PyPI 2026-08-24 起 pypistats 统计口径有断点（docs/METRICS.md §1.2），
 * 这里只存原始值与 fetched_at，不做同比换算。
 */

import { sql } from "drizzle-orm";
import { packageMetrics } from "@gitatlas/db";
import { GitHubApiError } from "../client.js";
import { assertSourceOk, defaultSourceFetch, fetchJson, snippet, type SourceFetch } from "../http.js";
import { resolvePackages, resolveRepoLanguage, type PackageEcosystem } from "../packages.js";
import type { TaskHandler } from "../task-types.js";

const NPM_DOWNLOADS_BASE = "https://api.npmjs.org/downloads/point/last-month";
const PYPI_STATS_BASE = "https://pypistats.org/api/packages";

export interface PkgDownloadsHandlerDeps {
  fetch?: SourceFetch;
  npmBase?: string;
  pypiBase?: string;
}

interface ParsedDownloads {
  downloads30d: number;
  source: string;
  raw: Record<string, unknown>;
}

export function makePkgDownloadsHandler(deps: PkgDownloadsHandlerDeps = {}): TaskHandler {
  const fetchImpl = deps.fetch ?? defaultSourceFetch;
  const npmBase = (deps.npmBase ?? NPM_DOWNLOADS_BASE).replace(/\/$/, "");
  const pypiBase = (deps.pypiBase ?? PYPI_STATS_BASE).replace(/\/$/, "");

  return async (ctx) => {
    const repo = ctx.repo;
    if (!repo) throw new Error("pkg-downloads 需要仓库上下文");
    const now = ctx.now();

    const resolved = await resolvePackages(fetchImpl, {
      owner: repo.owner,
      repoName: repo.name,
      primaryLanguage: await resolveRepoLanguage(ctx),
      payload: ctx.payload,
    });

    if (resolved.refs.length === 0) {
      return {
        skipped: true,
        reason: "无法确定该仓库对应的 npm/PyPI 包坐标，未查询下载量",
        written: 0,
        details: { status: "skipped", rejected: resolved.rejected },
      };
    }

    const found: Array<{
      ecosystem: PackageEcosystem;
      name: string;
      parsed: ParsedDownloads;
    }> = [];
    const missing: Array<{ ecosystem: PackageEcosystem; name: string; reason: string }> = [];

    for (const ref of resolved.refs) {
      const url =
        ref.ecosystem === "npm"
          ? `${npmBase}/${encodeURIComponent(ref.name)}`
          : `${pypiBase}/${encodeURIComponent(ref.name)}/recent`;
      const res = await fetchJson(fetchImpl, url);
      if (res.status === 404) {
        missing.push({ ecosystem: ref.ecosystem, name: ref.name, reason: "404：源上没有该包的下载数据" });
        continue;
      }
      assertSourceOk(res, url);
      found.push({ ecosystem: ref.ecosystem, name: ref.name, parsed: parseDownloads(ref.ecosystem, res, url) });
    }

    if (found.length === 0) {
      return {
        skipped: true,
        reason: "npm/PyPI 均无该包的下载数据",
        written: 0,
        details: { status: "skipped", missing, rejected: resolved.rejected },
      };
    }

    for (const item of found) {
      await ctx.db
        .insert(packageMetrics)
        .values({
          repoId: repo.id,
          ecosystem: item.ecosystem,
          packageName: item.name,
          downloads30d: item.parsed.downloads30d,
          source: item.parsed.source,
          fetchedAt: now,
          raw: item.parsed.raw,
        })
        .onConflictDoUpdate({
          target: [packageMetrics.repoId, packageMetrics.ecosystem, packageMetrics.packageName],
          set: {
            downloads30d: sql`excluded.downloads_30d`,
            source: sql`excluded.source`,
            fetchedAt: sql`excluded.fetched_at`,
            raw: sql`excluded.raw`,
          },
        });
    }

    return {
      written: found.length,
      details: {
        status: "ok",
        packages: found.map((item) => ({
          ecosystem: item.ecosystem,
          name: item.name,
          downloads30d: item.parsed.downloads30d,
          source: item.parsed.source,
        })),
        missing,
        rejected: resolved.rejected,
      },
    };
  };
}

export const pkgDownloadsHandler = makePkgDownloadsHandler();

function parseDownloads(
  ecosystem: PackageEcosystem,
  res: { status: number; data: unknown },
  url: string,
): ParsedDownloads {
  if (typeof res.data !== "object" || res.data === null) {
    throw new GitHubApiError(res.status, url, snippet(JSON.stringify(res.data)), "下载量响应不是对象");
  }
  if (ecosystem === "npm") {
    const { downloads, start, end, package: name } = res.data as {
      downloads?: unknown;
      start?: unknown;
      end?: unknown;
      package?: unknown;
    };
    if (!isCount(downloads)) {
      throw new GitHubApiError(res.status, url, snippet(JSON.stringify(res.data)), "npm 响应缺少 downloads");
    }
    return {
      downloads30d: downloads,
      source: "npm",
      raw: { downloads, start: start ?? null, end: end ?? null, package: name ?? null },
    };
  }

  const data = (res.data as { data?: unknown }).data;
  if (typeof data !== "object" || data === null) {
    throw new GitHubApiError(res.status, url, snippet(JSON.stringify(res.data)), "pypistats 响应缺少 data");
  }
  const { last_day, last_week, last_month } = data as {
    last_day?: unknown;
    last_week?: unknown;
    last_month?: unknown;
  };
  if (!isCount(last_month)) {
    throw new GitHubApiError(res.status, url, snippet(JSON.stringify(res.data)), "pypistats 响应缺少 last_month");
  }
  return {
    downloads30d: last_month,
    source: "pypistats",
    raw: {
      lastDay: last_day ?? null,
      lastWeek: last_week ?? null,
      lastMonth: last_month,
      package: (res.data as { package?: unknown }).package ?? null,
    },
  };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}
