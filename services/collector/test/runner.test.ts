import { describe, expect, it } from "vitest";
import { createTestDb, collectionRuns, deadLetters, githubEtags, metricsDaily, releases, repoEvents, repos } from "@gitatlas/db";
import { GitHubApiError, GitHubClient, type CollectorDb } from "../src/client.js";
import { DbEtagStore } from "../src/etag.js";
import { MockTransport, rateLimitHeaders } from "../src/transport.js";
import {
  classifyError,
  backoffDelay,
  runTask,
  shouldRetry,
  TaskTimeoutError,
  type RunnerOptions,
} from "../src/runner.js";
import type { TaskDefinition, TaskHandler } from "../src/task-types.js";
import { getCollectTask } from "../src/tasks.js";
import {
  RELEASES_PATH,
  registerRepoMeta,
  rawRepo,
  releasesFixture,
} from "./fixtures.js";

const noSleep = () => Promise.resolve();

function makeClient(mock: MockTransport, db: CollectorDb, etagStore?: DbEtagStore) {
  return new GitHubClient({
    transport: mock,
    db,
    etagStore,
    retry: { sleep: noSleep },
    quota: { sleep: noSleep },
  });
}

/** 用真实任务规格做底，只替换 handler/超时，保证重试字段与生产一致。 */
function makeTask(handler: TaskHandler, overrides: Partial<TaskDefinition> = {}): TaskDefinition {
  const base = getCollectTask("releases")!;
  return {
    ...base,
    requiresRepo: false,
    timeoutMs: 500,
    retry: { maxAttempts: 3, baseDelayMs: 100, maxDelayMs: 1_000, jitter: 0.25 },
    ...overrides,
    handler,
  };
}

function runnerFor(db: CollectorDb, client: GitHubClient, overrides: Partial<RunnerOptions> = {}): RunnerOptions {
  return { db, client, sleep: noSleep, random: () => 0.5, ...overrides };
}

describe("错误分类", () => {
  it("把 GitHub/网络/解析异常折叠成 7 类", () => {
    expect(classifyError(new GitHubApiError(429, "u", ""))).toMatchObject({
      kind: "rate_limit",
      httpStatus: 429,
    });
    expect(classifyError(new GitHubApiError(403, "u", "rate limit exceeded"))).toMatchObject({
      kind: "rate_limit",
    });
    expect(classifyError(new GitHubApiError(403, "u", "forbidden"))).toMatchObject({ kind: "auth" });
    expect(classifyError(new GitHubApiError(401, "u", ""))).toMatchObject({ kind: "auth" });
    expect(classifyError(new GitHubApiError(404, "u", ""))).toMatchObject({ kind: "not_found" });
    expect(classifyError(new GitHubApiError(503, "u", ""))).toMatchObject({
      kind: "source_unavailable",
      httpStatus: 503,
    });
    expect(classifyError(new GitHubApiError(422, "u", ""))).toMatchObject({ kind: "parse_error" });
    expect(classifyError(new SyntaxError("bad json"))).toMatchObject({ kind: "parse_error" });
    expect(classifyError(new TaskTimeoutError(10))).toMatchObject({ kind: "timeout" });
    expect(classifyError(new TypeError("fetch failed"))).toMatchObject({
      kind: "source_unavailable",
    });
    expect(classifyError(new Error("boom"))).toMatchObject({ kind: "unknown" });
  });

  it("只有瞬时错误值得重试", () => {
    expect(shouldRetry("rate_limit")).toBe(true);
    expect(shouldRetry("source_unavailable")).toBe(true);
    expect(shouldRetry("timeout")).toBe(true);
    expect(shouldRetry("not_found")).toBe(false);
    expect(shouldRetry("auth")).toBe(false);
    expect(shouldRetry("parse_error")).toBe(false);
  });

  it("指数退避 + 抖动可复现", () => {
    const policy = { baseDelayMs: 100, maxDelayMs: 1_000, jitter: 0.25 };
    expect(backoffDelay(1, policy, () => 0.5)).toBe(100);
    expect(backoffDelay(2, policy, () => 0.5)).toBe(200);
    expect(backoffDelay(5, policy, () => 0.5)).toBe(1_000); // 封顶
    expect(backoffDelay(1, policy, () => 0)).toBe(75);
    expect(backoffDelay(1, policy, () => 1)).toBe(125);
  });
});

describe("runTask：重试与运行记录", () => {
  it("瞬时失败两次后成功：attempts=3，只写一行 ok", async () => {
    const { db } = await createTestDb();
    const mock = new MockTransport();
    const client = makeClient(mock, db);
    let calls = 0;
    const sleeps: number[] = [];
    const task = makeTask(async () => {
      calls += 1;
      if (calls < 3) throw new GitHubApiError(503, "u", "upstream down");
      return { written: 7 };
    });

    const record = await runTask(
      runnerFor(db, client, {
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      }),
      { task, repoFullName: "vllm/star-demo" },
    );

    expect(calls).toBe(3);
    expect(record).toMatchObject({ status: "ok", attempts: 3, written: 7 });
    // 100ms → 200ms（抖动 0.5 时等于基准）
    expect(sleeps).toEqual([100, 200]);
    const runs = await db.select().from(collectionRuns);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ task: "releases", status: "ok", attempts: 3 });
    expect(await db.select().from(deadLetters)).toHaveLength(0);
  });

  it("确定性错误不重试（404 只跑一次）", async () => {
    const { db } = await createTestDb();
    const client = makeClient(new MockTransport(), db);
    let calls = 0;
    const task = makeTask(async () => {
      calls += 1;
      throw new GitHubApiError(404, "u", "not found");
    });

    const record = await runTask(runnerFor(db, client), { task });
    expect(calls).toBe(1);
    expect(record).toMatchObject({ status: "failed", errorKind: "not_found", attempts: 1 });
  });

  it("终态失败写 dead_letters，保留原始 payload 以便重放", async () => {
    const { db } = await createTestDb();
    const client = makeClient(new MockTransport(), db);
    const task = makeTask(async () => {
      throw new GitHubApiError(500, "u", "server error");
    });

    const record = await runTask(
      runnerFor(db, client),
      { task, repoFullName: "vllm/star-demo", payload: { maxPages: 2 } },
    );

    expect(record).toMatchObject({ status: "failed", errorKind: "source_unavailable", attempts: 3 });
    const letters = await db.select().from(deadLetters);
    expect(letters).toHaveLength(1);
    expect(letters[0].payload).toEqual({
      repoFullName: "vllm/star-demo",
      options: { maxPages: 2 },
    });
    expect(letters[0]).toMatchObject({ resolved: false, attempts: 3, replayedRunId: null });
  });

  it("超时按 timeout 分类并写失败记录", async () => {
    const { db } = await createTestDb();
    const client = makeClient(new MockTransport(), db);
    const task = makeTask(() => new Promise(() => {}), {
      timeoutMs: 10,
      retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1, jitter: 0 },
    });

    const record = await runTask(runnerFor(db, client), { task });
    expect(record).toMatchObject({ status: "failed", errorKind: "timeout" });
  });

  it("配额降级时跳过：status=skipped、无死信、attempts=0", async () => {
    const { db } = await createTestDb();
    const client = makeClient(new MockTransport(), db);
    let called = false;
    const task = makeTask(async () => {
      called = true;
      return {};
    });

    const record = await runTask(
      runnerFor(db, client, {
        quotaGate: async () => ({
          allowed: false,
          level: "warn",
          ratio: 0.86,
          reason: "配额水位 86%：暂停 P2 任务",
        }),
      }),
      { task },
    );

    expect(called).toBe(false);
    expect(record).toMatchObject({ status: "skipped", attempts: 0 });
    expect(record.errorMessage).toContain("86%");
    expect(await db.select().from(deadLetters)).toHaveLength(0);
  });

  it("缺仓库上下文 → not_found，不执行 handler", async () => {
    const { db } = await createTestDb();
    const client = makeClient(new MockTransport(), db);
    const task = makeTask(async () => ({}), { requiresRepo: true });

    const record = await runTask(runnerFor(db, client), { task, repoFullName: "ghost/missing" });
    expect(record).toMatchObject({ status: "failed", errorKind: "not_found" });
  });
});

describe("ETag：304 不消耗配额", () => {
  it("进程重启后 DB 账本命中 304：etagHit=true、costRequests=0", async () => {
    const { db } = await createTestDb();
    const mock = new MockTransport();
    registerRepoMeta(mock, rawRepo(), 'W/"meta-v1"');

    // 第一次：冷启动，必然 200
    const client1 = makeClient(mock, db, new DbEtagStore(db));
    const first = await runTask(
      runnerFor(db, client1),
      { task: getCollectTask("repo-snapshot")!, repoFullName: "vllm/star-demo" },
    );
    expect(first).toMatchObject({ status: "ok", etagHit: false, costRequests: 1 });

    // 模拟进程重启：新 client（内存缓存为空），只共享 DB 账本
    const client2 = makeClient(mock, db, new DbEtagStore(db));
    const second = await runTask(
      runnerFor(db, client2),
      { task: getCollectTask("repo-snapshot")!, repoFullName: "vllm/star-demo" },
    );
    expect(second).toMatchObject({ status: "ok", etagHit: true, costRequests: 0 });

    // 主档只有一行；当日 metrics_daily 也幂等
    expect(await db.select().from(repos)).toHaveLength(1);
    expect(await db.select().from(metricsDaily)).toHaveLength(1);
    // ETag 凭据落在 DB，跨进程仍可用
    const etags = await db.select().from(githubEtags);
    expect(etags).toHaveLength(1);
    expect(etags[0]).toMatchObject({ repoFullName: "vllm/star-demo", resource: "repo" });
    const runs = await db.select().from(collectionRuns);
    expect(runs.map((run) => run.costRequests)).toEqual([1, 0]);
  });

  it("release 事件按 tag 去重：同一 release 重复采集不会发两条事件", async () => {
    const { db } = await createTestDb();
    const mock = new MockTransport();
    registerRepoMeta(mock, rawRepo(), 'W/"meta-v1"');
    mock.on(RELEASES_PATH, () => ({
      status: 200,
      headers: { ...rateLimitHeaders({}), etag: 'W/"releases-v1"' },
      body: releasesFixture,
    }));
    const client = makeClient(mock, db, new DbEtagStore(db));

    // 先让仓库入库
    await runTask(runnerFor(db, client), {
      task: getCollectTask("repo-snapshot")!,
      repoFullName: "vllm/star-demo",
    });
    const task = getCollectTask("releases")!;
    await runTask(runnerFor(db, client), { task, repoFullName: "vllm/star-demo" });
    await runTask(runnerFor(db, client), { task, repoFullName: "vllm/star-demo" });

    expect(await db.select().from(releases)).toHaveLength(4);
    const events = await db.select().from(repoEvents);
    expect(events.filter((event) => event.type === "release")).toHaveLength(4);
  });
});
