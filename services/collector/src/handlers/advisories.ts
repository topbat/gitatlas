/**
 * advisories：安全公告入库与「仓库是否受影响」判定（PRODUCT-PLAN-v2 §9.1）。
 *
 * 数据源：GitHub Global Advisories
 * `GET /advisories?ecosystem={生态}&affects={包名}&per_page=100`
 * - 走 `GitHubClient`（身份/配额/ETag 全复用）；也可以换成 OSV querybatch，
 *   但 GitHub 的 `vulnerabilities[].vulnerable_version_range` 已经够用，少一个源。
 * - 查询坐标来自 `repo_deps`（manifest-deps 的产出）；没有依赖清单就 skipped，
 *   不猜「这个仓库大概依赖什么」。
 *
 * 受影响判定（简化 semver 区间求交，见 src/semver.ts）：
 * - 只有当依赖有**确定版本**（repo_deps.resolved_version，或 version_req 是精确版本）
 *   时才判定；`^1.2.3` / `>=1.0` 这类范围不算确定版本。
 * - 版本落入任一 vulnerable_version_range → affected=true / status=affected；
 * - 所有区间都可解析且都不命中，且版本 ≥ 已知修复版本 → status=patched；
 * - 其余（无版本、区间不可解析、版本比受影响区间还旧）→ status=unknown、affected=false。
 *   **不猜**：未知永远不会被写成 affected。
 *
 * 幂等：advisories 主键是 GHSA/CVE；repo_advisories 唯一键 (repo_id, advisory_id)；
 * repo_events 用 dedupe_key 去重。重复跑行数稳定。
 */

import { eq, sql } from "drizzle-orm";
import { advisories, repoAdvisories, repoDeps, repoEvents } from "@gitatlas/db";
import { GITHUB_API_ROOT, GitHubApiError } from "../client.js";
import { compareVersions, exactVersion, parseVersion, rangeContains, type ParsedVersion } from "../semver.js";
import type { TaskContext, TaskHandlerResult } from "../task-types.js";

interface RawVulnerability {
  package?: { ecosystem?: string; name?: string };
  vulnerable_version_range?: string;
  first_patched_version?: string | { identifier?: string } | null;
}

interface RawAdvisory {
  ghsa_id?: string;
  cve_id?: string | null;
  summary?: string;
  severity?: string;
  html_url?: string;
  published_at?: string | null;
  vulnerabilities?: RawVulnerability[];
}

type Severity = "critical" | "high" | "moderate" | "low" | "unknown";
type AdvisoryStatus = "affected" | "patched" | "unknown";

const DEFAULT_MAX_QUERIES = 20;
const PER_PAGE = 100;

/** repo_deps.ecosystem（manifest 侧写法）→ GitHub Advisory ecosystem */
const ECOSYSTEM_TO_ADVISORY: Record<string, string> = {
  npm: "npm",
  pypi: "pip",
  pip: "pip",
  cargo: "rust",
  crates: "rust",
  crates_io: "rust",
  rust: "rust",
  go: "go",
  golang: "go",
  maven: "maven",
  gradle: "maven",
  nuget: "nuget",
  rubygems: "rubygems",
  gem: "rubygems",
  composer: "composer",
  packagist: "composer",
  actions: "actions",
  "github-actions": "actions",
};

interface DepCoordinate {
  ecosystem: string;
  packageName: string;
  versionReq: string | null;
  resolvedVersion: string | null;
  depKind: string;
}

export async function advisoriesHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  const repo = ctx.repo;
  if (!repo) throw new Error("advisories 需要仓库上下文");
  const now = ctx.now();

  const depRows = await ctx.db
    .select({
      ecosystem: repoDeps.ecosystem,
      name: repoDeps.name,
      versionReq: repoDeps.versionReq,
      resolvedVersion: repoDeps.resolvedVersion,
      depKind: repoDeps.depKind,
    })
    .from(repoDeps)
    .where(eq(repoDeps.repoId, repo.id));

  if (depRows.length === 0) {
    return {
      skipped: true,
      reason: "repo_deps 为空：先跑 manifest-deps 解析依赖清单",
      written: 0,
      details: { status: "skipped" },
    };
  }

  const maxQueries = positiveInt(ctx.payload.maxQueries, DEFAULT_MAX_QUERIES);
  const coords = uniqueCoordinates(depRows).slice(0, maxQueries);
  const skippedEcosystems = new Set<string>();
  const notModifiedUrls: string[] = [];
  let truncated = 0;
  let queries = 0;

  // advisoryId → 待 upsert 的公告行；同一 GHSA 被多个包命中时只留一条（确定性：按坐标排序）
  const advisoryRows = new Map<string, typeof advisories.$inferInsert>();
  const links = new Map<string, typeof repoAdvisories.$inferInsert>();

  for (const coord of coords) {
    const ecosystem = ECOSYSTEM_TO_ADVISORY[coord.ecosystem.toLowerCase()];
    if (!ecosystem) {
      skippedEcosystems.add(coord.ecosystem);
      continue;
    }
    const url =
      `${GITHUB_API_ROOT}/advisories?ecosystem=${encodeURIComponent(ecosystem)}` +
      `&affects=${encodeURIComponent(coord.packageName)}&per_page=${PER_PAGE}`;
    queries += 1;

    const res = await ctx.client.requestJson(url);
    if (res.notModified) {
      notModifiedUrls.push(url);
      continue;
    }
    if (res.status === 404) {
      // 未知 ecosystem / 包名 → 该坐标没有公告，不是任务失败
      continue;
    }
    if (res.status !== 200) {
      throw new GitHubApiError(
        res.status,
        url,
        JSON.stringify(res.data).slice(0, 200),
        `advisories 返回 ${res.status}`,
      );
    }
    if (!Array.isArray(res.data)) {
      throw new GitHubApiError(
        200,
        url,
        JSON.stringify(res.data).slice(0, 200),
        "advisories 响应不是数组",
      );
    }
    const items = res.data as RawAdvisory[];
    if (items.length === PER_PAGE) truncated += 1;

    const version = depVersion(coord);
    for (const item of items) {
      const id = typeof item.ghsa_id === "string" && item.ghsa_id ? item.ghsa_id : null;
      if (!id) continue; // 没有 GHSA/CVE 主键无法幂等
      const matching = (item.vulnerabilities ?? []).filter((vulnerability) =>
        samePackage(vulnerability, ecosystem, coord.packageName),
      );
      if (matching.length === 0) continue; // affects 可能返回同族包，只收本包

      const ranges = matching
        .map((v) => v.vulnerable_version_range)
        .filter((value): value is string => typeof value === "string" && value.trim() !== "");
      const fixedVersions = matching
        .map((v) => patchVersion(v.first_patched_version))
        .filter((value): value is string => value !== null);

      advisoryRows.set(id, {
        id,
        ecosystem,
        packageName: coord.packageName,
        severity: mapSeverity(item.severity),
        affectedRanges: ranges,
        fixedVersions,
        summary: item.summary ?? "",
        url: item.html_url ?? null,
        publishedAt: item.published_at ? new Date(item.published_at) : null,
        fetchedAt: now,
      });

      const verdict = evaluateStatus(version, ranges, fixedVersions);
      links.set(`${coord.ecosystem}|${coord.packageName}|${id}`, {
        repoId: repo.id,
        advisoryId: id,
        affected: verdict.affected,
        patchedIn: verdict.patchedIn,
        status: verdict.status,
        checkedAt: now,
      });
    }
  }

  let written = 0;
  for (const row of advisoryRows.values()) {
    await ctx.db
      .insert(advisories)
      .values(row)
      .onConflictDoUpdate({
        target: advisories.id,
        set: {
          ecosystem: sql`excluded.ecosystem`,
          packageName: sql`excluded.package_name`,
          severity: sql`excluded.severity`,
          affectedRanges: sql`excluded.affected_ranges`,
          fixedVersions: sql`excluded.fixed_versions`,
          summary: sql`excluded.summary`,
          url: sql`excluded.url`,
          publishedAt: sql`excluded.published_at`,
          fetchedAt: sql`excluded.fetched_at`,
        },
      });
    written += 1;
  }

  let affected = 0;
  let patched = 0;
  let unknown = 0;
  for (const link of links.values()) {
    await ctx.db
      .insert(repoAdvisories)
      .values(link)
      .onConflictDoUpdate({
        target: [repoAdvisories.repoId, repoAdvisories.advisoryId],
        set: {
          affected: sql`excluded.affected`,
          patchedIn: sql`excluded.patched_in`,
          status: sql`excluded.status`,
          checkedAt: sql`excluded.checked_at`,
        },
      });
    written += 1;
    if (link.status === "affected") affected += 1;
    else if (link.status === "patched") patched += 1;
    else unknown += 1;
  }

  // 只有确认受影响才追加事件；dedupe_key 保证重复跑不重复通知
  for (const link of links.values()) {
    if (!link.affected) continue;
    const advisory = advisoryRows.get(link.advisoryId);
    await ctx.db
      .insert(repoEvents)
      .values({
        repoId: repo.id,
        type: "advisory",
        payload: {
          advisoryId: link.advisoryId,
          severity: advisory?.severity ?? "unknown",
          packageName: advisory?.packageName ?? null,
          patchedIn: link.patchedIn,
        },
        occurredAt: advisory?.publishedAt ?? now,
        dedupeKey: `${repo.id}:advisory:${link.advisoryId}`,
      })
      .onConflictDoNothing({ target: repoEvents.dedupeKey });
    written += 1;
  }

  return {
    written,
    details: {
      status: "ok",
      queries,
      advisories: advisoryRows.size,
      links: links.size,
      affected,
      patched,
      unknown,
      truncatedQueries: truncated,
      notModified: notModifiedUrls.length,
      skippedEcosystems: [...skippedEcosystems],
    },
  };
}

/** 按 (ecosystem, package) 去重；prod 依赖优先（它的版本更能代表实际使用）。 */
function uniqueCoordinates(
  rows: Array<{
    ecosystem: string;
    name: string;
    versionReq: string | null;
    resolvedVersion: string | null;
    depKind: string;
  }>,
): DepCoordinate[] {
  const order = { prod: 0, dev: 1, optional: 2 } as Record<string, number>;
  const sorted = [...rows].sort(
    (a, b) =>
      (order[a.depKind] ?? 9) - (order[b.depKind] ?? 9) ||
      a.ecosystem.localeCompare(b.ecosystem) ||
      a.name.localeCompare(b.name),
  );
  const seen = new Set<string>();
  const out: DepCoordinate[] = [];
  for (const row of sorted) {
    const key = `${row.ecosystem.toLowerCase()}|${row.name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      ecosystem: row.ecosystem,
      packageName: row.name,
      versionReq: row.versionReq,
      resolvedVersion: row.resolvedVersion,
      depKind: row.depKind,
    });
  }
  return out;
}

function depVersion(coord: DepCoordinate): ParsedVersion | null {
  return exactVersion(coord.resolvedVersion) ?? exactVersion(coord.versionReq);
}

function samePackage(vulnerability: RawVulnerability, ecosystem: string, name: string): boolean {
  const pkg = vulnerability.package;
  if (!pkg) return false;
  return (
    (pkg.ecosystem ?? "").toLowerCase() === ecosystem &&
    (pkg.name ?? "").toLowerCase() === name.toLowerCase()
  );
}

function patchVersion(value: RawVulnerability["first_patched_version"]): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "object" && value !== null) {
    const identifier = value.identifier;
    if (typeof identifier === "string" && identifier.trim()) return identifier.trim();
  }
  return null;
}

function evaluateStatus(
  version: ParsedVersion | null,
  ranges: string[],
  fixedVersions: string[],
): { affected: boolean; status: AdvisoryStatus; patchedIn: string | null } {
  if (!version || ranges.length === 0) {
    return { affected: false, status: "unknown", patchedIn: null };
  }

  let undecidable = false;
  for (const range of ranges) {
    const hit = rangeContains(range, version);
    if (hit === null) {
      undecidable = true;
      continue;
    }
    if (hit) {
      return { affected: true, status: "affected", patchedIn: fixedVersions[0] ?? null };
    }
  }
  if (undecidable) return { affected: false, status: "unknown", patchedIn: null };

  const fixed = fixedVersions
    .map((value) => parseVersion(value))
    .filter((value): value is ParsedVersion => value !== null);
  if (fixed.length > 0) {
    const minFixed = fixed.reduce((a, b) => (compareVersions(a, b) <= 0 ? a : b));
    if (compareVersions(version, minFixed) >= 0) {
      return { affected: false, status: "patched", patchedIn: fixedVersions[0] ?? null };
    }
  }
  return { affected: false, status: "unknown", patchedIn: null };
}

function mapSeverity(value: string | undefined): Severity {
  switch ((value ?? "").toLowerCase()) {
    case "critical":
      return "critical";
    case "high":
      return "high";
    case "moderate":
    case "medium":
      return "moderate";
    case "low":
      return "low";
    default:
      return "unknown";
  }
}

function positiveInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}
