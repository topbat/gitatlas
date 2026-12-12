/**
 * 测试 fixtures：全部经 MockTransport 消费，零真实网络。
 *
 * - 仓库 `vllm/star-demo`（github_id 418419），meta stars 固定 1000；
 * - star history 两页（docs/RESEARCH.md §9.3：每页 ≤30 周、新→旧、days 从周日开始）；
 *   2026-03-01 是周日（2026-01-04 为当年第一个周日）；
 * - releases 4 条覆盖 breaking 的两种判定路径与 since 过滤。
 */

import type { MockReply, MockTransport } from "../src/transport.js";
import { rateLimitHeaders } from "../src/transport.js";

export const REPO_PATH = "/repos/vllm/star-demo";
export const STAR_HISTORY_PATH = "/repos/vllm/star-demo/stargazers/history";
export const RELEASES_PATH = "/repos/vllm/star-demo/releases";

/** 原始 GET /repos payload（字段名与 GitHub REST 一致）。 */
export function rawRepo(overrides: Partial<{
  id: number;
  full_name: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  archived: boolean;
  license: { spdx_id: string | null } | null;
  topics: string[];
  default_branch: string;
  pushed_at: string | null;
}> = {}) {
  return {
    id: 418419,
    full_name: "vllm/star-demo",
    description: "High-throughput LLM serving",
    language: "Python",
    stargazers_count: 1000,
    forks_count: 120,
    open_issues_count: 42,
    archived: false,
    license: { spdx_id: "Apache-2.0" },
    topics: ["llm", "inference"],
    default_branch: "main",
    pushed_at: "2026-12-10T08:00:00Z",
    ...overrides,
  };
}

export interface StarWeek {
  week_start: string;
  days: number[];
  stars_added: number;
}

export function starWeek(weekStart: string, days: number[]): StarWeek {
  return { week_start: weekStart, days, stars_added: days.reduce((a, b) => a + b, 0) };
}

/**
 * 页 1（最新，含部分周）：2026-03-01 周只过了 3 天 [3,4,5]；2026-02-22 周 7 天 [10..70]。
 * 页 2：2026-02-15 周 7 天 [1..7]。
 */
export const starHistoryPage1 = [
  starWeek("2026-03-01", [3, 4, 5]),
  starWeek("2026-02-22", [10, 20, 30, 40, 50, 60, 70]),
];

export const starHistoryPage2 = [starWeek("2026-02-15", [1, 2, 3, 4, 5, 6, 7])];

/** 从最新 1000 累减后的期望每日总量（client 算法的手算对照；1000 − 320 增量 = 残余 680）。 */
export const expectedDailyTotals: Record<string, number> = {
  // 2026-03-01 周（部分）：最后一天 = 当前 meta stars
  "2026-03-01": 991,
  "2026-03-02": 995,
  "2026-03-03": 1000,
  // 2026-02-22 周
  "2026-02-22": 718,
  "2026-02-23": 738,
  "2026-02-24": 768,
  "2026-02-25": 808,
  "2026-02-26": 858,
  "2026-02-27": 918,
  "2026-02-28": 988,
  // 2026-02-15 周
  "2026-02-15": 681,
  "2026-02-16": 683,
  "2026-02-17": 686,
  "2026-02-18": 690,
  "2026-02-19": 695,
  "2026-02-20": 701,
  "2026-02-21": 708,
};

/** 注册 GET /repos/{owner}/{repo}：body 变化 → 新 etag → 200；未变 → 304。 */
export function registerRepoMeta(
  mock: MockTransport,
  raw: ReturnType<typeof rawRepo>,
  etag: string,
) {
  mock.on(REPO_PATH, (req): MockReply => {
    if (req.headers["if-none-match"] === etag) {
      return { status: 304, headers: rateLimitHeaders({ remaining: 4999 }), body: "" };
    }
    return { status: 200, headers: { etag, ...rateLimitHeaders({ remaining: 4999 }) }, body: raw };
  });
}

/** 注册 stargazers/history 两页翻页；内容未变时按页返回 304。 */
export function registerStarHistory(mock: MockTransport) {
  mock.on(STAR_HISTORY_PATH, (req): MockReply => {
    const page = Number(req.url.searchParams.get("page") ?? "1");
    const etag = `W/"star-history-p${page}"`;
    const body = page === 1 ? starHistoryPage1 : starHistoryPage2;
    if (req.headers["if-none-match"] === etag) {
      return { status: 304, headers: rateLimitHeaders({ remaining: 4999 }), body: "" };
    }
    const headers: Record<string, string> = {
      etag,
      ...rateLimitHeaders({ remaining: 4999 }),
    };
    if (page === 1) {
      headers.link = `<https://api.github.com${STAR_HISTORY_PATH}?per_page=30&page=2>; rel="next"`;
    }
    return { status: 200, headers, body };
  });
}

export const releasesFixture = [
  {
    tag_name: "v2.1.0",
    name: "v2.1.0",
    published_at: "2026-09-15T10:00:00Z",
    prerelease: false,
    body: "Features…\n\nBREAKING CHANGE: drop node 18",
  },
  {
    tag_name: "v2.0.0",
    name: "v2.0.0 'Aurora'",
    published_at: "2026-07-01T09:00:00Z",
    prerelease: false,
    body: "Big rewrite",
  },
  {
    tag_name: "v1.9.3",
    name: "v1.9.3",
    published_at: "2026-03-10T09:00:00Z",
    prerelease: false,
    body: "Bug fixes",
  },
  {
    tag_name: "v0.3.0-rc1",
    name: "rc1",
    published_at: "2026-01-05T09:00:00Z",
    prerelease: true,
    body: null,
  },
];
