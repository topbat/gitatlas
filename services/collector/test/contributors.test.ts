import { describe, expect, it } from "vitest";
import { contributorStats, contributors, createTestDb, metricsDaily, repos } from "@gitatlas/db";
import { eq, sql } from "drizzle-orm";
import { GitHubClient } from "../src/client.js";
import { MockTransport } from "../src/transport.js";
import { contributorsHandler, makeContributorsHandler } from "../src/handlers/contributors.js";
import { getCollectTask } from "../src/tasks.js";
import { NOW, seedRepo, taskContext } from "./handler-fixtures.js";

const CONTRIBUTORS_PATH = "/repos/acme/demo/contributors";

const page1 = [
  { login: "alice", avatar_url: "https://avatars.example/alice.png", contributions: 40 },
  { login: "bob", contributions: 30 },
  { login: "carol", contributions: 20 },
  {
    login: null,
    type: "Anonymous",
    name: "Dave",
    email: "dave@example.com",
    contributions: 10,
  },
];
const page2 = [{ login: "erin", contributions: 5 }];

function registerPaged(mock: MockTransport, options: { pages?: 1 | 2 } = {}) {
  const pages = options.pages ?? 2;
  mock.on(CONTRIBUTORS_PATH, (req) => {
    const page = Number(req.url.searchParams.get("page") ?? "1");
    const headers: Record<string, string> = {};
    if (page === 1 && pages === 2) {
      headers.link = `<https://api.github.com${CONTRIBUTORS_PATH}?per_page=100&anon=1&page=2>; rel="next"`;
    }
    return { status: 200, headers, body: page === 1 ? page1 : page2 };
  });
}

function clientWith(mock: MockTransport) {
  return new GitHubClient({ transport: mock });
}

async function seedCommits(db: Awaited<ReturnType<typeof createTestDb>>["db"], repoId: number) {
  const day = (daysAgo: number) =>
    new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);
  await db.insert(metricsDaily).values([
    { repoId, dt: day(0), commits: 3 },
    { repoId, dt: day(40), commits: 5 },
    // 90 天窗口外：不得计入 commits_90d
    { repoId, dt: day(120), commits: 50 },
  ]);
}

async function counts(db: Awaited<ReturnType<typeof createTestDb>>["db"]) {
  const [contributorRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(contributors);
  const [statsRow] = await db.select({ n: sql<number>`count(*)::int` }).from(contributorStats);
  return { contributors: contributorRow.n, stats: statsRow.n };
}

describe("contributors handler", () => {
  it("接在 tasks.ts 上（不再走 skeleton）", () => {
    expect(getCollectTask("contributors")?.handler).toBe(contributorsHandler);
  });

  it("两页贡献者入库；commits90d / top1_share / bus factor 按口径计算", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    await seedCommits(db, repo.id);
    const mock = new MockTransport();
    registerPaged(mock);

    const result = await contributorsHandler(
      taskContext(db, "contributors", repo, { client: clientWith(mock) }),
    );

    expect(result.skipped).toBeUndefined();
    expect(result.written).toBe(6); // 5 名贡献者 + 1 行 stats
    const details = result.details as Record<string, unknown>;
    expect(details.status).toBe("ok");
    expect(details.pages).toBe(2);
    expect(details.windowStart).toBe("2026-12-07");

    const rows = await db.select().from(contributors).where(eq(contributors.repoId, repo.id));
    expect(rows).toHaveLength(5);
    // 匿名贡献者用邮箱做稳定主键，避免重复行
    const anon = rows.find((row) => row.login === "anon:dave@example.com");
    expect(anon?.commits).toBe(10);
    expect(anon?.avatarUrl).toBeNull();
    expect(rows.find((row) => row.login === "alice")?.avatarUrl).toBe(
      "https://avatars.example/alice.png",
    );

    const [stats] = await db
      .select()
      .from(contributorStats)
      .where(eq(contributorStats.repoId, repo.id));
    expect(stats.windowStart).toBe("2026-12-07");
    expect(stats.totalContributors).toBe(5);
    expect(stats.commits90d).toBe(8); // 3 + 5，120 天前的 50 不计
    // REST 端点不提供提交时间：active90d 必须是 null 而不是 0
    expect(stats.active90d).toBeNull();
    expect(stats.top1Share).toBeCloseTo(40 / 105, 6);
    // 40/105 < 50%，累计到 bob（70/105）才过半 → 2
    expect(stats.busFactor).toBe(2);
    expect(stats.prMergeMedianH).toBeNull();
  });

  it("重复跑幂等：行数稳定，stats 仍是一行", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const mock = new MockTransport();
    registerPaged(mock);
    const handler = makeContributorsHandler();

    await handler(taskContext(db, "contributors", repo, { client: clientWith(mock) }));
    const first = await counts(db);
    await handler(taskContext(db, "contributors", repo, { client: clientWith(mock) }));
    expect(await counts(db)).toEqual(first);
    expect(first).toEqual({ contributors: 5, stats: 1 });
  });

  it("404（空仓库）→ skipped，不写任何行", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const mock = new MockTransport();
    mock.on(CONTRIBUTORS_PATH, () => ({
      status: 404,
      body: { message: "No contributors found" },
    }));

    const result = await contributorsHandler(
      taskContext(db, "contributors", repo, { client: clientWith(mock) }),
    );
    expect(result.skipped).toBe(true);
    expect(await counts(db)).toEqual({ contributors: 0, stats: 0 });
  });

  it("畸形响应（对象而非数组）→ 抛错让 runner 记 failed", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const mock = new MockTransport();
    mock.on(CONTRIBUTORS_PATH, () => ({ status: 200, body: { message: "nope" } }));

    await expect(
      contributorsHandler(taskContext(db, "contributors", repo, { client: clientWith(mock) })),
    ).rejects.toThrow(/不是数组/);
  });

  it("分页被上限截断：按已取页入库、details.partial，且 total 不写成下界", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const mock = new MockTransport();
    registerPaged(mock);
    const handler = makeContributorsHandler({ maxPages: 1 });

    const result = await handler(
      taskContext(db, "contributors", repo, { client: clientWith(mock) }),
    );
    const details = result.details as Record<string, unknown>;
    expect(details.partial).toBe(true);
    expect(details.status).toBe("partial");
    expect(details.contributors).toBe(4);

    const rows = await db.select().from(contributors).where(eq(contributors.repoId, repo.id));
    expect(rows).toHaveLength(4);
    const [stats] = await db
      .select()
      .from(contributorStats)
      .where(eq(contributorStats.repoId, repo.id));
    expect(stats.totalContributors).toBeNull();
    expect(await db.select().from(repos)).toHaveLength(1);
  });
});
