import { describe, expect, it } from "vitest";
import { createCollectorScheduler, type BullmqModule } from "../src/scheduler.js";
import { getCollectTask } from "../src/tasks.js";
import type { TaskDefinition } from "../src/task-types.js";

/** 单任务即可验证节拍与生命周期；完整 14 项由 tasks.test.ts 覆盖。 */
function singleTask(crons: string[]): TaskDefinition {
  const base = getCollectTask("releases")!;
  return { ...base, crons, handler: async () => ({}) };
}

describe("scheduler（进程内兜底）", () => {
  it("按 cron 注册定时器；触发后执行 run 并重排；stop 清空", async () => {
    const task = singleTask(["*/15 * * * *"]);
    const timers: { fn: () => void; ms: number }[] = [];
    const cleared: unknown[] = [];
    let runs = 0;
    const scheduler = await createCollectorScheduler({
      tasks: [task],
      run: async () => {
        runs += 1;
      },
      now: () => new Date("2026-12-13T10:07:00Z"),
      setTimeoutFn: (fn, ms) => {
        const timer = { fn, ms };
        timers.push(timer);
        return timer;
      },
      clearTimeoutFn: (handle) => cleared.push(handle),
    });

    expect(scheduler.mode).toBe("in-memory");
    await scheduler.start();
    expect(scheduler.isRunning()).toBe(true);
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(8 * 60_000); // 10:07 → 10:15
    expect(scheduler.nextRuns()).toEqual([
      { task: "releases", cron: "*/15 * * * *", nextRun: "2026-12-13T10:15:00.000Z" },
    ]);

    timers[0].fn();
    await new Promise((resolve) => setImmediate(resolve));
    expect(runs).toBe(1);
    expect(timers).toHaveLength(2); // 执行完成后重排

    await scheduler.stop();
    expect(scheduler.isRunning()).toBe(false);
    expect(cleared).toHaveLength(1); // 只剩重排后的那个定时器（第一个触发时已摘除）
  });
});

describe("scheduler（BullMQ 模式）", () => {
  it("注册 repeatable job、worker 消费同一批 handler；stop 关闭 worker 与 queue", async () => {
    const task = singleTask(["*/15 * * * *", "0 3 * * *"]);
    const added: { name: string; repeat: unknown }[] = [];
    let workerProcessor: ((job: { name: string }) => Promise<unknown>) | null = null;
    const closed: string[] = [];

    class FakeQueue {
      constructor(readonly name: string) {}
      async add(name: string, _data: unknown, options: { repeat: unknown }) {
        added.push({ name, repeat: options.repeat });
        return {};
      }
      async close() {
        closed.push(`queue:${this.name}`);
      }
    }
    class FakeWorker {
      constructor(
        readonly name: string,
        processor: (job: { name: string }) => Promise<unknown>,
      ) {
        workerProcessor = processor;
      }
      on() {}
      async close() {
        closed.push(`worker:${this.name}`);
      }
    }
    const fakeModule: BullmqModule = {
      Queue: FakeQueue as unknown as BullmqModule["Queue"],
      Worker: FakeWorker as unknown as BullmqModule["Worker"],
    };

    const scheduler = await createCollectorScheduler({
      tasks: [task],
      run: async (definition) => ({ ran: definition.name }),
      redisUrl: "redis://localhost:6379",
      queueName: "collect:bulk",
      loadBullmq: async () => fakeModule,
    });

    expect(scheduler.mode).toBe("bullmq");
    await scheduler.start();
    expect(added).toEqual([
      { name: "releases", repeat: { pattern: "*/15 * * * *" } },
      { name: "releases", repeat: { pattern: "0 3 * * *" } },
    ]);

    expect(workerProcessor).not.toBeNull();
    const output = await workerProcessor!({ name: "releases" });
    expect(output).toEqual({ ran: "releases" });
    await expect(workerProcessor!({ name: "ghost" })).rejects.toThrow(/未知任务/);

    await scheduler.stop();
    expect(closed).toEqual(["worker:collect:bulk", "queue:collect:bulk"]);
  });

  it("配置 REDIS_URL 但拿不到 bullmq → 直接报错，不静默降级", async () => {
    const scheduler = await createCollectorScheduler({
      tasks: [singleTask(["*/15 * * * *"])],
      run: async () => ({}),
      redisUrl: "redis://localhost:6379",
      loadBullmq: async () => null,
    });
    await expect(scheduler.start()).rejects.toThrow(/bullmq/);
  });
});
