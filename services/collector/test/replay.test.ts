import { describe, expect, it } from "vitest";
import { collectionRuns, createTestDb, deadLetters } from "@gitatlas/db";
import { replayDeadLetter } from "../src/replay.js";
import type { RunRecord } from "../src/runner.js";

function runRecord(patch: Partial<RunRecord> = {}): RunRecord {
  return {
    runId: 901,
    task: "repo-snapshot",
    status: "ok",
    attempts: 1,
    durationMs: 12,
    etagHit: false,
    costRequests: 1,
    errorKind: null,
    errorMessage: null,
    httpStatus: null,
    repoFullName: "vllm/star-demo",
    written: 1,
    ...patch,
  };
}

async function seedLetter(
  db: Awaited<ReturnType<typeof createTestDb>>["db"],
  patch: Partial<typeof deadLetters.$inferInsert> = {},
) {
  const [row] = await db
    .insert(deadLetters)
    .values({
      task: "repo-snapshot",
      payload: { repoFullName: "vllm/star-demo", options: { maxPages: 2 } },
      errorKind: "source_unavailable",
      errorMessage: "upstream down",
      attempts: 3,
      ...patch,
    })
    .returning();
  return row;
}

describe("死信重放", () => {
  it("第一次重放执行任务并写 replayedRunId，第二次返回 already_replayed 且不再执行", async () => {
    const { db } = await createTestDb();
    const letter = await seedLetter(db);
    // replayed_run_id 是指向 collection_runs 的外键：重放必须真的留下运行记录
    const [run] = await db
      .insert(collectionRuns)
      .values({
        task: "repo-snapshot",
        status: "ok",
        startedAt: new Date(),
        finishedAt: new Date(),
        durationMs: 1,
      })
      .returning();
    let calls = 0;
    const deps = {
      db,
      run: async () => {
        calls += 1;
        return runRecord({ runId: run.id });
      },
      now: () => new Date("2026-12-13T09:00:00Z"),
    };

    const first = await replayDeadLetter(deps, letter.id);
    expect(first).toMatchObject({ status: "replayed", deadLetterId: letter.id });

    const [afterFirst] = await db.select().from(deadLetters);
    expect(afterFirst).toMatchObject({ resolved: true, replayedRunId: run.id });
    expect(afterFirst.replayedAt?.toISOString()).toBe("2026-12-13T09:00:00.000Z");

    const second = await replayDeadLetter(deps, letter.id);
    expect(second).toMatchObject({ status: "already_replayed", runId: run.id });
    expect(calls).toBe(1);
  });

  it("重放失败会撤销认领，死信保持未处理可再试", async () => {
    const { db } = await createTestDb();
    const letter = await seedLetter(db);
    const failed = await replayDeadLetter(
      {
        db,
        run: async () =>
          runRecord({ runId: 88, status: "failed", attempts: 5, errorKind: "source_unavailable" }),
      },
      letter.id,
    );
    expect(failed.status).toBe("failed");

    const [after] = await db.select().from(deadLetters);
    expect(after).toMatchObject({ resolved: false, replayedRunId: null, replayedAt: null });
  });

  it("任务已从注册表移除时撤销认领并返回 unknown_task", async () => {
    const { db } = await createTestDb();
    const letter = await seedLetter(db, { task: "ghost-task" });
    const outcome = await replayDeadLetter(
      { db, run: async () => runRecord() },
      letter.id,
    );
    expect(outcome).toMatchObject({ status: "unknown_task", task: "ghost-task" });
    const [after] = await db.select().from(deadLetters);
    expect(after.resolved).toBe(false);
  });

  it("不存在的死信返回 not_found", async () => {
    const { db } = await createTestDb();
    expect(await replayDeadLetter({ db, run: async () => runRecord() }, 9999)).toEqual({
      status: "not_found",
      deadLetterId: 9999,
    });
  });
});
