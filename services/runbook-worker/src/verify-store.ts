/**
 * 运行验证落库（M3）：把沙箱验证结果从「内存里算完就丢」变成可审计证据。
 *
 * 唯一键 `(repoId, commitSha)`：同一 commit 的验证结果只有一行，重复执行
 * 是更新而不是追加；换 commit 才产生新证据。
 *
 * 字段纪律：`steps` 只归一化为 `{ order, title, status, durationMs, output }`，
 * **不**凭空补 `passed` / `exitCode` / `timeout` 等字段。`status` 是步骤结果
 * 字符串的原文，调用方给什么就存什么（如 "pass" / "skipped" / "npm ERR!"），
 * 便于失败时直接看到沙箱原话。
 */

import { sql } from "drizzle-orm";
import { runbookVerifications } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";

export const VERIFICATION_STEP_KEYS = ["order", "title", "status", "durationMs", "output"] as const;

/** 归一化后的步骤；只有五个字段。 */
export type PersistedVerificationStep = {
  order: number;
  title: string;
  status: string;
  durationMs: number | null;
  output: string | null;
};

/** 调用方传入的步骤：status 必填字符串；其余可缺省（缺省存 null，不补 0/空串）。 */
export type VerificationStepInput = {
  order?: number;
  title?: string;
  status: string;
  durationMs?: number;
  output?: string;
};

export type PersistVerificationInput = {
  repoId: number;
  commitSha: string;
  grade: "A" | "B" | "C" | "D";
  sandbox?: string | null;
  /** 完成判定原文，如「HTTP 200 · 首页截图已存」 */
  result?: string | null;
  steps: readonly VerificationStepInput[];
  /** 缺省 = 当前时间；测试可固定 */
  verifiedAt?: Date | string;
};

export type PersistedVerification = {
  repoId: number;
  commitSha: string;
  grade: "A" | "B" | "C" | "D";
  sandbox: string | null;
  result: string | null;
  steps: PersistedVerificationStep[];
  verifiedAt: Date;
};

function toDate(value: Date | string | undefined): Date {
  if (value === undefined) return new Date();
  return value instanceof Date ? value : new Date(value);
}

/**
 * 步骤归一化：顺序号缺省用数组下标；title/status 缺省为空串（不编造步骤名）。
 * `durationMs` 必须是非负有限数，否则存 null——「不知道耗时」不能写成 0。
 */
export function normalizeSteps(steps: readonly VerificationStepInput[]): PersistedVerificationStep[] {
  return steps.map((step, index) => {
    const order = Number.isInteger(step.order) && (step.order as number) >= 0 ? (step.order as number) : index;
    const durationMs =
      typeof step.durationMs === "number" && Number.isFinite(step.durationMs) && step.durationMs >= 0
        ? Math.trunc(step.durationMs)
        : null;
    return {
      order,
      title: typeof step.title === "string" ? step.title : "",
      status: typeof step.status === "string" ? step.status : String(step.status ?? ""),
      durationMs,
      output: typeof step.output === "string" ? step.output : null,
    };
  });
}

/** 归一化输入：供 CLI / API / 测试共用，不触碰数据库。 */
export function normalizeVerification(input: PersistVerificationInput): PersistedVerification {
  return {
    repoId: input.repoId,
    commitSha: input.commitSha,
    grade: input.grade,
    sandbox: input.sandbox ?? null,
    result: input.result ?? null,
    steps: normalizeSteps(input.steps),
    verifiedAt: toDate(input.verifiedAt),
  };
}

/**
 * upsert `runbook_verifications`（唯一键 repoId + commitSha），返回落库后的行。
 * 幂等：同一输入重复调用只更新一行，`verifiedAt` 以本次为准。
 */
export async function persistVerification(db: Db, input: PersistVerificationInput) {
  const normalized = normalizeVerification(input);
  const [row] = await db
    .insert(runbookVerifications)
    .values({
      repoId: normalized.repoId,
      commitSha: normalized.commitSha,
      grade: normalized.grade,
      sandbox: normalized.sandbox,
      result: normalized.result,
      steps: normalized.steps,
      verifiedAt: normalized.verifiedAt,
    })
    .onConflictDoUpdate({
      target: [runbookVerifications.repoId, runbookVerifications.commitSha],
      set: {
        grade: sql`excluded.grade`,
        sandbox: sql`excluded.sandbox`,
        result: sql`excluded.result`,
        steps: sql`excluded.steps`,
        verifiedAt: sql`excluded.verified_at`,
      },
    })
    .returning();
  return row;
}

/** 工厂：把 db 绑定进一个可注入的持久化器（CLI / 任务 worker 复用同一实例）。 */
export function createVerificationStore(db: Db) {
  return {
    persist: (input: PersistVerificationInput) => persistVerification(db, input),
    normalize: normalizeVerification,
  };
}
