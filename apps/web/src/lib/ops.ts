/**
 * 采集可观测的数据层（服务端）。
 *
 * 只读 `/v1/ops/*`，3s 超时，取不到就返回 `null` 由页面显示「接口未连接」，
 * 绝不拿 0 冒充「很健康」——这个页面的存在意义就是让「采集坏了」看得见。
 */
import { API_BASE } from "./server-api";

const TIMEOUT_MS = 3000;

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export type OpsTask = {
  name: string;
  priority: "P0" | "P1" | "P2";
  description: string;
  crons: string[];
  eventDriven: boolean;
  timeoutMs: number;
  maxAttempts: number;
  idempotencyKey: string;
  lastRun: string | null;
  successRate24h: number | null;
  successRate7d: number | null;
  runs24h: { ok: number; failed: number; skipped: number };
  runs7d: { ok: number; failed: number; skipped: number };
  failed24h: number;
  etagHitRate24h: number | null;
  costRequests24h: number;
  backlog: number;
  nextRun: string | null;
};

export type OpsTasksResponse = {
  generatedAt?: string;
  tasks: OpsTask[];
  quota?: { dt: string; windows: Array<{ window: string; used: number; limit: number; ratio: number }> };
  hint?: string;
};

export type OpsFreshnessMetric = {
  p50: number | null;
  p95: number | null;
  samples: number;
  windowHours: number;
  definition: string;
  available?: boolean;
  hint?: string;
};

export type OpsFreshnessResponse = {
  generatedAt?: string;
  metrics: Record<string, OpsFreshnessMetric>;
  hint?: string;
};

export type DeadLetter = {
  id: number;
  task: string;
  payload: unknown;
  errorKind: string;
  errorMessage: string;
  attempts: number;
  createdAt: string;
  replayedRunId: number | null;
  replayedAt: string | null;
  resolved: boolean;
};

export type OpsDlqResponse = { items: DeadLetter[]; hint?: string };

export function getOpsTasks() {
  return getJson<OpsTasksResponse>("/v1/ops/tasks");
}

export function getOpsFreshness() {
  return getJson<OpsFreshnessResponse>("/v1/ops/freshness");
}

export function getOpsDlq() {
  return getJson<OpsDlqResponse>("/v1/ops/dlq?limit=20");
}

export function getOpsQuota() {
  return getJson<OpsTasksResponse["quota"] | null>("/v1/ops/quota");
}
