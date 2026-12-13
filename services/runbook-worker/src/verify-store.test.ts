/**
 * 验证结果落库测试（M3）：upsert 幂等、字段保真、不编造 pass/fail。
 */

import { describe, expect, it } from "vitest";
import { createTestDb, repos, runbookVerifications } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import {
  createVerificationStore,
  normalizeSteps,
  normalizeVerification,
  persistVerification,
  type VerificationStepInput,
} from "./verify-store.js";

const COMMIT = "deadbeefcafebabe";
const REPO_ID = 201;

async function seedRepo(db: Db): Promise<number> {
  const [row] = await db
    .insert(repos)
    .values({ id: REPO_ID, githubId: 9_201, fullName: "acme/runbook-fixture" })
    .returning();
  return row.id;
}

describe("normalizeSteps：字段保真，不编造", () => {
  it("只保留 order/title/status/durationMs/output 五个字段", () => {
    const raw = [
      {
        order: 0,
        title: "install",
        status: "pass",
        durationMs: 120.9,
        output: "ok",
        passed: true,
        exitCode: 0,
        timeout: false,
      },
    ] as unknown as VerificationStepInput[];

    const [step] = normalizeSteps(raw);
    expect(Object.keys(step!)).toEqual(["order", "title", "status", "durationMs", "output"]);
    expect(step).toEqual({
      order: 0,
      title: "install",
      status: "pass",
      durationMs: 120,
      output: "ok",
    });
    // 原始 passed/exitCode/timeout 不会出现在归一化结果里
    expect((step as Record<string, unknown>).passed).toBeUndefined();
    expect((step as Record<string, unknown>).exitCode).toBeUndefined();
    expect((step as Record<string, unknown>).timeout).toBeUndefined();
  });

  it("缺省 order 用下标；缺失 title/duration/output 存 null/空串，不补 0", () => {
    const [step] = normalizeSteps([
      { status: "skipped" },
      { status: "fail", durationMs: Number.NaN },
    ]);
    expect(step).toEqual({
      order: 0,
      title: "",
      status: "skipped",
      durationMs: null,
      output: null,
    });
    const second = normalizeSteps([{ status: "fail", durationMs: Number.NaN }])[0]!;
    expect(second.order).toBe(0);
    expect(second.durationMs).toBeNull();
  });

  it("status 字符串原样保留（不映射成 pass/fail 枚举）", () => {
    const steps = normalizeSteps([
      { status: "npm ERR! code ELIFECYCLE" },
      { status: "timeout waiting for port 3000" },
      { status: "HTTP 200" },
    ]);
    expect(steps.map((s) => s.status)).toEqual([
      "npm ERR! code ELIFECYCLE",
      "timeout waiting for port 3000",
      "HTTP 200",
    ]);
  });

  it("normalizeVerification：sandbox/result 缺省为 null，verifiedAt 可字符串", () => {
    const normalized = normalizeVerification({
      repoId: REPO_ID,
      commitSha: COMMIT,
      grade: "B",
      steps: [{ status: "pass" }],
      verifiedAt: "2026-12-13T12:00:00.000Z",
    });
    expect(normalized.sandbox).toBeNull();
    expect(normalized.result).toBeNull();
    expect(normalized.verifiedAt).toBeInstanceOf(Date);
    expect(normalized.verifiedAt.toISOString()).toBe("2026-12-13T12:00:00.000Z");
  });
});

describe("persistVerification：upsert 幂等", () => {
  it("首次写入字段完整落库", async () => {
    const { db } = await createTestDb();
    const repoId = await seedRepo(db);

    const row = await persistVerification(db, {
      repoId,
      commitSha: COMMIT,
      grade: "A",
      sandbox: "e2b",
      result: "HTTP 200 · 首页截图已存",
      steps: [
        { order: 0, title: "install", status: "pass", durationMs: 120, output: "ok" },
        { order: 1, title: "run", status: "pass", durationMs: 80, output: "server up" },
      ],
      verifiedAt: "2026-12-13T12:00:00.000Z",
    });

    expect(row.repoId).toBe(repoId);
    expect(row.commitSha).toBe(COMMIT);
    expect(row.grade).toBe("A");
    expect(row.sandbox).toBe("e2b");
    expect(row.result).toContain("HTTP 200");
    expect(row.steps).toEqual([
      { order: 0, title: "install", status: "pass", durationMs: 120, output: "ok" },
      { order: 1, title: "run", status: "pass", durationMs: 80, output: "server up" },
    ]);
    expect(row.verifiedAt).toBeInstanceOf(Date);
    expect(await db.select().from(runbookVerifications)).toHaveLength(1);
  });

  it("同一 repo+commit 重复落库：只有一行，字段被更新", async () => {
    const { db } = await createTestDb();
    const repoId = await seedRepo(db);

    await persistVerification(db, {
      repoId, commitSha: COMMIT, grade: "C", sandbox: "mock",
      result: "step failed", steps: [{ order: 0, title: "install", status: "npm ERR!", durationMs: 90 }],
      verifiedAt: "2026-12-13T12:00:00.000Z",
    });
    await persistVerification(db, {
      repoId, commitSha: COMMIT, grade: "A", sandbox: "e2b",
      result: "HTTP 200", steps: [{ order: 0, title: "install", status: "pass", durationMs: 60, output: "ok" }],
      verifiedAt: "2026-12-13T13:00:00.000Z",
    });

    const rows = await db.select().from(runbookVerifications);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.grade).toBe("A");
    expect(rows[0]!.sandbox).toBe("e2b");
    expect(rows[0]!.result).toBe("HTTP 200");
    expect((rows[0]!.steps as Array<{ status: string }>)[0]!.status).toBe("pass");
    expect(rows[0]!.verifiedAt.toISOString()).toBe("2026-12-13T13:00:00.000Z");
  });

  it("不同 commit 产生不同证据行", async () => {
    const { db } = await createTestDb();
    const repoId = await seedRepo(db);

    await persistVerification(db, { repoId, commitSha: "aaaaaaa1111", grade: "B", steps: [] });
    await persistVerification(db, { repoId, commitSha: "bbbbbbb2222", grade: "D", steps: [] });

    const rows = await db.select().from(runbookVerifications);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.commitSha).sort()).toEqual(["aaaaaaa1111", "bbbbbbb2222"]);
  });

  it("factory 绑定的持久化器与独立函数行为一致", async () => {
    const { db } = await createTestDb();
    const repoId = await seedRepo(db);
    const store = createVerificationStore(db);

    await store.persist({
      repoId, commitSha: COMMIT, grade: "B", sandbox: "mock",
      result: "manual config required", steps: [{ order: 0, title: "config", status: "skipped" }],
    });
    const [row] = await db.select().from(runbookVerifications);
    expect(row!.grade).toBe("B");
    expect(row!.sandbox).toBe("mock");
    expect((row!.steps as Array<{ status: string }>)[0]!.status).toBe("skipped");
    expect(store.normalize({ repoId, commitSha: COMMIT, grade: "B", steps: [] }).steps).toEqual([]);
  });
});
