/**
 * 配额池（docs/ARCHITECTURE.md §4.3：按 remaining 动态限速，低于阈值先等到重置）。
 *
 * - 权威值来自 `x-ratelimit-limit/remaining/reset` 响应头（docs/RESEARCH.md §9.2）；
 * - `used` / `conditionalRequests` 是客户端侧计数器：每次发出请求 used+1；
 *   304 条件请求计入 used 但单独标记 conditionalRequests（GitHub 对 304 不扣限额）；
 * - `waitForReset` 的时钟与睡眠均可注入，测试不真等。
 */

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

function numOrNull(value: string): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
