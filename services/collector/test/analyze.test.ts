/**
 * analyze handler：本地工作副本 → 真实分析 → analysis_artifacts + diagram_ir。
 *
 * 所有测试都注入临时 cacheDir：
 * - 有 `acme__demo` 目录时走本地副本（不联网、不 clone）；
 * - 没有时用注入的 clone 模拟失败，断言 skipped 且零写入（绝不写假数据）。
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as nodePath from "node:path";
import { fileURLToPath } from "node:url";

import { analysisArtifacts, createTestDb, diagramIr } from "@gitatlas/db";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { analyzeHandler, createAnalyzeHandler } from "../src/handlers/analyze.js";
import { getCollectTask } from "../src/tasks.js";
import { seedRepo, taskContext } from "./handler-fixtures.js";

const PY_FIXTURE = fileURLToPath(
  new URL("../../../packages/analyzer/test/fixtures/py-app/", import.meta.url),
);

const tempDirs: string[] = [];

function makeCache(checkout: boolean): string {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "gitatlas-analyze-"));
  tempDirs.push(dir);
  if (checkout) {
    fs.cpSync(PY_FIXTURE, nodePath.join(dir, "acme__demo"), { recursive: true });
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

async function tableCounts(db: Awaited<ReturnType<typeof createTestDb>>["db"]) {
  const [artifact] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(analysisArtifacts);
  const [diagram] = await db.select({ n: sql<number>`count(*)::int` }).from(diagramIr);
  return { artifacts: artifact.n, diagrams: diagram.n };
}

describe("analyze handler", () => {
  it("接在 tasks.ts 上（不再走 skeleton）", () => {
    expect(getCollectTask("analyze")?.handler).toBe(analyzeHandler);
  });

  it("分析本地工作副本：6 类 artifact + 3 张图，payload 形状与读取端一致", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const cacheDir = makeCache(true);
    const handler = createAnalyzeHandler({ cacheDir });

    const result = await handler(
      taskContext(db, "analyze", repo, { payload: { commitSha: "deadbeef000" } }),
    );

    expect(result.skipped).toBeUndefined();
    expect(result.written).toBe(9);
    expect(await tableCounts(db)).toEqual({ artifacts: 6, diagrams: 3 });

    const rows = await db.select().from(analysisArtifacts);
    expect(rows.map((row) => row.kind).sort()).toEqual([
      "cycles",
      "flow",
      "key_files",
      "metrics",
      "modules",
      "tech_stack",
    ]);
    expect(rows.every((row) => row.commitSha === "deadbeef000")).toBe(true);
    expect(rows.every((row) => row.version === 1)).toBe(true);

    const byKind = new Map(rows.map((row) => [row.kind, row.payload]));
    const techPayload = (byKind.get("tech_stack") ?? {}) as { items?: Array<{ name: string }> };
    const modulesPayload = (byKind.get("modules") ?? {}) as { modules?: unknown[] };
    const flowPayload = (byKind.get("flow") ?? {}) as { steps?: unknown[] };
    const cyclesPayload = (byKind.get("cycles") ?? {}) as { cycles?: string[][] };
    const keyFilesPayload = (byKind.get("key_files") ?? {}) as {
      keyFiles?: Array<{ path: string }>;
    };
    const metricsPayload = (byKind.get("metrics") ?? {}) as { files?: number };

    expect((techPayload.items ?? []).map((item) => item.name)).toContain("Python");
    expect((modulesPayload.modules ?? []).length).toBe(5);
    expect((flowPayload.steps ?? []).length).toBe(4);
    expect(cyclesPayload.cycles ?? []).toEqual([["shop/domain", "shop/services"]]);
    expect((keyFilesPayload.keyFiles ?? [])[0]?.path).toBe("shop/main.py");
    expect(metricsPayload.files).toBe(12);

    const diagrams = await db.select().from(diagramIr);
    expect(diagrams.map((row) => row.diagramType).sort()).toEqual([
      "c4_component",
      "module_dep",
      "sequence",
    ]);
    const sequence = diagrams.find((row) => row.diagramType === "sequence");
    expect(Array.isArray(sequence?.steps)).toBe(true);
    expect((sequence?.steps as unknown[]).length).toBe(4);
    expect(diagrams.find((row) => row.diagramType === "module_dep")?.steps).toBeNull();
  });

  it("重复跑幂等：artifact 版本递增、diagram 原地 upsert", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const cacheDir = makeCache(true);
    const handler = createAnalyzeHandler({ cacheDir });
    const ctx = () => taskContext(db, "analyze", repo, { payload: { commitSha: "deadbeef000" } });

    await handler(ctx());
    await handler(ctx());

    expect(await tableCounts(db)).toEqual({ artifacts: 12, diagrams: 3 });
    const rows = await db.select().from(analysisArtifacts);
    const versions = new Map<string, number[]>();
    for (const row of rows) {
      versions.set(row.kind, [...(versions.get(row.kind) ?? []), row.version]);
    }
    for (const kind of versions.keys()) {
      expect(versions.get(kind)?.sort()).toEqual([1, 2]);
    }
  });

  it("工作副本缺失且 clone 失败 → skipped，零写入", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const cacheDir = makeCache(false);
    const handler = createAnalyzeHandler({
      cacheDir,
      clone: async () => {
        throw new Error("network down");
      },
    });

    const result = await handler(
      taskContext(db, "analyze", repo, { payload: { commitSha: "deadbeef000" } }),
    );

    expect(result.skipped).toBe(true);
    expect(result.written).toBe(0);
    expect(result.reason).toContain("仓库未 checkout：");
    expect(result.reason).toContain("network down");
    expect(await tableCounts(db)).toEqual({ artifacts: 0, diagrams: 0 });
  });

  it("没有 payload.commitSha 且工作副本无 git HEAD → skipped，零写入", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const cacheDir = makeCache(true);
    const handler = createAnalyzeHandler({ cacheDir });

    const result = await handler(taskContext(db, "analyze", repo));

    expect(result.skipped).toBe(true);
    expect(result.reason).toContain("commit SHA");
    expect(await tableCounts(db)).toEqual({ artifacts: 0, diagrams: 0 });
  });
});
