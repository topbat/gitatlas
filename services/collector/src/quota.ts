/**
 * 配额池（docs/ARCHITECTURE.md §4.3：按 remaining 动态限速，低于阈值先等到重置）。
 *
 * 两层职责，不要混在一起：
 * 1. `QuotaPool`：单进程内的实时状态机，权威值来自 `x-ratelimit-*` 响应头；
 *    负责「现在能不能发请求、不能就睡到 reset」。
 * 2. `DbQuotaLedger`：跨进程的**日账本**，回答「今天这个窗口花了多少、水位多高」；
 *    看板与降级决策读它，而不是读某个进程的内存。
 *
 * 降级阈值按计划 §9.2 冻结：水位 ≥85% 只跑 P0/P1，≥95% 只跑 P0。
 * 阈值是纯函数（`quotaGate`），调度器/runner/看板用同一份判断，测试不碰时钟。
 */

import { and, eq, sql } from "drizzle-orm";
import { quotaLedger } from "@gitatlas/db";
import type { CollectPriority } from "@gitatlas/shared";
import type { CollectorDb } from "./client.js";

export interface QuotaSnapshot {
  /** x-ratelimit-limit，未见过响应头时为 null。 */
  limit: number | null;
  remaining: number | null;
  resetAt: Date | null;
  /** 客户端累计发出的请求数（含 304）。 */
  used: number;
  /** 其中命中 304 条件请求的次数（不消耗真实配额）。 */
  conditionalRequests: number;
}

export interface QuotaPoolOptions {
  /** remaining 低于该值时触发 waitForReset（§4.3：剩余配额低于 20% 降级）。 */
  threshold?: number;
  /** 毫秒 epoch，默认 Date.now()。 */
  now?: () => number;
  /** 默认真实 setTimeout；测试注入立即返回的实现。 */
  sleep?: (ms: number) => Promise<void>;
  /** 单次等待上限，防御 reset 值异常导致永久挂起。默认 30 分钟。 */
  maxSleepMs?: number;
  /** 重置时刻的额外缓冲秒数，避免边界竞争。默认 1s。 */
  resetBufferMs?: number;
}

const DEFAULT_MAX_SLEEP_MS = 30 * 60 * 1000;
const DEFAULT_RESET_BUFFER_MS = 1000;

export class QuotaPool {
  private limit: number | null = null;
  private remaining: number | null = null;
  private resetAt: Date | null = null;
  private used = 0;
  private conditionalRequests = 0;

  private readonly threshold: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxSleepMs: number;
  private readonly resetBufferMs: number;

  constructor(options: QuotaPoolOptions = {}) {
    this.threshold = options.threshold ?? 100;
    this.now = options.now ?? Date.now.bind(Date);
    this.sleep = options.sleep ?? defaultSleep;
    this.maxSleepMs = options.maxSleepMs ?? DEFAULT_MAX_SLEEP_MS;
    this.resetBufferMs = options.resetBufferMs ?? DEFAULT_RESET_BUFFER_MS;
  }

  /** 从响应头同步配额状态。只覆盖头里出现的字段；304 额外计入 conditionalRequests。 */
  updateFromResponse(status: number, headers: Record<string, string>): void {
    this.used += 1;
    if (status === 304) this.conditionalRequests += 1;
    if (headers["x-ratelimit-limit"] !== undefined) {
      this.limit = numOrNull(headers["x-ratelimit-limit"]);
    }
    if (headers["x-ratelimit-remaining"] !== undefined) {
      this.remaining = numOrNull(headers["x-ratelimit-remaining"]);
    }
    if (headers["x-ratelimit-reset"] !== undefined) {
      const resetEpochSec = numOrNull(headers["x-ratelimit-reset"]);
      if (resetEpochSec !== null) this.resetAt = new Date(resetEpochSec * 1000);
    }
  }

  snapshot(): QuotaSnapshot {
    return {
      limit: this.limit,
      remaining: this.remaining,
      resetAt: this.resetAt,
      used: this.used,
      conditionalRequests: this.conditionalRequests,
    };
  }

  /** remaining 已知且低于阈值 → 需要等重置。 */
  needsWait(): boolean {
    return this.remaining !== null && this.remaining < this.threshold && this.resetAt !== null;
  }

  /**
   * 配额吃紧时睡眠到重置时刻。返回是否等待与睡眠时长；
   * 配额健康（remaining ≥ 阈值 / 未见头 / 重置已过）则立即返回。
   */
  async waitForReset(): Promise<{ waited: boolean; sleptMs: number }> {
    if (!this.needsWait()) return { waited: false, sleptMs: 0 };
    const target = this.resetAt!.getTime() + this.resetBufferMs;
    const ms = Math.min(Math.max(0, target - this.now()), this.maxSleepMs);
    await this.sleep(ms);
    // 等待期间保持 remaining 不变，下一次真实响应头会给出重置后的权威值。
    return { waited: true, sleptMs: ms };
  }
}

// ---------------------------------------------------------------------------
// 水位与降级（纯函数）
// ---------------------------------------------------------------------------

/** 降级阈值：>=85% 收紧到 P0/P1，>=95% 只放 P0。可注入以便口径调整。 */
export interface QuotaThresholds {
  warnAt: number;
  stopAt: number;
}

export const DEFAULT_QUOTA_THRESHOLDS: QuotaThresholds = { warnAt: 0.85, stopAt: 0.95 };

export type QuotaLevel = "ok" | "warn" | "critical";

export interface QuotaGateDecision {
  allowed: boolean;
  level: QuotaLevel;
  /** used / limit；limit 未知时为 null（未知不阻断，避免「没有数据就停摆」） */
  ratio: number | null;
  /** 拒绝原因（给 collection_runs.error_message 与看板提示） */
  reason: string | null;
}

/** 水位 = used / limit；limit 非正数视为未知。 */
export function quotaRatio(used: number, limit: number | null | undefined): number | null {
  if (limit === null || limit === undefined || !Number.isFinite(limit) || limit <= 0) return null;
  return used / limit;
}

/**
 * 是否允许某优先级的任务在当前水位下运行。
 *
 * - 水位未知：放行（宁可跑，也不要在没有观测时静默停摆）；
 * - ≥ stopAt：只放 P0（安全公告、release 这类「停一天就是事故」的必须跑）；
 * - ≥ warnAt：放 P0/P1，暂停 P2（普通仓库的刷新可以等下一个窗口）。
 */
export function quotaGate(input: {
  used: number;
  limit: number | null | undefined;
  priority: CollectPriority;
  thresholds?: Partial<QuotaThresholds>;
}): QuotaGateDecision {
  const thresholds = { ...DEFAULT_QUOTA_THRESHOLDS, ...input.thresholds };
  const ratio = quotaRatio(input.used, input.limit);
  if (ratio === null) return { allowed: true, level: "ok", ratio: null, reason: null };

  if (ratio >= thresholds.stopAt) {
    const allowed = input.priority === "P0";
    return {
      allowed,
      level: "critical",
      ratio,
      reason: allowed
        ? null
        : `配额水位 ${(ratio * 100).toFixed(0)}% ≥ ${(thresholds.stopAt * 100).toFixed(0)}%：只允许 P0 任务`,
    };
  }
  if (ratio >= thresholds.warnAt) {
    const allowed = input.priority !== "P2";
    return {
      allowed,
      level: "warn",
      ratio,
      reason: allowed
        ? null
        : `配额水位 ${(ratio * 100).toFixed(0)}% ≥ ${(thresholds.warnAt * 100).toFixed(0)}%：暂停 P2 任务`,
    };
  }
  return { allowed: true, level: "ok", ratio, reason: null };
}

// ---------------------------------------------------------------------------
// 数据库日账本
// ---------------------------------------------------------------------------

/** 三类互相独立的 GitHub 限额（docs/ARCHITECTURE.md §4.3）。 */
export const QUOTA_WINDOWS = ["core", "graphql", "search"] as const;
export type QuotaWindow = (typeof QUOTA_WINDOWS)[number] | (string & {});

/** 默认单窗口上限；repos 存的是「预算」，响应头的 limit 才是权威，可覆盖。 */
export const DEFAULT_QUOTA_LIMITS: Record<string, number> = {
  core: 5000,
  graphql: 5000,
  search: 30,
};

export interface QuotaUsage {
  dt: string;
  window: string;
  used: number;
  limit: number;
  updatedAt: Date;
}

export interface QuotaReservation {
  granted: boolean;
  usage: QuotaUsage;
}

/** UTC 日（与 cron 的时区口径一致）。 */
export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * 按 (dt, window) 记账的配额账本。
 *
 * 并发假设：同一时刻只有一个写者（M1 单 collector 实例；BullMQ 部署若扩到多实例，
 * 需要把 reserve 改成单条原子 UPDATE ... WHERE used + n <= limit，TODO 已记在报告里）。
 * 读路径不受影响：`snapshot()` 只做当日扫描。
 */
export class DbQuotaLedger {
  private readonly now: () => Date;
  private readonly limits: Record<string, number>;

  constructor(
    private readonly db: CollectorDb,
    options: { now?: () => Date; limits?: Record<string, number> } = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.limits = { ...DEFAULT_QUOTA_LIMITS, ...options.limits };
  }

  limitFor(window: string): number {
    return this.limits[window] ?? this.limits.core ?? 5000;
  }

  /** 读某窗口当日用量；没有记录时返回 used=0 的「虚拟行」，不写库。 */
  async usage(window: string = "core"): Promise<QuotaUsage> {
    const dt = utcDate(this.now());
    const [row] = await this.db
      .select()
      .from(quotaLedger)
      .where(and(eq(quotaLedger.dt, dt), eq(quotaLedger.window, window)))
      .limit(1);
    if (!row) {
      return { dt, window, used: 0, limit: this.limitFor(window), updatedAt: this.now() };
    }
    return {
      dt: row.dt,
      window: row.window,
      used: row.used,
      limit: row.limit,
      updatedAt: row.updatedAt,
    };
  }

  /** 预占：额度不足直接拒绝，不写半条记录。 */
  async reserve(window: string, requests: number): Promise<QuotaReservation> {
    const current = await this.usage(window);
    if (current.used + requests > current.limit) {
      return { granted: false, usage: current };
    }
    return { granted: true, usage: await this.consume(window, requests) };
  }

  /** 记账：真实消耗（304 不应传进来）。返回记完后的用量。 */
  async consume(window: string, requests: number): Promise<QuotaUsage> {
    const dt = utcDate(this.now());
    const limit = this.limitFor(window);
    const updatedAt = this.now();
    const [row] = await this.db
      .insert(quotaLedger)
      .values({ dt, window, used: requests, limit, updatedAt })
      .onConflictDoUpdate({
        target: [quotaLedger.dt, quotaLedger.window],
        set: { used: sql`${quotaLedger.used} + ${requests}`, updatedAt },
      })
      .returning();
    return {
      dt: row.dt,
      window: row.window,
      used: row.used,
      limit: row.limit,
      updatedAt: row.updatedAt,
    };
  }

  /** 剩余额度（永不为负；limit 未知时按默认预算）。 */
  async remaining(window: string = "core"): Promise<number> {
    const usage = await this.usage(window);
    return Math.max(0, usage.limit - usage.used);
  }

  /** 当日所有窗口（看板 /v1/ops/quota 的数据源）。 */
  async snapshot(): Promise<QuotaUsage[]> {
    const dt = utcDate(this.now());
    return this.db.select().from(quotaLedger).where(eq(quotaLedger.dt, dt));
  }
}

function numOrNull(value: string): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
