/**
 * 第三方数据源的最小 HTTP 层（npm / PyPI registry / ecosyste.ms / OSV）。
 *
 * 为什么不复用 `GitHubClient`：
 * - `FetchTransport` 会把 GitHub `authorization` 头贴在**任意**主机上——把 PAT
 *   发给 npm/PyPI 是安全事故；
 * - 第三方源没有 GitHub 的 ETag / 配额语义，混进同一个配额池会把
 *   「GitHub 剩余额度」算错，进而误触 P0/P1 降级。
 *
 * 失败语义（与 `GitHubApiError` 对齐，让 runner 的既有分类器直接可用）：
 * - 2xx → 返回 JSON；
 * - 404 / 空响应 → **不抛**，由 handler 判成 skipped（「源没有这条数据」不是故障）；
 * - 429 / 5xx / 网络错误 → 抛 `GitHubApiError`，runner 记 rate_limit /
 *   source_unavailable 并重试，最终进 DLQ；
 * - 2xx 但 body 不是合法 JSON → 抛 `GitHubApiError`（上游契约变化，必须告警）。
 *
 * `SourceFetch` 可注入，测试不需要真实网络（见 test/*.test.ts）。
 */

import { GitHubApiError } from "./client.js";

export interface SourceFetchInit {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
}

export interface SourceResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export type SourceFetch = (url: string, init: SourceFetchInit) => Promise<SourceResponse>;

/** 采集器标识；ecosyste.ms 对浏览器 UA 直接 402，必须用非浏览器 UA。 */
export const SOURCE_USER_AGENT = "gitatlas-collector/0.2 (+https://gitatlas.dev)";

export const defaultSourceFetch: SourceFetch = async (url, init = {}) => {
  const res = await globalThis.fetch(url, {
    method: init.method ?? "GET",
    headers: {
      accept: "application/json",
      "user-agent": SOURCE_USER_AGENT,
      ...init.headers,
    },
    body: init.body,
  });
  const headers: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return { status: res.status, headers, body: await res.text() };
};

export interface SourceJson {
  status: number;
  headers: Record<string, string>;
  /** 解析后的 JSON；非 2xx 且 body 不是 JSON 时为 null（由 status 决定语义）。 */
  data: unknown;
}

export async function fetchJson(
  fetchImpl: SourceFetch,
  url: string,
  init: SourceFetchInit = {},
): Promise<SourceJson> {
  const res = await fetchImpl(url, init);
  if (res.body.trim() === "") {
    return { status: res.status, headers: res.headers, data: null };
  }
  try {
    return { status: res.status, headers: res.headers, data: JSON.parse(res.body) as unknown };
  } catch {
    // 非 2xx 的错误页（HTML/纯文本）不当作 parse_error：调用方按 status 处理即可
    if (res.status >= 400) return { status: res.status, headers: res.headers, data: null };
    throw new GitHubApiError(res.status, url, snippet(res.body), "响应不是合法 JSON");
  }
}

/**
 * 非 2xx 统一抛错（调用前应已把 404 当「无数据」分支处理掉）。
 * 400/422 → parse_error（不重试）；429 → rate_limit；5xx → source_unavailable。
 */
export function assertSourceOk(res: SourceJson, url: string): void {
  if (res.status >= 200 && res.status < 300) return;
  throw new GitHubApiError(
    res.status,
    url,
    snippet(JSON.stringify(res.data)),
    `第三方源返回 ${res.status}`,
  );
}

export function snippet(body: string): string {
  return body.length > 200 ? `${body.slice(0, 200)}…` : body;
}
