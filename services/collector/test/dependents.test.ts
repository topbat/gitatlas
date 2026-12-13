import { describe, expect, it } from "vitest";
import { createTestDb, dependentsCount } from "@gitatlas/db";
import { eq, sql } from "drizzle-orm";
import { dependentsHandler, makeDependentsHandler } from "../src/handlers/dependents.js";
import { getCollectTask } from "../src/tasks.js";
import { mockSourceFetch, seedRepo, taskContext, urlIs } from "./handler-fixtures.js";

const REGISTRY = "https://pypi.org/pypi/demo/json";
const USAGE = "https://repos.ecosyste.ms/api/v1/usage/pypi/demo";

function usageServer(count: unknown = 42) {
  return mockSourceFetch([
    {
      match: urlIs(REGISTRY),
      reply: () => ({ body: { info: { home_page: "https://github.com/acme/demo" } } }),
    },
    {
      match: urlIs(USAGE),
      reply: () => ({ body: { ecosystem: "pypi", name: "demo", dependents_count: count } }),
    },
  ]);
}

async function rows(db: Awaited<ReturnType<typeof createTestDb>>["db"]) {
  return db.select().from(dependentsCount);
}

describe("dependents handler", () => {
  it("接在 tasks.ts 上（不再走 skeleton）", () => {
    expect(getCollectTask("dependents")?.handler).toBe(dependentsHandler);
  });

  it("ecosyste.ms usage 端点入库：source / count / CC BY-SA 许可说明", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = usageServer(5470);
    const handler = makeDependentsHandler({ fetch: server.fetch });

    const result = await handler(taskContext(db, "dependents", repo));

    expect(result.skipped).toBeUndefined();
    expect(result.written).toBe(1);
    const details = result.details as Record<string, unknown>;
    expect(details.status).toBe("ok");
    expect(details.ecosystem).toBe("pypi");
    expect(details.package).toBe("demo");
    expect(details.dependents).toBe(5470);

    const [row] = await rows(db);
    expect(row).toMatchObject({
      repoId: repo.id,
      source: "ecosyste.ms",
      count: 5470,
    });
    expect(row.licenseNote).toContain("CC BY-SA 4.0");
    expect(row.fetchedAt).toBeInstanceOf(Date);
    // 先校验 registry 归属，再查 usage：两次请求都不能省
    expect(server.calls).toEqual([REGISTRY, USAGE]);
  });

  it("重复跑幂等：只有一行，count 更新为新值", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);

    await makeDependentsHandler({ fetch: usageServer(42).fetch })(
      taskContext(db, "dependents", repo),
    );
    await makeDependentsHandler({ fetch: usageServer(43).fetch })(
      taskContext(db, "dependents", repo),
    );

    const all = await rows(db);
    expect(all).toHaveLength(1);
    expect(all[0].count).toBe(43);
    const [agg] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(dependentsCount)
      .where(eq(dependentsCount.repoId, repo.id));
    expect(agg.n).toBe(1);
  });

  it("404 → skipped，不写 0", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = mockSourceFetch([
      {
        match: urlIs(REGISTRY),
        reply: () => ({ body: { info: { home_page: "https://github.com/acme/demo" } } }),
      },
      // USAGE 未注册 → mock 返回 404（与真实上游「没有该包」一致）
    ]);

    const result = await makeDependentsHandler({ fetch: server.fetch })(
      taskContext(db, "dependents", repo),
    );

    expect(result.skipped).toBe(true);
    expect(result.reason).toContain("没有");
    expect(await rows(db)).toHaveLength(0);
  });

  it("响应缺少 dependents_count → skipped（没有数据不是 0）", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = mockSourceFetch([
      {
        match: urlIs(REGISTRY),
        reply: () => ({ body: { info: { home_page: "https://github.com/acme/demo" } } }),
      },
      {
        match: urlIs(USAGE),
        // 字段整体缺失（而不是 0）：源尚未索引该包
        reply: () => ({ body: { ecosystem: "pypi", name: "demo" } }),
      },
    ]);

    const result = await makeDependentsHandler({ fetch: server.fetch })(
      taskContext(db, "dependents", repo),
    );
    expect(result.skipped).toBe(true);
    expect(await rows(db)).toHaveLength(0);
  });

  it("畸形响应（数组）与非法 count → 抛错，让 runner 记 failed + DLQ", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);

    const arrayBody = mockSourceFetch([
      {
        match: urlIs(REGISTRY),
        reply: () => ({ body: { info: { home_page: "https://github.com/acme/demo" } } }),
      },
      { match: urlIs(USAGE), reply: () => ({ body: [1, 2, 3] }) },
    ]);
    await expect(
      makeDependentsHandler({ fetch: arrayBody.fetch })(taskContext(db, "dependents", repo)),
    ).rejects.toThrow(/不是对象/);

    const negativeCount = usageServer(-1);
    await expect(
      makeDependentsHandler({ fetch: negativeCount.fetch })(taskContext(db, "dependents", repo)),
    ).rejects.toThrow(/非负整数/);

    expect(await rows(db)).toHaveLength(0);
  });

  it("包归属对不上 → skipped，且不请求 usage 端点", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = mockSourceFetch([
      {
        match: urlIs(REGISTRY),
        reply: () => ({ body: { info: { home_page: "https://github.com/someone/else" } } }),
      },
    ]);

    const result = await makeDependentsHandler({ fetch: server.fetch })(
      taskContext(db, "dependents", repo),
    );
    expect(result.skipped).toBe(true);
    expect(server.calls).toEqual([REGISTRY]);
    expect(await rows(db)).toHaveLength(0);
  });

  it("语言不在 npm/PyPI 范围 → skipped（不猜包名）", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db, { primaryLanguage: "Go" });
    const server = mockSourceFetch([]);

    const result = await makeDependentsHandler({ fetch: server.fetch })(
      taskContext(db, "dependents", repo),
    );
    expect(result.skipped).toBe(true);
    expect(server.calls).toEqual([]);
    expect(await rows(db)).toHaveLength(0);
  });

  it("payload.package 显式指定时跳过 registry 校验", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = mockSourceFetch([
      {
        match: urlIs("https://repos.ecosyste.ms/api/v1/usage/npm/left-pad"),
        reply: () => ({ body: { ecosystem: "npm", name: "left-pad", dependents_count: 12 } }),
      },
    ]);

    const result = await makeDependentsHandler({ fetch: server.fetch })(
      taskContext(db, "dependents", repo, {
        payload: { package: { ecosystem: "npm", name: "left-pad" } },
      }),
    );
    expect(result.written).toBe(1);
    expect(server.calls).toEqual(["https://repos.ecosyste.ms/api/v1/usage/npm/left-pad"]);
    expect((await rows(db))[0].count).toBe(12);
  });
});
