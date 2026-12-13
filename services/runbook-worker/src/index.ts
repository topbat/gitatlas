/**
 * runbook-worker：运行方案生成 + 沙箱验证 + 验证结果落库。
 *
 * 工厂 / CLI 说明（M3）：
 * - `generateRunbook` 是确定性规则生成器，不调 LLM，可用于 CLI / API / 测试。
 * - `verifyRunbook` 通过 `SandboxProvider` 注入沙箱（mock / e2b）。CI 默认只跑
 *   mock；真实 E2B 由后台任务注入，避免流水线误烧配额。
 * - 验证结果通过 `persistVerification(db, input)`（或工厂
 *   `createVerificationStore(db)`）落 `runbook_verifications`，唯一键
 *   `(repoId, commitSha)`，重复执行是更新而不是追加。
 *
 * 典型编排（由 API / 任务层调用，本文件不自动连库）：
 *
 *   const db = createDb(process.env.DATABASE_URL!);
 *   const runbook = generateRunbook({ repoId, fullName, commitSha, files });
 *   const result = await verifyRunbook(runbook, provider);
 *   await persistVerification(db, {
 *     repoId,
 *     commitSha,
 *     grade: result.grade,
 *     sandbox: result.sandbox,
 *     result: result.httpProbe ? `HTTP ${result.httpProbe.status}` : null,
 *     // VerificationResult 用 passed:boolean，落库要求 status 原文，
 *     // 这里显式映射，不把 passed/exitCode 塞进 steps
 *     steps: result.steps.map((step) => ({
 *       order: step.order,
 *       title: step.command,
 *       status: step.passed ? "pass" : "fail",
 *       durationMs: step.durationMs,
 *     })),
 *   });
 */

export * from "./schema.js";
export * from "./generator.js";
export * from "./devcontainer.js";
export * from "./verify-store.js";

export const RUNBOOK_WORKER_READY = true;
