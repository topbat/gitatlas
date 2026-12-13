/**
 * 任务执行器：超时 → 重试（指数退避 + 抖动）→ 错误分类 → 运行记录 → 死信。
 *
 * 一次 `runTask` 对应 collection_runs 的一行。重试发生在**行内**，`attempts`
 * 记录投递次数：这样「成功率」回答的是「任务有没有完成」，而不是「HTTP 请求
 * 有没有一次成功」——后者会把正常重试算成失败，逼迫大家把红线调低。
 *
 * 失败分类是刻意保守的：
 * - not_found / auth / parse_error 不重试（重试只会浪费配额并延迟 DLQ）；
 * - rate_limit / source_unavailable / timeout / unknown 重试（可能是瞬时问题）；
 * - 超时通过 AbortSignal 通知 handler，但 Transport 目前不接受 signal，
 *   因此「已发出的请求」不会被真正中断，只保证不再等待（TODO 见报告）。
 */

import { eq } from "drizzle-orm";
import { collectionRuns, deadLetters, repos } from "@gitatlas/db";
import type { CollectorDb, GitHubClient } from "./client.js";
import { GitHubApiError } from "./client.js";
import { DbQuotaLedger, quotaGate, type QuotaGateDecision } from "./quota.js";
import type { RetryPolicy, TaskContext, TaskDefinition, TaskHandlerResult, TaskRepo } from "./task-types.js";

/** 截断到 n 个字符，避免把上游整页错误塞进 collection_runs.error_message。 */
function truncate(text: string, n = 900): string {
  return text.length > n ? `${text.slice(0, n)}…` : text;
}

export type CollectErrorKind =
  | "rate_limit"
  | "not_found"
  | "source_unavailable"
  | "parse_error"
  | "timeout"
  | "auth"
  | "unknown";

export interface FailureInfo {
  kind: CollectErrorKind;
  message: string;
  httpStatus: number | null;
}

/** 超时是「任务级」错误，不依赖上游返回码。 */
export class TaskTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`任务执行超过 ${timeoutMs}ms 未完成`);
    this.name = "TaskTimeoutError";
  }
}

/** 输入错误（缺仓库上下文 / 仓库未入库）：可重放，但重试无意义。 */
export class TaskInputError extends Error {
  constructor(
    message: string,
    readonly kind: CollectErrorKind = "not_found",
  ) {
    super(message);
    this.name = "TaskInputError";
  }
}

/** 把任意异常折叠成看板可聚合的 7 类。 */
export function classifyError(error: unknown): FailureInfo {
  if (error instanceof TaskTimeoutError) {
    return { kind: "timeout", message: error.message, httpStatus: null };
  }
  if (error instanceof TaskInputError) {
    return { kind: error.kind, message: error.message, httpStatus: null };
  }
  if (error instanceof GitHubApiError) {
    const status = error.status;
    const body = error.bodySnippet.toLowerCase();
    if (status === 429) return { kind: "rate_limit", message: error.message, httpStatus: status };
    if (status === 401) return { kind: "auth", message: error.message, httpStatus: status };
    if (status === 403) {
      // 403 有两种：权限不足（真 auth）与主限额耗尽（rate_limit）。
      // GitHub 在后者会在 body 里写 rate limit；client 的错误体保留了原文。
      const kind = body.includes("rate limit") || body.includes("secondary") ? "rate_limit" : "auth";
      return { kind, message: error.message, httpStatus: status };
    }
    if (status === 404) return { kind: "not_found", message: error.message, httpStatus: status };
    if (status !== null && status >= 500) {
      return { kind: "source_unavailable", message: error.message, httpStatus: status };
    }
    if (status === 400 || status === 422) {
      return { kind: "parse_error", message: error.message, httpStatus: status };
    }
    if (status === null) {
      // 网络层失败（fetch 抛 TypeError）与「本地缺 db」都会走到这里
      return { kind: body.includes("缺少 db") ? "unknown" : "source_unavailable", message: error.message, httpStatus: null };
    }
    return { kind: "unknown", message: error.message, httpStatus: status };
  }
  if (error instanceof Error) {
    if (error.name === "AbortError") {
      return { kind: "timeout", message: error.message, httpStatus: null };
    }
    if (error instanceof SyntaxError) {
      return { kind: "parse_error", message: error.message, httpStatus: null };
    }
    // Node 的 fetch 失败是 TypeError("fetch failed")，cause 里才是 ECONNRESET 等细节
    if (error instanceof TypeError && /fetch failed|network|socket/i.test(error.message)) {
      return { kind: "source_unavailable", message: error.message, httpStatus: null };
    }
    return { kind: "unknown", message: error.message, httpStatus: null };
  }
  return { kind: "unknown", message: String(error), httpStatus: null };
}

/** 这些分类重试有意义；其余直接进 DLQ（避免用配额换一个确定的失败）。 */
export function shouldRetry(kind: CollectErrorKind): boolean {
  return (
    kind === "rate_limit" ||
    kind === "source_unavailable" ||
    kind === "timeout" ||
    kind === "unknown"
  );
}

/**
 * 第 n 次重试前的等待毫秒数（n 从 1 开始）。
 * 公式：min(base * 2^(n-1), max) 上下浮动 ±jitter；随机源可注入，测试可复现。
 */
export function backoffDelay(
  attempt: number,
  policy: Pick<RetryPolicy, "baseDelayMs" | "maxDelayMs" | "jitter">,
  random: () => number = Math.random,
): number {
  const exponential = policy.baseDelayMs * 2 ** Math.max(0, attempt - 1);
  const capped = Math.min(exponential, policy.maxDelayMs);
  const delta = (random() * 2 - 1) * policy.jitter * capped;
  return Math.max(0, Math.round(capped + delta));
}

export interface RunTaskInput {
  task: TaskDefinition;
  repoFullName?: string | null;
  payload?: Record<string, unknown>;
}

export interface RunnerOptions {
  db: CollectorDb;
  client: GitHubClient;
  /** 注入账本后，runner 会在运行前做水位判断、运行后按真实消耗记账 */
  quotaLedger?: DbQuotaLedger;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  log?: (message: string) => void;
  /** 覆盖默认配额判断（测试用）；返回 null 表示放行 */
  quotaGate?: (task: TaskDefinition) => Promise<QuotaGateDecision | null>;
}

export interface RunRecord {
  runId: number;
  task: string;
  status: "ok" | "failed" | "skipped";
  attempts: number;
  durationMs: number;
  etagHit: boolean;
  costRequests: number;
  errorKind: CollectErrorKind | null;
  errorMessage: string | null;
  httpStatus: number | null;
  repoFullName: string | null;
  written: number;
}

/** 默认配额判断：读当日 core 账本，按 P0/P1/P2 放行或拒绝。 */
async function defaultQuotaDecision(
  ledger: DbQuotaLedger,
  task: TaskDefinition,
): Promise<QuotaGateDecision> {
  const usage = await ledger.usage("core");
  return quotaGate({ used: usage.used, limit: usage.limit, priority: task.priority });
}

async function loadRepoContext(
  db: CollectorDb,
  fullName: string,
): Promise<TaskRepo | null> {
  const [row] = await db.select().from(repos).where(eq(repos.fullName, fullName)).limit(1);
  if (!row) return null;
  const [owner, name] = row.fullName.split("/");
  return {
    id: row.id,
    fullName: row.fullName,
    githubId: row.githubId,
    tier: row.tier,
    owner: owner ?? "",
    name: name ?? "",
  };
}

/** 竞速：handler vs 定时器；超时后 abort signal，handler 应尽快退出。 */
async function withTimeout<T>(
  run: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TaskTimeoutError(timeoutMs));
    }, timeoutMs);
    // 不让一个待执行任务把测试/CLI 进程钉住
    (timer as { unref?: () => void }).unref?.();
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 执行一个任务（含全部重试），返回看板可直接展示的运行摘要。
 * 任何终态都会写库：ok / skipped / failed（failed 额外写 DLQ）。
 */
export async function runTask(options: RunnerOptions, input: RunTaskInput): Promise<RunRecord> {
  const { task } = input;
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const log = options.log ?? (() => {});
  const startedAt = now();
  const quotaBefore = options.client.quota;

  let failure: FailureInfo | null = null;
  let result: TaskHandlerResult | null = null;
  let attempts = 0;
  let repo: TaskRepo | null = null;
  let repoFullName = input.repoFullName ?? null;
  let owner: string | null = null;
  let name: string | null = null;

  // 1) 配额闸门：被拒绝不是失败，也不消耗任何请求
  const gate = options.quotaGate
    ? await options.quotaGate(task)
    : options.quotaLedger
      ? await defaultQuotaDecision(options.quotaLedger, task)
      : null;
  if (gate && !gate.allowed) {
    const finishedAt = now();
    const record = await writeRun(options.db, {
      task: task.name,
      status: "skipped",
      startedAt,
      finishedAt,
      attempts: 0,
      repoFullName,
      errorKind: null,
      errorMessage: gate.reason,
      httpStatus: null,
      etagHit: false,
      costRequests: 0,
    });
    return {
      ...record,
      written: 0,
      errorKind: null,
      httpStatus: null,
      errorMessage: gate.reason,
    };
  }

  // 2) 仓库上下文：缺上下文属于输入错误，重试没有意义，但保留 payload 以便补库后重放
  const payload = input.payload ?? {};
  if (task.requiresRepo) {
    if (!repoFullName) {
      failure = { kind: "not_found", message: `任务 ${task.name} 需要 repoFullName`, httpStatus: null };
    } else {
      const [rawOwner, rawName] = repoFullName.split("/");
      owner = rawOwner ?? null;
      name = rawName ?? null;
      if (!owner || !name) {
        failure = {
          kind: "not_found",
          message: `repoFullName 必须是 owner/repo，收到 ${repoFullName}`,
          httpStatus: null,
        };
      } else {
        repo = await loadRepoContext(options.db, repoFullName);
        // 建档任务（repo-snapshot）允许仓库还不在库里；其余任务必须先有主档，
        // 否则它们拿不到 repo_id，写库只能瞎猜。
        if (!repo && !task.bootstrapsRepo) {
          failure = {
            kind: "not_found",
            message: `仓库 ${repoFullName} 尚未入库（先跑 repo-snapshot）`,
            httpStatus: null,
          };
        }
      }
    }
  }

  // 3) 执行 + 重试
  if (!failure) {
    while (attempts < task.retry.maxAttempts) {
      attempts += 1;
      try {
        result = await withTimeout((signal) => {
          const ctx: TaskContext = {
            task,
            db: options.db,
            client: options.client,
            repo,
            repoFullName,
            owner,
            name,
            payload,
            now,
            signal,
            log,
          };
          return task.handler(ctx);
        }, task.timeoutMs);
        failure = null;
        break;
      } catch (error) {
        failure = classifyError(error);
        const retryable = shouldRetry(failure.kind) && attempts < task.retry.maxAttempts;
        log(
          `[collector] ${task.name} 第 ${attempts}/${task.retry.maxAttempts} 次失败 ` +
            `(${failure.kind}): ${failure.message}`,
        );
        if (!retryable) break;
        await sleep(backoffDelay(attempts, task.retry, random));
      }
    }
  }

  const finishedAt = now();
  const durationMs = Math.max(0, finishedAt.getTime() - startedAt.getTime());
  const quotaAfter = options.client.quota;
  // 304 不消耗配额：真实成本 = 总请求数 − 条件请求数
  const costRequests = Math.max(
    0,
    quotaAfter.used - quotaBefore.used - (quotaAfter.conditionalRequests - quotaBefore.conditionalRequests),
  );
  const etagHit = quotaAfter.conditionalRequests > quotaBefore.conditionalRequests;

  if (failure) {
    const record = await writeRun(options.db, {
      task: task.name,
      status: "failed",
      startedAt,
      finishedAt,
      attempts: Math.max(1, attempts),
      repoFullName,
      errorKind: failure.kind,
      errorMessage: truncate(failure.message),
      httpStatus: failure.httpStatus,
      etagHit,
      costRequests,
    });
    await options.db.insert(deadLetters).values({
      task: task.name,
      // 保留任务输入（repo + options），重放时不需要猜测参数
      payload: { repoFullName, options: payload },
      errorKind: failure.kind,
      errorMessage: truncate(failure.message),
      attempts: Math.max(1, attempts),
      createdAt: finishedAt,
    });
    if (options.quotaLedger && costRequests > 0) {
      await options.quotaLedger.consume("core", costRequests);
    }
    return {
      ...record,
      written: 0,
      errorKind: failure.kind,
      httpStatus: failure.httpStatus,
      errorMessage: failure.message,
    };
  }

  const skipped = result?.skipped === true;
  const record = await writeRun(options.db, {
    task: task.name,
    status: skipped ? "skipped" : "ok",
    startedAt,
    finishedAt,
    attempts: Math.max(1, attempts),
    repoFullName,
    errorKind: null,
    errorMessage: skipped ? (result?.reason ?? null) : null,
    httpStatus: null,
    etagHit,
    costRequests,
  });
  if (options.quotaLedger && costRequests > 0) {
    await options.quotaLedger.consume("core", costRequests);
  }
  return {
    ...record,
    written: result?.written ?? 0,
    errorKind: null,
    httpStatus: null,
    errorMessage: skipped ? (result?.reason ?? null) : null,
  };
}

type RunInsert = {
  task: string;
  status: "ok" | "failed" | "skipped";
  startedAt: Date;
  finishedAt: Date;
  attempts: number;
  repoFullName: string | null;
  errorKind: string | null;
  errorMessage: string | null;
  httpStatus: number | null;
  etagHit: boolean;
  costRequests: number;
};

async function writeRun(db: CollectorDb, values: RunInsert) {
  const [row] = await db
    .insert(collectionRuns)
    .values({
      ...values,
      durationMs: Math.max(0, values.finishedAt.getTime() - values.startedAt.getTime()),
    })
    .returning();
  return {
    runId: row.id,
    task: row.task,
    status: row.status,
    attempts: row.attempts,
    durationMs: row.durationMs,
    etagHit: row.etagHit,
    costRequests: row.costRequests,
    errorKind: (row.errorKind as CollectErrorKind | null) ?? null,
    errorMessage: row.errorMessage ?? null,
    httpStatus: row.httpStatus ?? null,
    repoFullName: row.repoFullName ?? null,
  };
}
