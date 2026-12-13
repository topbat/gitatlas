/**
 * 采集可观测端点（M1，PRODUCT-PLAN-v2 §9.3）。
 *
 * 由 collector 可靠性工作流实现：
 * - GET  /ops/tasks            14 个任务的调度/成功率/积压/下次运行/配额
 * - GET  /ops/tasks/:name/runs 最近运行记录
 * - GET  /ops/dlq              死信队列
 * - POST /ops/dlq/:id/replay   重放（幂等，写 replayed_run_id）
 * - GET  /ops/freshness        端到端新鲜度 P50/P95
 * - GET  /ops/quota            配额水位
 *
 * 三条硬约定：
 * 1. 数据库不可用 → 503 + hint，绝不返回编造的数字；
 * 2. 表为空 → 200 + 空数组 + hint（「没有数据」与「数据是 0」必须可区分）；
 * 3. 成功率/新鲜度没有样本时返回 null，不返回 0（0% 成功率会误报警，0ms 会假装很快）。
 */

import type { FastifyInstance } from "fastify";
import {
  collectionRuns,
  deadLetters,
  quotaLedger,
  repoEvents,
} from "@gitatlas/db";
import { and, asc, desc, eq, gte, sql, type SQL } from "drizzle-orm";
import { COLLECT_TASKS, getCollectTaskSpec, nextRunForCrons } from "@gitatlas/shared";
import type { PluginOptions } from "./types.js";

const DB_HINT =
  "数据库不可用或迁移未执行：确认 DATABASE_URL 已设置，并把 packages/db/drizzle/*.sql 应用到库（drizzle-kit migrate）";

const WINDOW_MS = 24 * 60 * 60 * 1000;

/** 看板需要的运行字段（与 collection_runs 对应；distinct-on 查询也只取这些列）。 */
interface RunRow {
  id: number;
  task: string;
  status: "ok" | "failed" | "skipped";
  startedAt: Date;
  finishedAt: Date;
  durationMs: number;
  attempts: number;
  repoFullName: string | null;
  errorKind: string | null;
  errorMessage: string | null;
  httpStatus: number | null;
  etagHit: boolean;
  costRequests: number;
}

/** 运行记录 → 看板视图（字段名保持 camelCase，时间统一 ISO）。 */
function runView(row: RunRow) {
  return {
    id: row.id,
    task: row.task,
    status: row.status,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    durationMs: row.durationMs,
    attempts: row.attempts,
    repoFullName: row.repoFullName,
    errorKind: row.errorKind,
    errorMessage: row.errorMessage,
    httpStatus: row.httpStatus,
    etagHit: row.etagHit,
    costRequests: row.costRequests,
  };
}

function clampLimit(raw: unknown, fallback: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), max);
}

/**
 * 最近秩百分位（nearest-rank）：P50 是「排序后第 ceil(0.5n) 个」。
 * 样本 <1 返回 null；不插值，避免用一个不存在的时延值糊弄看板。
 */
function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil(p * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

function latencyMetric(
  values: number[],
  definition: string,
  extra: Record<string, unknown> = {},
) {
  return {
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    samples: values.length,
    windowHours: 24,
    definition,
    ...extra,
  };
}

function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** SQL 聚合出来的一行（按 task × status 分桶）。 */
interface BucketRow {
  task: string;
  status: string;
  /** pg 驱动把 count/sum 返回为字符串，统一用 Number() 归一 */
  runs: number | string;
  etagHits: number | string | null;
  cost: number | string | null;
}

export interface TaskStats {
  ok: number;
  failed: number;
  skipped: number;
  total: number;
  etagHits: number;
  cost: number;
}

function emptyStats(): TaskStats {
  return { ok: 0, failed: 0, skipped: 0, total: 0, etagHits: 0, cost: 0 };
}

/**
 * 按 task × status 在库里聚合。
 * 逐行拉回「7 天运行明细」在生产会是十万级行——看板不能因为自己太贵而拖垮 DB。
 */
function aggregateRuns(db: PluginOptions["db"], since: Date) {
  return db
    .select({
      task: collectionRuns.task,
      status: collectionRuns.status,
      runs: sql<string>`count(*)`,
      etagHits: sql<string>`count(*) filter (where ${collectionRuns.etagHit})`,
      cost: sql<string>`coalesce(sum(${collectionRuns.costRequests}), 0)`,
    })
    .from(collectionRuns)
    .where(gte(collectionRuns.startedAt, since))
    .groupBy(collectionRuns.task, collectionRuns.status);
}

function accumulateRuns(rows: BucketRow[]): Map<string, TaskStats> {
  const map = new Map<string, TaskStats>();
  for (const row of rows) {
    const entry = map.get(row.task) ?? emptyStats();
    const runs = Number(row.runs);
    if (row.status === "ok") entry.ok += runs;
    else if (row.status === "failed") entry.failed += runs;
    else entry.skipped += runs;
    entry.total += runs;
    entry.etagHits += Number(row.etagHits ?? 0);
    entry.cost += Number(row.cost ?? 0);
    map.set(row.task, entry);
  }
  return map;
}

function bucketCounts(stats: TaskStats) {
  return { ok: stats.ok, failed: stats.failed, skipped: stats.skipped };
}

function errMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 按需加载 collector（重放需要真实执行器）。
 *
 * 不在 api 的编译期 import collector：dist 尚未构建时会让整个 API 起不来；
 * 重放是运维动作，缺模块时返回 503 + 构建提示，不影响看板其余端点。
 */
async function loadCollector(): Promise<any> {
  const specifier = "@gitatlas/collector";
  return import(specifier);
}

export async function collectRoute(app: FastifyInstance, { db }: PluginOptions) {
  /** 健康检查：表能查通即 ready（不依赖 collector 进程）。 */
  app.get("/ops/ready", async (_req, reply) => {
    try {
      await db.select({ id: collectionRuns.id }).from(collectionRuns).limit(1);
      return { ready: true, tasks: COLLECT_TASKS.length };
    } catch (error) {
      return reply.code(503).send({
        ready: false,
        error: "database_unavailable",
        hint: DB_HINT,
        detail: errMessage(error),
      });
    }
  });

  app.get("/ops/tasks", async (_req, reply) => {
    const now = new Date();
    const since24h = new Date(now.getTime() - WINDOW_MS);
    const since7d = new Date(now.getTime() - 7 * WINDOW_MS);

    let latestRuns: RunRow[];
    let openLetters: { task: string }[];
    let quotaRows: (typeof quotaLedger.$inferSelect)[];
    let rows24h: BucketRow[];
    let rows7d: BucketRow[];
    try {
      [latestRuns, openLetters, quotaRows, rows24h, rows7d] = await Promise.all([
        db
          .selectDistinctOn([collectionRuns.task], {
            id: collectionRuns.id,
            task: collectionRuns.task,
            status: collectionRuns.status,
            startedAt: collectionRuns.startedAt,
            finishedAt: collectionRuns.finishedAt,
            durationMs: collectionRuns.durationMs,
            attempts: collectionRuns.attempts,
            repoFullName: collectionRuns.repoFullName,
            errorKind: collectionRuns.errorKind,
            errorMessage: collectionRuns.errorMessage,
            httpStatus: collectionRuns.httpStatus,
            etagHit: collectionRuns.etagHit,
            costRequests: collectionRuns.costRequests,
          })
          .from(collectionRuns)
          // startedAt 相同时（批量任务同一毫秒入库）必须用 id 兜底，
          // 否则「最近一次运行」会随机落在 ok / failed / skipped 任意一行上
          .orderBy(collectionRuns.task, desc(collectionRuns.startedAt), desc(collectionRuns.id)),
        db
          .select({ task: deadLetters.task })
          .from(deadLetters)
          .where(eq(deadLetters.resolved, false)),
        db.select().from(quotaLedger).where(eq(quotaLedger.dt, utcDay(now))),
        // 在 SQL 里聚合而不是把 7 天明细拉回进程：releases 每 15 分钟 × 5k 仓 = 480k 行/天
        aggregateRuns(db, since24h),
        aggregateRuns(db, since7d),
      ]);
    } catch (error) {
      return reply.code(503).send({
        error: "database_unavailable",
        hint: DB_HINT,
        detail: errMessage(error),
      });
    }

    const stats24h = accumulateRuns(rows24h);
    const stats7d = accumulateRuns(rows7d);

    const lastByTask = new Map(latestRuns.map((item) => [item.task, item]));
    const backlogByTask = new Map<string, number>();
    for (const letter of openLetters) {
      backlogByTask.set(letter.task, (backlogByTask.get(letter.task) ?? 0) + 1);
    }

    const tasks = COLLECT_TASKS.map((spec) => {
      const agg = stats24h.get(spec.name) ?? emptyStats();
      const week = stats7d.get(spec.name) ?? emptyStats();
      // skipped 不进分母：配额降级/304 不是失败，否则红线会天天误报
      const successRate = (bucket: TaskStats): number | null => {
        const denominator = bucket.ok + bucket.failed;
        return denominator > 0 ? bucket.ok / denominator : null;
      };
      return {
        name: spec.name,
        priority: spec.priority,
        description: spec.description,
        crons: spec.crons,
        eventDriven: spec.eventDriven,
        timeoutMs: spec.timeoutMs,
        maxAttempts: spec.maxAttempts,
        idempotencyKey: spec.idempotencyKey,
        lastRun: lastByTask.has(spec.name) ? runView(lastByTask.get(spec.name)!) : null,
        successRate24h: successRate(agg),
        successRate7d: successRate(week),
        runs24h: bucketCounts(agg),
        runs7d: bucketCounts(week),
        failed24h: agg.failed,
        /** 304 命中率 = 条件请求次数 / 运行次数；没有运行记录时为 null（不是 0） */
        etagHitRate24h: agg.total > 0 ? agg.etagHits / agg.total : null,
        /** 24h 真实请求消耗（不含 304），用于回答「这个任务吃掉多少配额」 */
        costRequests24h: agg.cost,
        /** 积压 = 未处理的死信数（M1 没有队列实时计数，死信是最诚实的积压信号） */
        backlog: backlogByTask.get(spec.name) ?? 0,
        nextRun: nextRunForCrons(spec.crons, now)?.toISOString() ?? null,
      };
    });

    const quota = {
      dt: utcDay(now),
      windows: quotaRows.map((row) => ({
        window: row.window,
        used: row.used,
        limit: row.limit,
        remaining: Math.max(0, row.limit - row.used),
        ratio: row.limit > 0 ? row.used / row.limit : null,
        updatedAt: row.updatedAt,
      })),
    };

    return {
      generatedAt: now.toISOString(),
      tasks,
      quota,
      hint:
        rows24h.length === 0
          ? "24h 内没有运行记录：启动 scheduler 或执行 pnpm cli task <name> <owner/repo>"
          : quota.windows.length === 0
            ? "配额账本为空：collector 尚未记录请求（或今日还没有任务运行）"
            : undefined,
    };
  });

  app.get("/ops/tasks/:name/runs", async (req, reply) => {
    const name = (req.params as { name: string }).name;
    if (!getCollectTaskSpec(name)) {
      return reply.code(404).send({
        error: "unknown_task",
        hint: `未知任务 ${name}；任务清单见 GET /v1/ops/tasks`,
      });
    }
    const limit = clampLimit((req.query as { limit?: string }).limit, 20, 200);
    try {
      const rows = await db
        .select()
        .from(collectionRuns)
        .where(eq(collectionRuns.task, name))
        .orderBy(desc(collectionRuns.startedAt), desc(collectionRuns.id))
        .limit(limit);
      return {
        task: name,
        items: rows.map(runView),
        hint: rows.length === 0 ? "该任务还没有运行记录" : undefined,
      };
    } catch (error) {
      return reply.code(503).send({
        error: "database_unavailable",
        hint: DB_HINT,
        detail: errMessage(error),
      });
    }
  });

  app.get("/ops/dlq", async (req, reply) => {
    const query = req.query as { limit?: string; task?: string; includeResolved?: string };
    const limit = clampLimit(query.limit, 50, 200);
    const includeResolved = query.includeResolved === "1" || query.includeResolved === "true";
    try {
      const conditions: SQL[] = [];
      if (query.task) conditions.push(eq(deadLetters.task, query.task));
      if (!includeResolved) conditions.push(eq(deadLetters.resolved, false));
      const rows = await db
        .select()
        .from(deadLetters)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(deadLetters.createdAt))
        .limit(limit);
      return {
        items: rows.map((row) => ({
          id: row.id,
          task: row.task,
          payload: row.payload,
          errorKind: row.errorKind,
          errorMessage: row.errorMessage,
          attempts: row.attempts,
          createdAt: row.createdAt,
          replayedRunId: row.replayedRunId,
          replayedAt: row.replayedAt,
          resolved: row.resolved,
        })),
        hint:
          rows.length === 0
            ? includeResolved
              ? "死信队列为空"
              : "没有未处理的死信（已重放的记录默认不返回，可加 includeResolved=1）"
            : undefined,
      };
    } catch (error) {
      return reply.code(503).send({
        error: "database_unavailable",
        hint: DB_HINT,
        detail: errMessage(error),
      });
    }
  });

  app.post("/ops/dlq/:id/replay", async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.code(400).send({ error: "invalid_id", hint: "死信 id 必须是正整数" });
    }

    let letter: typeof deadLetters.$inferSelect | undefined;
    try {
      [letter] = await db.select().from(deadLetters).where(eq(deadLetters.id, id)).limit(1);
    } catch (error) {
      return reply.code(503).send({
        error: "database_unavailable",
        hint: DB_HINT,
        detail: errMessage(error),
      });
    }
    if (!letter) return reply.code(404).send({ error: "not_found", hint: `死信 ${id} 不存在` });
    if (letter.resolved || letter.replayedRunId !== null) {
      return reply.code(409).send({
        error: "already_replayed",
        replayedRunId: letter.replayedRunId,
        replayedAt: letter.replayedAt,
        hint: "该死信已重放；重复提交是被禁止的（重放会真实消耗配额）",
      });
    }

    let collector: any;
    try {
      collector = await loadCollector();
    } catch (error) {
      return reply.code(503).send({
        error: "collector_unavailable",
        hint: "重放需要 collector 构建产物：pnpm --filter @gitatlas/collector build",
        detail: errMessage(error),
      });
    }

    try {
      const client = new collector.GitHubClient({
        transport: new collector.FetchTransport({ token: process.env.GITHUB_TOKEN }),
        db,
        etagStore: new collector.DbEtagStore(db),
      });
      const ledger = new collector.DbQuotaLedger(db);
      const outcome = await collector.replayDeadLetter(
        {
          db,
          run: (input: unknown) =>
            collector.runTask({ db, client, quotaLedger: ledger, log: () => {} }, input),
        },
        id,
      );

      if (outcome.status === "replayed") {
        return { ok: true, deadLetterId: id, run: outcome.run };
      }
      if (outcome.status === "already_replayed") {
        return reply.code(409).send({
          error: "already_replayed",
          replayedRunId: outcome.runId,
          hint: "并发的另一个重放请求已经认领了这条死信",
        });
      }
      if (outcome.status === "not_found") {
        return reply.code(404).send({ error: "not_found" });
      }
      if (outcome.status === "unknown_task") {
        return reply.code(422).send({
          error: "unknown_task",
          task: outcome.task,
          hint: "死信记录的任务已从注册表移除，无法重放",
        });
      }
      return reply.code(502).send({
        error: "replay_failed",
        run: outcome.run,
        hint: "重放失败，死信已恢复为未处理，可稍后重试",
      });
    } catch (error) {
      return reply.code(502).send({
        error: "replay_failed",
        hint: "重放执行器异常；若已认领，下次请求会返回 409",
        detail: errMessage(error),
      });
    }
  });

  /**
   * 端到端新鲜度。四个指标全部来自真实时间戳，没有可聚合数据时为 null：
   * - release→详情：repo_events.created_at − release 的 occurred_at（上游发布 → 入库可见）
   * - release→通知：通知管道尚未接入，samples=0（不拿「入库耗时」冒充通知时延）
   * - star→榜单：star 事件之后第一次成功的 rankings-recompute 完成时间 − 事件时间
   * - advisory→页内：advisory 事件的上游发布 → 入库时延
   */
  app.get("/ops/freshness", async (_req, reply) => {
    const now = new Date();
    const since = new Date(now.getTime() - WINDOW_MS);
    const rankingSince = new Date(now.getTime() - 7 * WINDOW_MS);

    let events: { type: string; occurredAt: Date; createdAt: Date }[];
    let rankingRuns: { finishedAt: Date }[];
    try {
      [events, rankingRuns] = await Promise.all([
        db
          .select({
            type: repoEvents.type,
            occurredAt: repoEvents.occurredAt,
            createdAt: repoEvents.createdAt,
          })
          .from(repoEvents)
          .where(gte(repoEvents.createdAt, since)),
        db
          .select({ finishedAt: collectionRuns.finishedAt })
          .from(collectionRuns)
          .where(
            and(
              eq(collectionRuns.task, "rankings-recompute"),
              eq(collectionRuns.status, "ok"),
              gte(collectionRuns.finishedAt, rankingSince),
            ),
          )
          .orderBy(asc(collectionRuns.finishedAt)),
      ]);
    } catch (error) {
      return reply.code(503).send({
        error: "database_unavailable",
        hint: DB_HINT,
        detail: errMessage(error),
      });
    }

    const lag = (event: { occurredAt: Date; createdAt: Date }): number | null => {
      const ms = event.createdAt.getTime() - event.occurredAt.getTime();
      return Number.isFinite(ms) && ms >= 0 ? ms : null;
    };
    const releaseLags = events
      .filter((event) => event.type === "release")
      .map(lag)
      .filter((value): value is number => value !== null);
    const advisoryLags = events
      .filter((event) => event.type === "advisory")
      .map(lag)
      .filter((value): value is number => value !== null);
    const rankingFinishes = rankingRuns.map((run) => run.finishedAt.getTime());
    const starLags = events
      .filter((event) => event.type === "star")
      .map((event) => {
        const createdAt = event.createdAt.getTime();
        const finished = rankingFinishes.find((time) => time >= createdAt);
        return finished === undefined ? null : finished - createdAt;
      })
      .filter((value): value is number => value !== null);

    return {
      generatedAt: now.toISOString(),
      metrics: {
        releaseToDetail: latencyMetric(
          releaseLags,
          "release 上游发布 → releases 行入库可见（repo_events 时间差）",
        ),
        releaseToNotify: {
          p50: null,
          p95: null,
          samples: 0,
          windowHours: 24,
          definition: "release 入库 → 订阅通知投递完成（notifications.sent_at）",
          available: false,
          hint: "通知管道（notifier / notifications 表）M3 未接入，当前没有可聚合数据",
        },
        starToRanking: latencyMetric(
          starLags,
          "star 快照事件 → 其后第一次成功的 rankings-recompute 完成",
        ),
        advisoryToPage: latencyMetric(
          advisoryLags,
          "advisory 上游发布 → repo_events 入库（页内可见）",
        ),
      },
    };
  });

  app.get("/ops/quota", async (_req, reply) => {
    const now = new Date();
    try {
      const rows = await db
        .select()
        .from(quotaLedger)
        .where(eq(quotaLedger.dt, utcDay(now)));
      return {
        dt: utcDay(now),
        windows: rows.map((row) => ({
          window: row.window,
          used: row.used,
          limit: row.limit,
          remaining: Math.max(0, row.limit - row.used),
          ratio: row.limit > 0 ? row.used / row.limit : null,
          updatedAt: row.updatedAt,
        })),
        hint:
          rows.length === 0
            ? "今日配额账本为空：collector 尚未消耗配额，或今天还没有任务运行"
            : undefined,
      };
    } catch (error) {
      return reply.code(503).send({
        error: "database_unavailable",
        hint: DB_HINT,
        detail: errMessage(error),
      });
    }
  });
}
