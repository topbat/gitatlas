import { describe, expect, it } from "vitest";
import { createTestDb, metricsDaily, repos } from "@gitatlas/db";
import { GitHubClient, type CollectorDb } from "../src/client.js";
import { QuotaPool } from "../src/quota.js";
import { MockTransport, rateLimitHeaders } from "../src/transport.js";
import {
  RELEASES_PATH,
  STAR_HISTORY_PATH,
  expectedDailyTotals,
  rawRepo,
  registerRepoMeta,
  registerStarHistory,
  releasesFixture,
} from "./fixtures.js";

/** 组装被测客户端：retry/quota 的 sleep 均注入立即返回并记录，测试零真实等待。 */
function makeClient(mock: MockTransport, db: CollectorDb) {
  const sleeps: number[] = [];
  const record = (ms: number) => {
    sleeps.push(ms);
    return Promise.resolve();
  };
  const client = new GitHubClient({
    transport: mock,
    db,
    retry: { sleep: record },
    quota: { sleep: record },
  });
  return { client, sleeps };
}

async function metricsRows(db: CollectorDb) {
  const rows = await db.select().from(metricsDaily);
  return rows.sort((a, b) => (a.dt < b.dt ? -1 : 1));
}

describe("GitHubClient.getRepoMeta", () => {
  it("字段映射正确，二次拉取同 github_id 走 upsert 更新同一行", async () => {
    const { db } = await createTestDb();
    const mock = new MockTransport();
    registerRepoMeta(mock, rawRepo(), 'W/"meta-v1"');
    const { client } = makeClient(mock, db);

    const row1 = await client.getRepoMeta("vllm", "star-demo");
    expect(row1.githubId).toBe(418419);
    expect(row1.fullName).toBe("vllm/star-demo");
    expect(row1.stars).toBe(1000);
    expect(row1.forks).toBe(120);
    expect(row1.openIssues).toBe(42);
    expect(row1.primaryLanguage).toBe("Python");
    expect(row1.licenseSpdx).toBe("Apache-2.0");
    expect(row1.topics).toEqual(["llm", "inference"]);
    expect(row1.archived).toBe(false);
    expect(row1.defaultBranch).toBe("main");
    expect(row1.pushedAt?.toISOString()).toBe("2026-12-10T08:00:00.000Z");
    expect(client.quota).toMatchObject({ used: 1, conditionalRequests: 0, remaining: 4999 });

    // 数据变化 → 新 etag → 200，同 github_id 更新原行而非插入
    registerRepoMeta(
      mock,
      rawRepo({ stargazers_count: 1200, archived: true, description: null }),
      'W/"meta-v2"',
    );
    const row2 = await client.getRepoMeta("vllm", "star-demo");
    expect(row2.id).toBe(row1.id);
    expect(row2.stars).toBe(1200);
    expect(row2.archived).toBe(true);
    expect(row2.description).toBeNull();
    expect(row2.licenseSpdx).toBe("Apache-2.0");
    expect((await db.select().from(repos)).length).toBe(1);
  });
});

describe("GitHubClient.backfillStarHistory", () => {
  it("两页翻页 → 17 行日粒度，累减聚合值正确；二次回填 upsert 不产生重复行", async () => {
    const { db } = await createTestDb();
    const mock = new MockTransport();
    registerRepoMeta(mock, rawRepo(), 'W/"meta-v1"');
    registerStarHistory(mock);
    const { client } = makeClient(mock, db);

    const result = await client.backfillStarHistory("vllm", "star-demo");
    expect(result.pagesFetched).toBe(2);
    expect(result.daysUpserted).toBe(17);
    expect(result.window).toEqual({ from: "2026-02-15", to: "2026-03-03" });
    expect(result.residualStars).toBe(680); // 1000 − (12 + 280 + 28)

    const rows = await metricsRows(db);
    expect(rows.length).toBe(17);
    expect(new Set(rows.map((r) => r.source))).toEqual(new Set(["stargazers_history"]));
    const byDt = new Map(rows.map((r) => [r.dt, r.stars]));
    for (const [dt, stars] of Object.entries(expectedDailyTotals)) {
      expect(byDt.get(dt), dt).toBe(stars);
    }

    // 翻页确实发生：page=1 → Link → page=2
    const pageParams = mock.requests
      .filter((r) => r.url.pathname === STAR_HISTORY_PATH)
      .map((r) => r.url.searchParams.get("page"));
    expect(pageParams).toEqual(["1", "2"]);

    // 二次回填：meta 变化（1000→1010）返回 200；两页内容未变 → 304 用缓存数据，
    // 全部 17 天按新基数重算并 onConflictDoUpdate，不产生重复行
    registerRepoMeta(mock, rawRepo({ stargazers_count: 1010 }), 'W/"meta-v2"');
    const result2 = await client.backfillStarHistory("vllm", "star-demo");
    expect(result2.daysUpserted).toBe(17);
    const rows2 = await metricsRows(db);
    expect(rows2.length).toBe(17);
    const byDt2 = new Map(rows2.map((r) => [r.dt, r.stars]));
    expect(byDt2.get("2026-03-03")).toBe(1010);
    expect(byDt2.get("2026-03-02")).toBe(1005);
    expect(byDt2.get("2026-02-15")).toBe(691);
    expect(client.quota.conditionalRequests).toBe(2);
  });
});

describe("ETag 条件请求", () => {
  it("第二次请求带 If-None-Match，命中 304：不解析 body、配额标记 conditional", async () => {
    const { db } = await createTestDb();
    const mock = new MockTransport();
    registerRepoMeta(mock, rawRepo(), 'W/"etag-abc"');
    const { client } = makeClient(mock, db);

    await client.getRepoMeta("vllm", "star-demo");
    const second = await client.getRepoMeta("vllm", "star-demo");

    const req2 = mock.requests[1];
    expect(req2.headers["if-none-match"]).toBe('W/"etag-abc"');
    // 304 的 body 是空串：若 client 解析它会抛 "响应不是合法 JSON"，能走到这里即证明走缓存
    expect(second.stars).toBe(1000);
    expect(second.fullName).toBe("vllm/star-demo");
    expect((await db.select().from(repos)).length).toBe(1);

    // 计入 used，但标记 conditional 且 remaining 不变（304 不消耗真实配额）
    const quota = client.quota;
    expect(quota.used).toBe(2);
    expect(quota.conditionalRequests).toBe(1);
    expect(quota.remaining).toBe(4999);
  });
});

describe("GitHubClient.listReleases", () => {
  it("解析 tag/published_at/breaking；since 客户端过滤", async () => {
    const { db } = await createTestDb();
    const mock = new MockTransport();
    let calls = 0;
    mock.on(RELEASES_PATH, () => {
      calls += 1;
      return { status: 200, headers: rateLimitHeaders({}), body: releasesFixture };
    });
    const { client } = makeClient(mock, db);

    const releases = await client.listReleases("vllm", "star-demo");
    expect(calls).toBe(1);
    expect(releases.map((r) => r.tag)).toEqual(["v2.1.0", "v2.0.0", "v1.9.3", "v0.3.0-rc1"]);
    // v2.1.0 → body 含 BREAKING CHANGE；v2.0.0 → major tag；其余 false
    expect(releases.map((r) => r.breaking)).toEqual([true, true, false, false]);
    expect(releases[0].publishedAt).toBe("2026-09-15T10:00:00Z");
    expect(releases[3].prerelease).toBe(true);

    const recent = await client.listReleases("vllm", "star-demo", { since: "2026-06-01" });
    expect(recent.map((r) => r.tag)).toEqual(["v2.1.0", "v2.0.0"]);
  });
});

describe("重试", () => {
  it("429 按 Retry-After 退避后成功（注入 sleep，不真等）", async () => {
    const { db } = await createTestDb();
    const mock = new MockTransport();
    let calls = 0;
    mock.on(RELEASES_PATH, () => {
      calls += 1;
      if (calls === 1) {
        return {
          status: 429,
          headers: { "retry-after": "2" },
          body: { message: "Too many requests" },
        };
      }
      return { status: 200, headers: rateLimitHeaders({}), body: releasesFixture };
    });
    const { client, sleeps } = makeClient(mock, db);

    const releases = await client.listReleases("vllm", "star-demo");
    expect(calls).toBe(2);
    expect(sleeps).toEqual([2000]); // Retry-After 优先于指数退避
    expect(releases).toHaveLength(4);
    expect(client.quota.used).toBe(2); // 429 与 200 都计入
    expect(client.quota.remaining).toBe(4999);
  });
});

describe("QuotaPool", () => {
  it("remaining 低于阈值 → 等到 reset（注入 clock 计算时长）；健康时立即放行", async () => {
    const t0 = 1_800_000_000_000;
    const sleeps: number[] = [];
    const pool = new QuotaPool({
      now: () => t0,
      sleep: (ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      },
    });

    // 配额吃紧：remaining 50 < 100，reset 在 30s 后
    pool.updateFromResponse(200, {
      "x-ratelimit-limit": "5000",
      "x-ratelimit-remaining": "50",
      "x-ratelimit-reset": String(Math.floor(t0 / 1000) + 30),
    });
    expect(pool.needsWait()).toBe(true);
    const result = await pool.waitForReset();
    expect(result.waited).toBe(true);
    expect(result.sleptMs).toBe(31_000); // 30s + 1s 重置缓冲

    // 恢复健康：remaining 150 ≥ 阈值 → 不等待
    pool.updateFromResponse(200, {
      "x-ratelimit-remaining": "150",
      "x-ratelimit-reset": String(Math.floor(t0 / 1000) + 5),
    });
    const healthy = await pool.waitForReset();
    expect(healthy).toEqual({ waited: false, sleptMs: 0 });
    expect(sleeps).toEqual([31_000]);
  });

  it("304 计入 used 并标记 conditional，不覆盖既有配额值", async () => {
    const pool = new QuotaPool();
    pool.updateFromResponse(200, {
      "x-ratelimit-limit": "5000",
      "x-ratelimit-remaining": "4999",
      "x-ratelimit-reset": "1900000000",
    });
    pool.updateFromResponse(304, {});
    const quota = pool.snapshot();
    expect(quota.used).toBe(2);
    expect(quota.conditionalRequests).toBe(1);
    expect(quota.remaining).toBe(4999);
    expect(quota.limit).toBe(5000);
    expect(quota.resetAt?.toISOString()).toBe(new Date(1_900_000_000 * 1000).toISOString());
  });
});
