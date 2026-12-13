/**
 * 服务端数据层（首页 / 榜单页）：只跑在 Server Component。
 *
 * 约定：
 * - API_BASE（服务端）优先，其次 NEXT_PUBLIC_API_BASE，默认 http://localhost:4000；
 * - 每个请求 3s 超时（AbortSignal.timeout），失败/非 2xx/形状不可用一律降级，不抛错；
 * - 降级时返回 demo 数据 + live=false，由页面显示「演示数据」徽标；
 * - 缺失字段保持 null（页面显示「—」），绝不补 0。
 *
 * 为什么不用客户端 useApi：榜单页的筛选是 URL 参数，服务端渲染才能分享/刷新一致；
 * fetch 使用 cache: "no-store" + 页面 force-dynamic，next build 不会访问后端。
 */
import { demoMovers, demoRanking, DEMO_META } from "./demo-rankings";
import type { DeepDiveTab, TabEnvelope } from "@gitatlas/shared";
import { asRecord, normalizeEnvelope, normalizeRepoHeader, type RepoHeader } from "./dossier";
import {
  normalizeRankingResponse,
  sortByRankScore,
  type RankingBoard,
  type RankingResponse,
} from "./ranking";

export const API_BASE = process.env.API_BASE ?? "http://localhost:4000";

const TIMEOUT_MS = 3000;

async function fetchJson(path: string, timeoutMs = TIMEOUT_MS): Promise<unknown | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

/* ------------------------------ 榜单 ------------------------------ */

export type RankingResult = { data: RankingResponse; live: boolean };

/**
 * GET /v1/rankings/:board（契约端点）；若后端仍只有 /v1/rankings?board=，
 * 再回退一次。两次都失败 → 演示数据。
 */
export async function getRankingBoard(board: RankingBoard): Promise<RankingResult> {
  const direct = normalizeRankingResponse(await fetchJson(`/v1/rankings/${board}?limit=100`), board);
  if (direct) return { data: direct, live: true };

  const legacy = normalizeRankingResponse(
    await fetchJson(`/v1/rankings?board=${encodeURIComponent(board)}&limit=100`),
    board,
  );
  if (legacy) return { data: legacy, live: true };

  return { data: demoRanking(board), live: false };
}

/** 首页「今日增长最快」：优先 movers 端点，其次 7 日榜按 rankScore 取前 N */
export async function getMovers(limit = 5): Promise<RankingResult> {
  const movers = normalizeRankingResponse(
    await fetchJson(`/v1/rankings/trending_d7/movers?limit=${limit}`),
    "trending_d7",
  );
  if (movers) return { data: { ...movers, items: movers.items.slice(0, limit) }, live: true };

  const board = await getRankingBoard("trending_d7");
  if (board.live) {
    return {
      data: { ...board.data, items: sortByRankScore(board.data.items).slice(0, limit) },
      live: true,
    };
  }
  return { data: demoMovers(limit), live: false };
}

/* ------------------------------ 站点元信息 ------------------------------ */

export type SiteMeta = {
  repos: number | null;
  eventsToday: number | null;
  deepDives: number | null;
  successRate: number | null;
  asOf: string | null;
};

export type MetaResult = { data: SiteMeta; live: boolean };

function asObject(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** 在响应里按候选字段名深度优先找第一个有限数字（兼容后端字段命名演进） */
function findNumber(root: unknown, keys: string[], depth = 0): number | null {
  if (depth > 3 || root === null || root === undefined) return null;
  const obj = asObject(root);
  if (!obj) {
    if (Array.isArray(root)) {
      for (const item of root) {
        const hit = findNumber(item, keys, depth + 1);
        if (hit !== null) return hit;
      }
    }
    return null;
  }
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      const hit = findNumber(v, keys, depth + 1);
      if (hit !== null) return hit;
    }
  }
  return null;
}

/** GET /v1/meta：收录仓库 / 今日入库事件 / 深读页已生成 / 成功率（可能缺字段） */
export async function getSiteMeta(): Promise<MetaResult> {
  const raw = await fetchJson("/v1/meta");
  if (raw === null) return { data: emptyMeta(), live: false };
  const root = asObject(raw);
  const asOf = typeof root?.asOf === "string" ? root.asOf : typeof root?.generatedAt === "string" ? root.generatedAt : null;
  const data: SiteMeta = {
    repos: findNumber(raw, ["repos", "totalRepos", "repoCount", "trackedRepos", "reposTracked", "repositories"]),
    eventsToday: findNumber(raw, [
      "eventsToday",
      "todayEvents",
      "todayIngestEvents",
      "ingestedToday",
      "ingestEvents",
      "events",
    ]),
    deepDives: findNumber(raw, [
      "deepDives",
      "deepDivePages",
      "deepDiveReports",
      "reports",
      "generatedDeepDives",
    ]),
    successRate: findNumber(raw, ["successRate", "success_rate", "ingestSuccessRate", "taskSuccessRate"]),
    asOf,
  };
  return { data, live: true };
}

function emptyMeta(): SiteMeta {
  return { repos: null, eventsToday: null, deepDives: null, successRate: null, asOf: null };
}

/** GET /v1/ops/freshness：端到端新鲜度；首页只取 24h 采集成功率 */
export async function getFreshness(): Promise<{ successRate: number | null; live: boolean }> {
  const raw = await fetchJson("/v1/ops/freshness");
  if (raw === null) return { successRate: null, live: false };
  return {
    successRate: findNumber(raw, [
      "successRate24h",
      "successRate",
      "success_rate",
      "ingestSuccessRate",
      "taskSuccessRate",
    ]),
    live: true,
  };
}

/** 首页统计卡：演示模式使用 DEMO_META，非演示模式缺失即 null（显示 —） */
export async function getHomeMeta(): Promise<{
  data: SiteMeta;
  demo: boolean;
  freshnessLive: boolean;
}> {
  const [meta, freshness] = await Promise.all([getSiteMeta(), getFreshness()]);
  const demo = !meta.live && !freshness.live;
  const data: SiteMeta = demo
    ? {
        repos: DEMO_META.repos,
        eventsToday: DEMO_META.eventsToday,
        deepDives: DEMO_META.deepDives,
        successRate: DEMO_META.successRate,
        asOf: DEMO_META.asOf,
      }
    : {
        ...meta.data,
        successRate: meta.data.successRate ?? freshness.successRate,
        asOf: meta.data.asOf,
      };
  return { data, demo, freshnessLive: freshness.live };
}

/* ------------------------------ 深读页（M2） ------------------------------ */

/**
 * 深读页的取数**不做 demo 回落**：
 * 契约要求「接口未连接 / 仓库未收录」明确告知用户，而不是拿内置样例冒充真实仓库。
 * 因此这里把失败原因分型返回，由页面渲染对应的错误卡。
 */
export type DossierFailure = "unreachable" | "not-found" | "http-error" | "bad-shape";

export type DossierResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: DossierFailure; status: number | null };

type JsonOutcome =
  | { kind: "ok"; body: unknown }
  | { kind: "http"; status: number }
  | { kind: "bad-json" }
  | { kind: "network" };

async function requestJson(path: string, timeoutMs = TIMEOUT_MS): Promise<JsonOutcome> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return { kind: "http", status: res.status };
    const text = await res.text();
    try {
      return { kind: "ok", body: JSON.parse(text) as unknown };
    } catch {
      return { kind: "bad-json" };
    }
  } catch {
    return { kind: "network" };
  }
}

function failureFrom(outcome: Exclude<JsonOutcome, { kind: "ok" }>): {
  ok: false;
  reason: DossierFailure;
  status: number | null;
} {
  if (outcome.kind === "network") return { ok: false, reason: "unreachable", status: null };
  if (outcome.kind === "bad-json") return { ok: false, reason: "bad-shape", status: 200 };
  return {
    ok: false,
    reason: outcome.status === 404 ? "not-found" : "http-error",
    status: outcome.status,
  };
}

function repoPath(owner: string, repo: string): string {
  return `/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

/** GET /v1/repos/:owner/:repo：页头一次取数（缺失字段保持 null） */
export async function getRepoHeader(
  owner: string,
  repo: string,
): Promise<DossierResult<RepoHeader>> {
  const outcome = await requestJson(repoPath(owner, repo));
  if (outcome.kind !== "ok") return failureFrom(outcome);
  const header = normalizeRepoHeader(outcome.body, owner, repo);
  return header
    ? { ok: true, data: header }
    : { ok: false, reason: "bad-shape", status: 200 };
}

/** GET /v1/repos/:owner/:repo/tabs/:tab：单个 Tab 的 envelope（state/notes 原样透出） */
export async function getTabEnvelope<T = unknown>(
  owner: string,
  repo: string,
  tab: DeepDiveTab,
): Promise<DossierResult<TabEnvelope<T>>> {
  const outcome = await requestJson(`${repoPath(owner, repo)}/tabs/${tab}`);
  if (outcome.kind !== "ok") return failureFrom(outcome);
  if (!asRecord(outcome.body)) return { ok: false, reason: "bad-shape", status: 200 };
  return { ok: true, data: normalizeEnvelope<T>(outcome.body, tab) };
}
