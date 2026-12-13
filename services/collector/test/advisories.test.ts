import { describe, expect, it } from "vitest";
import {
  advisories,
  createTestDb,
  repoAdvisories,
  repoDeps,
  repoEvents,
} from "@gitatlas/db";
import { eq, sql } from "drizzle-orm";
import { GitHubClient } from "../src/client.js";
import { MockTransport, rateLimitHeaders } from "../src/transport.js";
import { advisoriesHandler } from "../src/handlers/advisories.js";
import { getCollectTask } from "../src/tasks.js";
import { seedRepo, taskContext } from "./handler-fixtures.js";

const ADVISORIES_PATH = "/advisories";

function advisory(overrides: Record<string, unknown>) {
  return {
    ghsa_id: "GHSA-test-0000",
    cve_id: null,
    summary: "test advisory",
    severity: "high",
    html_url: "https://github.com/advisories/GHSA-test-0000",
    published_at: "2026-11-01T00:00:00Z",
    vulnerabilities: [],
    ...overrides,
  };
}

const lodashAffected = advisory({
  ghsa_id: "GHSA-test-1111",
  severity: "high",
  vulnerabilities: [
    {
      package: { ecosystem: "npm", name: "lodash" },
      vulnerable_version_range: ">= 4.0.0, <= 4.17.23",
      first_patched_version: "4.18.0",
    },
    {
      // affects 可能返回同族包：不得混进本仓库的 lodash 记录
      package: { ecosystem: "npm", name: "lodash-es" },
      vulnerable_version_range: ">= 4.0.0, <= 4.17.23",
      first_patched_version: "4.18.0",
    },
  ],
});

const lodashNotAffected = advisory({
  ghsa_id: "GHSA-test-2222",
  severity: "medium",
  vulnerabilities: [
    {
      package: { ecosystem: "npm", name: "lodash" },
      vulnerable_version_range: "= 4.17.23",
      first_patched_version: "4.18.1",
    },
  ],
});

const leftPadAdvisory = advisory({
  ghsa_id: "GHSA-test-3333",
  severity: "low",
  vulnerabilities: [
    {
      package: { ecosystem: "npm", name: "left-pad" },
      vulnerable_version_range: ">= 1.0.0, < 1.5.0",
      first_patched_version: "1.5.0",
    },
  ],
});

function registerAdvisories(mock: MockTransport, body: (affects: string) => unknown) {
  mock.on(ADVISORIES_PATH, (req) => ({
    status: 200,
    headers: rateLimitHeaders({ remaining: 4000 }),
    body: body(req.url.searchParams.get("affects") ?? ""),
  }));
}

async function seedDeps(
  db: Awaited<ReturnType<typeof createTestDb>>["db"],
  repoId: number,
  rows: Array<{
    ecosystem: string;
    name: string;
    versionReq: string | null;
    resolvedVersion?: string | null;
    depKind?: "prod" | "dev" | "optional";
  }>,
) {
  await db.insert(repoDeps).values(
    rows.map((row) => ({
      repoId,
      ecosystem: row.ecosystem,
      name: row.name,
      versionReq: row.versionReq,
      resolvedVersion: row.resolvedVersion ?? null,
      depKind: row.depKind ?? "prod",
    })),
  );
}

async function tableCounts(db: Awaited<ReturnType<typeof createTestDb>>["db"]) {
  const [advisoryRow] = await db.select({ n: sql<number>`count(*)::int` }).from(advisories);
  const [linkRow] = await db.select({ n: sql<number>`count(*)::int` }).from(repoAdvisories);
  const [eventRow] = await db.select({ n: sql<number>`count(*)::int` }).from(repoEvents);
  return { advisories: advisoryRow.n, links: linkRow.n, events: eventRow.n };
}

describe("advisories handler", () => {
  it("接在 tasks.ts 上（不再走 skeleton）", () => {
    expect(getCollectTask("advisories")?.handler).toBe(advisoriesHandler);
  });

  it("按 repo_deps 的生态+包查询；受影响/未知分别落 status，事件只给 affected", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    await seedDeps(db, repo.id, [
      { ecosystem: "npm", name: "lodash", versionReq: "4.17.20" },
      { ecosystem: "npm", name: "left-pad", versionReq: "^1.0.0" },
      { ecosystem: "unknown-eco", name: "mystery", versionReq: "1.0.0" },
    ]);

    const mock = new MockTransport();
    registerAdvisories(mock, (affects) => {
      if (affects === "lodash") return [lodashAffected, lodashNotAffected];
      if (affects === "left-pad") return [leftPadAdvisory];
      return [];
    });

    const result = await advisoriesHandler(
      taskContext(db, "advisories", repo, { client: new GitHubClient({ transport: mock }) }),
    );

    const details = result.details as Record<string, unknown>;
    expect(details.queries).toBe(2); // unknown-eco 不请求
    expect(details.skippedEcosystems).toEqual(["unknown-eco"]);
    expect(details.advisories).toBe(3);
    expect(details.affected).toBe(1);
    expect(details.unknown).toBe(2);
    expect(await tableCounts(db)).toEqual({ advisories: 3, links: 3, events: 1 });

    const [affected] = await db
      .select()
      .from(repoAdvisories)
      .where(eq(repoAdvisories.advisoryId, "GHSA-test-1111"));
    expect(affected.affected).toBe(true);
    expect(affected.status).toBe("affected");
    expect(affected.patchedIn).toBe("4.18.0");

    // 4.17.20 不在 "= 4.17.23" 内，但比修复版本旧 → 不能判成 patched
    const [unknown] = await db
      .select()
      .from(repoAdvisories)
      .where(eq(repoAdvisories.advisoryId, "GHSA-test-2222"));
    expect(unknown.affected).toBe(false);
    expect(unknown.status).toBe("unknown");
    expect(unknown.patchedIn).toBeNull();

    // ^1.0.0 不是确定版本 → unknown（不猜）
    const [caret] = await db
      .select()
      .from(repoAdvisories)
      .where(eq(repoAdvisories.advisoryId, "GHSA-test-3333"));
    expect(caret.status).toBe("unknown");

    const [advisoryRow] = await db
      .select()
      .from(advisories)
      .where(eq(advisories.id, "GHSA-test-1111"));
    expect(advisoryRow.packageName).toBe("lodash");
    expect(advisoryRow.ecosystem).toBe("npm");
    expect(advisoryRow.severity).toBe("high");
    expect(advisoryRow.affectedRanges).toEqual([">= 4.0.0, <= 4.17.23"]);
    expect(advisoryRow.fixedVersions).toEqual(["4.18.0"]);

    const [event] = await db.select().from(repoEvents);
    expect(event.type).toBe("advisory");
    expect(event.dedupeKey).toBe(`${repo.id}:advisory:GHSA-test-1111`);
  });

  it("精确版本高于修复版本 → status=patched、affected=false", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    await seedDeps(db, repo.id, [{ ecosystem: "npm", name: "lodash", versionReq: "4.18.0" }]);

    const mock = new MockTransport();
    registerAdvisories(mock, () => [lodashAffected]);

    await advisoriesHandler(
      taskContext(db, "advisories", repo, { client: new GitHubClient({ transport: mock }) }),
    );

    const [link] = await db.select().from(repoAdvisories);
    expect(link.affected).toBe(false);
    expect(link.status).toBe("patched");
    expect(link.patchedIn).toBe("4.18.0");
    expect((await db.select().from(repoEvents)).length).toBe(0);
  });

  it("重复跑幂等：三张表行数稳定", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    await seedDeps(db, repo.id, [{ ecosystem: "npm", name: "lodash", versionReq: "4.17.20" }]);

    const mock = new MockTransport();
    registerAdvisories(mock, () => [lodashAffected]);
    const client = new GitHubClient({ transport: mock });

    await advisoriesHandler(taskContext(db, "advisories", repo, { client }));
    const first = await tableCounts(db);
    await advisoriesHandler(taskContext(db, "advisories", repo, { client }));
    expect(await tableCounts(db)).toEqual(first);
    expect(first).toEqual({ advisories: 1, links: 1, events: 1 });
  });

  it("repo_deps 为空 → skipped（不猜依赖）", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const result = await advisoriesHandler(
      taskContext(db, "advisories", repo, { client: new GitHubClient({ transport: new MockTransport() }) }),
    );
    expect(result.skipped).toBe(true);
    expect(result.reason).toContain("repo_deps");
    expect(await tableCounts(db)).toEqual({ advisories: 0, links: 0, events: 0 });
  });

  it("畸形响应（对象而非数组）→ 抛错", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    await seedDeps(db, repo.id, [{ ecosystem: "npm", name: "lodash", versionReq: "4.17.20" }]);

    const mock = new MockTransport();
    registerAdvisories(mock, () => ({ message: "nope" }));

    await expect(
      advisoriesHandler(
        taskContext(db, "advisories", repo, { client: new GitHubClient({ transport: mock }) }),
      ),
    ).rejects.toThrow(/不是数组/);
  });
});
