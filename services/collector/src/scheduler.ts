/**
 * 调度器（PRODUCT-PLAN-v2 §9.2、ARCHITECTURE §6.1）。
 *
 * 两种模式，同一套 handler：
 * - 有 REDIS_URL：BullMQ repeatable job（多实例安全、重启不丢节拍、next run 可直读）；
 * - 无 Redis：进程内 setTimeout 按 cron 计算下一次（单机开发/演示，零外部依赖）。
 *
 * 刻意不 import "bullmq"：项目当前没有这个依赖，静态 import 会让 typecheck 失败。
 * 用动态 import + 结构化类型，部署时装了 bullmq 就生效；装了 REDIS_URL 却没装
 * bullmq 会**直接报错**而不是静默降级——多实例下静默降级会造成任务重复执行。
 *
 * 工厂函数导出，模块加载时不启动任何东西（测试/CLI 自己决定生命周期）。
 */

import { nextRunForCrons } from "@gitatlas/shared";
import type { TaskDefinition } from "./task-types.js";
import { COLLECTOR_TASKS, assertCollectTaskCatalog, getCollectTask } from "./tasks.js";

/** BullMQ 的最小结构契约（只用到 Queue/Worker 的 add/close/on）。 */
interface BullQueueLike {
  add(name: string, data: unknown, options: Record<string, unknown>): Promise<unknown>;
  close(): Promise<void>;
}
interface BullWorkerLike {
  close(): Promise<void>;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}
export interface BullmqModule {
  Queue: new (name: string, options: Record<string, unknown>) => BullQueueLike;
  Worker: new (
    name: string,
    processor: (job: { name: string; data?: unknown }) => Promise<unknown>,
    options: Record<string, unknown>,
  ) => BullWorkerLike;
}

export type SchedulerMode = "bullmq" | "in-memory";

export interface SchedulerOptions {
  /** 默认全部 14 个任务；测试可传子集 */
  tasks?: readonly TaskDefinition[];
  /** 触发一次任务（通常注入 runner：给定 task 选仓库并执行） */
  run: (task: TaskDefinition) => Promise<unknown>;
  /** Redis 连接串；缺省走进程内兜底 */
  redisUrl?: string;
  /** 队列名，默认 collect:bulk（docs/ARCHITECTURE.md §6.4） */
  queueName?: string;
  /** 并发度，默认 2（M1 单实例，避免把配额一次打满） */
  concurrency?: number;
  log?: (message: string) => void;
  /** 注入 BullMQ 模块（测试不装依赖）；默认动态 import */
  loadBullmq?: () => Promise<BullmqModule | null>;
  /** 注入定时器/时钟（in-memory 测试零真实等待） */
  setTimeoutFn?: (fn: () => void, ms: number) => unknown;
  clearTimeoutFn?: (handle: unknown) => void;
  now?: () => Date;
}

export interface NextRun {
  task: string;
  cron: string;
  nextRun: string | null;
}

export interface CollectorScheduler {
  mode: SchedulerMode;
  start(): Promise<void>;
  /** 优雅退出：清掉定时器 / 关闭 worker 与 queue；可重复调用 */
  stop(): Promise<void>;
  /** 每个任务每条 cron 的下一次触发（看板 /ops/tasks 的口径来源） */
  nextRuns(): NextRun[];
  isRunning(): boolean;
}

interface InMemoryTimer {
  handle: unknown;
}

export async function createCollectorScheduler(
  options: SchedulerOptions,
): Promise<CollectorScheduler> {
  const tasks = options.tasks ?? COLLECTOR_TASKS;
  assertCollectTaskCatalog(tasks, { requireFullCatalog: tasks === COLLECTOR_TASKS });
  const log = options.log ?? (() => {});
  const now = options.now ?? (() => new Date());
  const redisUrl = options.redisUrl?.trim() || null;

  let running = false;
  let stopped = false;
  const timers: InMemoryTimer[] = [];
  let queue: BullQueueLike | null = null;
  let worker: BullWorkerLike | null = null;

  const nextRuns = (): NextRun[] => {
    const from = now();
    return tasks.flatMap((task) =>
      task.crons.map((cron) => {
        const next = nextRunForCrons([cron], from);
        return { task: task.name, cron, nextRun: next ? next.toISOString() : null };
      }),
    );
  };

  // -------------------------------------------------------------------------
  // 进程内兜底：按 cron 计算下一次，setTimeout 到点执行后重排
  // -------------------------------------------------------------------------
  const setTimeoutFn =
    options.setTimeoutFn ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimeoutFn =
    options.clearTimeoutFn ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  const scheduleInMemory = (task: TaskDefinition, cron: string, from: Date): void => {
    if (stopped) return;
    const next = nextRunForCrons([cron], from);
    if (!next) {
      log(`[scheduler] ${task.name} 的 cron "${cron}" 在 366 天内没有下一次，跳过`);
      return;
    }
    const delay = Math.max(0, next.getTime() - now().getTime());
    const entry: InMemoryTimer = { handle: undefined };
    timers.push(entry);
    entry.handle = setTimeoutFn(() => {
      const index = timers.indexOf(entry);
      if (index >= 0) timers.splice(index, 1);
      void (async () => {
        try {
          await options.run(task);
        } catch (error) {
          log(`[scheduler] ${task.name} 执行异常: ${String(error)}`);
        } finally {
          // 以「上一次计划时刻」为基准重排，避免执行耗时导致节拍漂移累积
          scheduleInMemory(task, cron, new Date(Math.max(now().getTime(), next.getTime())));
        }
      })();
    }, delay);
  };

  const startInMemory = (): void => {
    for (const task of tasks) {
      for (const cron of task.crons) scheduleInMemory(task, cron, now());
    }
    log(`[scheduler] 进程内模式已启动：${tasks.length} 个任务（无 REDIS_URL）`);
  };

  // -------------------------------------------------------------------------
  // BullMQ：repeatable job 注册 + worker 消费
  // -------------------------------------------------------------------------
  const loadBullmq =
    options.loadBullmq ??
    (async (): Promise<BullmqModule | null> => {
      try {
        const specifier = "bullmq";
        return (await import(specifier)) as BullmqModule;
      } catch {
        return null;
      }
    });

  const startBullmq = async (url: string): Promise<void> => {
    const mod = await loadBullmq();
    if (!mod) {
      throw new Error(
        "配置了 REDIS_URL 但无法加载 bullmq：请安装 bullmq 依赖，或移除 REDIS_URL 使用单机兜底模式",
      );
    }
    const connection = { url };
    queue = new mod.Queue(options.queueName ?? "collect:bulk", { connection });
    worker = new mod.Worker(
      options.queueName ?? "collect:bulk",
      async (job) => {
        const task = getCollectTask(job.name);
        if (!task) throw new Error(`未知任务：${job.name}`);
        return options.run(task);
      },
      { connection, concurrency: options.concurrency ?? 2 },
    );
    worker.on("failed", (job, error) => {
      const name = (job as { name?: string } | undefined)?.name ?? "unknown";
      log(`[scheduler] BullMQ 任务失败 ${name}: ${String(error)}`);
    });

    for (const task of tasks) {
      for (const cron of task.crons) {
        // 不传 jobId：BullMQ 以 (name, pattern) 去重 repeatable job，
        // 重复启动/多实例注册不会产生重复节拍。
        await queue.add(task.name, { task: task.name }, { repeat: { pattern: cron } });
      }
    }
    log(`[scheduler] BullMQ 模式已启动：${tasks.length} 个任务 → ${options.queueName ?? "collect:bulk"}`);
  };

  return {
    mode: redisUrl ? "bullmq" : "in-memory",
    async start() {
      if (running) return;
      running = true;
      stopped = false;
      if (redisUrl) {
        await startBullmq(redisUrl);
      } else {
        startInMemory();
      }
    },
    async stop() {
      stopped = true;
      running = false;
      for (const timer of timers.splice(0)) clearTimeoutFn(timer.handle);
      // 先关 worker 再关 queue：避免 worker 关闭后还有任务被投递
      if (worker) {
        await worker.close();
        worker = null;
      }
      if (queue) {
        await queue.close();
        queue = null;
      }
      log("[scheduler] 已停止");
    },
    nextRuns,
    isRunning: () => running,
  };
}
