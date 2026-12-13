import { describe, expect, it } from "vitest";
import { createTestDb, packageMetrics } from "@gitatlas/db";
import { makePkgDownloadsHandler, pkgDownloadsHandler } from "../src/handlers/pkg-downloads.js";
import { getCollectTask } from "../src/tasks.js";
import { mockSourceFetch, seedRepo, taskContext, urlIs } from "./handler-fixtures.js";

const NPM_REGISTRY = "https://registry.npmjs.org/demo-lib";
const NPM_DOWNLOADS = "https://api.npmjs.org/downloads/point/last-month/demo-lib";
const PYPI_REGISTRY = "https://pypi.org/pypi/demo-sdk/json";
const PYPI_DOWNLOADS = "https://pypistats.org/api/packages/demo-sdk/recent";

async function rows(db: Awaited<ReturnType<typeof createTestDb>>["db"]) {
  return db.select().from(packageMetrics);
}

describe("pkg-downloads handler", () => {
  it("接在 tasks.ts 上（不再走 skeleton）", () => {
    expect(getCollectTask("pkg-downloads")?.handler).toBe(pkgDownloadsHandler);
  });

  it("npm 仓库：downloads 写成 downloads_30d，raw 保留关键字段", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db, { name: "demo-lib", primaryLanguage: "TypeScript" });
    const server = mockSourceFetch([
      {
        match: urlIs(NPM_REGISTRY),
        reply: () => ({
          body: { repository: { type: "git", url: "git+https://github.com/acme/demo-lib.git" } },
        }),
      },
      {
        match: urlIs(NPM_DOWNLOADS),
        reply: () => ({
          body: {
            downloads: 1_234_567,
            start: "2026-11-13",
            end: "2026-12-12",
            package: "demo-lib",
          },
        }),
      },
    ]);

    const result = await makePkgDownloadsHandler({ fetch: server.fetch })(
      taskContext(db, "pkg-downloads", repo),
    );

    expect(result.written).toBe(1);
    const details = result.details as { packages: Array<Record<string, unknown>> };
    expect(details.packages[0]).toMatchObject({
      ecosystem: "npm",
      name: "demo-lib",
      downloads30d: 1_234_567,
      source: "npm",
    });

    const [row] = await rows(db);
    expect(row).toMatchObject({
      repoId: repo.id,
      ecosystem: "npm",
      packageName: "demo-lib",
      downloads30d: 1_234_567,
      source: "npm",
    });
    expect(row.raw).toMatchObject({ downloads: 1_234_567, start: "2026-11-13", package: "demo-lib" });
    expect(server.calls).toEqual([NPM_REGISTRY, NPM_DOWNLOADS]);
  });

  it("PyPI 仓库：last_month 换算为 downloads_30d，包名按 PEP 503 规范化", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db, { name: "Demo_SDK", primaryLanguage: "Python" });
    const server = mockSourceFetch([
      {
        match: urlIs(PYPI_REGISTRY),
        reply: () => ({
          body: {
            info: {
              home_page: "",
              project_urls: { Homepage: "https://github.com/acme/Demo_SDK" },
            },
          },
        }),
      },
      {
        match: urlIs(PYPI_DOWNLOADS),
        reply: () => ({
          body: {
            data: { last_day: 100, last_week: 700, last_month: 3_000_000 },
            package: "demo-sdk",
            type: "recent_downloads",
          },
        }),
      },
    ]);

    const result = await makePkgDownloadsHandler({ fetch: server.fetch })(
      taskContext(db, "pkg-downloads", repo),
    );
    expect(result.written).toBe(1);

    const [row] = await rows(db);
    expect(row).toMatchObject({
      repoId: repo.id,
      ecosystem: "pypi",
      packageName: "demo-sdk",
      downloads30d: 3_000_000,
      source: "pypistats",
    });
    expect(row.raw).toMatchObject({ lastMonth: 3_000_000, lastWeek: 700 });
  });

  it("重复跑幂等：一行，值更新", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db, { name: "demo-lib", primaryLanguage: "JavaScript" });

    for (const downloads of [100, 200]) {
      const server = mockSourceFetch([
        {
          match: urlIs(NPM_REGISTRY),
          reply: () => ({
            body: { repository: "git+https://github.com/acme/demo-lib.git" },
          }),
        },
        {
          match: urlIs(NPM_DOWNLOADS),
          reply: () => ({ body: { downloads, start: "2026-11-13", end: "2026-12-12" } }),
        },
      ]);
      await makePkgDownloadsHandler({ fetch: server.fetch })(
        taskContext(db, "pkg-downloads", repo),
      );
    }

    const all = await rows(db);
    expect(all).toHaveLength(1);
    expect(all[0].downloads30d).toBe(200);
  });

  it("404 → skipped，不写 0", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db, { name: "demo-lib", primaryLanguage: "JavaScript" });
    const server = mockSourceFetch([
      {
        match: urlIs(NPM_REGISTRY),
        reply: () => ({ body: { repository: "https://github.com/acme/demo-lib" } }),
      },
      // NPM_DOWNLOADS 未注册 → 404
    ]);

    const result = await makePkgDownloadsHandler({ fetch: server.fetch })(
      taskContext(db, "pkg-downloads", repo),
    );
    expect(result.skipped).toBe(true);
    expect(await rows(db)).toHaveLength(0);
  });

  it("畸形响应（缺少 downloads）→ 抛错，不写半截数据", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db, { name: "demo-lib", primaryLanguage: "JavaScript" });
    const server = mockSourceFetch([
      {
        match: urlIs(NPM_REGISTRY),
        reply: () => ({ body: { repository: "https://github.com/acme/demo-lib" } }),
      },
      { match: urlIs(NPM_DOWNLOADS), reply: () => ({ body: { package: "demo-lib" } }) },
    ]);

    await expect(
      makePkgDownloadsHandler({ fetch: server.fetch })(taskContext(db, "pkg-downloads", repo)),
    ).rejects.toThrow(/缺少 downloads/);
    expect(await rows(db)).toHaveLength(0);
  });
});
