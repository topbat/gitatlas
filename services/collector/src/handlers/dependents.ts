/**
 * dependents：被依赖数（third-party 代理指标，most_used 榜的输入之一）。
 *
 * 数据源（2026-12-13 实测）：
 * - 任务书里的 `…/hosts/GitHub/repositories/:owner%2F:repo/dependents_count`
 *   **不存在**（返回 404）；ecosyste.ms 的被依赖数挂在「包」而不是「仓库」上。
 * - 实际可用端点：`GET https://repos.ecosyste.ms/api/v1/usage/{ecosystem}/{package}`
 *   → `{ ecosystem, name, dependents_count, … }`。仓库 → 包坐标由
 *   `resolvePackages` 推断并做 registry 归属校验（见 packages.ts）。
 *
 * 失败语义：
 * - 404 / 响应里没有 `dependents_count` → **skipped**，不写行、更不写 0；
 * - 429 / 5xx / 网络错误 → 抛 `GitHubApiError`，runner 记 rate_limit /
 *   source_unavailable 并重试，最终进 DLQ；
 * - 响应不是对象、或 count 不是非负整数 → 抛错（上游契约变化必须告警）。
 *
 * 许可：数据来自 ecosyste.ms（CC BY-SA 4.0），`license_note` 原样落库，
 * 页面展示必须带来源（docs/ARCHITECTURE.md §4.4）。
 */

import { sql } from "drizzle-orm";
import { dependentsCount } from "@gitatlas/db";
import { GitHubApiError } from "../client.js";
import { assertSourceOk, defaultSourceFetch, fetchJson, snippet, type SourceFetch } from "../http.js";
import { resolvePackages, resolveRepoLanguage } from "../packages.js";
import type { TaskHandler } from "../task-types.js";

export const DEPENDENTS_SOURCE = "ecosyste.ms";
export const DEPENDENTS_LICENSE_NOTE = "数据来自 ecosyste.ms（CC BY-SA 4.0）";
const DEFAULT_USAGE_BASE = "https://repos.ecosyste.ms/api/v1";

export interface DependentsHandlerDeps {
  fetch?: SourceFetch;
  /** 测试替换根地址 */
  usageBase?: string;
}

export function makeDependentsHandler(deps: DependentsHandlerDeps = {}): TaskHandler {
  const fetchImpl = deps.fetch ?? defaultSourceFetch;
  const usageBase = (deps.usageBase ?? DEFAULT_USAGE_BASE).replace(/\/$/, "");

  return async (ctx) => {
    const repo = ctx.repo;
    if (!repo) throw new Error("dependents 需要仓库上下文");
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
        reason: "无法确定该仓库对应的 npm/PyPI 包坐标，未查询被依赖数",
        written: 0,
        details: { status: "skipped", rejected: resolved.rejected },
      };
    }

    // 一个仓库只取主包（第一个通过归属校验的包）；多包聚合留给 dependents 的 v2
    const ref = resolved.refs[0]!;
    const url = `${usageBase}/usage/${ref.ecosystem}/${encodeURIComponent(ref.name)}`;
    const res = await fetchJson(fetchImpl, url);

    if (res.status === 404) {
      return {
        skipped: true,
        reason: `ecosyste.ms 没有 ${ref.ecosystem}:${ref.name} 的使用数据`,
        written: 0,
        details: { status: "skipped", ecosystem: ref.ecosystem, package: ref.name, rejected: resolved.rejected },
      };
    }
    assertSourceOk(res, url);

    if (typeof res.data !== "object" || res.data === null || Array.isArray(res.data)) {
      throw new GitHubApiError(
        res.status,
        url,
        snippet(JSON.stringify(res.data)),
        "ecosyste.ms 响应不是对象",
      );
    }
    const count = (res.data as { dependents_count?: unknown }).dependents_count;
    if (count === undefined || count === null) {
      // 包可能尚未被索引：这是「源没有这条数据」，不是 0
      return {
        skipped: true,
        reason: `ecosyste.ms 未返回 ${ref.name} 的 dependents_count（可能尚未索引）`,
        written: 0,
        details: { status: "skipped", ecosystem: ref.ecosystem, package: ref.name },
      };
    }
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
      throw new GitHubApiError(
        res.status,
        url,
        snippet(JSON.stringify(res.data)),
        "dependents_count 不是非负整数",
      );
    }

    await ctx.db
      .insert(dependentsCount)
      .values({
        repoId: repo.id,
        source: DEPENDENTS_SOURCE,
        count,
        licenseNote: DEPENDENTS_LICENSE_NOTE,
        fetchedAt: now,
      })
      .onConflictDoUpdate({
        target: [dependentsCount.repoId, dependentsCount.source],
        set: {
          count: sql`excluded.count`,
          licenseNote: sql`excluded.license_note`,
          fetchedAt: sql`excluded.fetched_at`,
        },
      });

    return {
      written: 1,
      details: {
        status: "ok",
        source: DEPENDENTS_SOURCE,
        ecosystem: ref.ecosystem,
        package: ref.name,
        dependents: count,
        licenseNote: DEPENDENTS_LICENSE_NOTE,
        rejected: resolved.rejected,
      },
    };
  };
}

export const dependentsHandler = makeDependentsHandler();
