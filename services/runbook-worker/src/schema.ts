import { z } from "zod";

/**
 * 运行方案（runbook）与可运行度评级（docs/METRICS.md §6.3、RESEARCH §10）
 * 生成是确定性的（manifest 规则），验证通过 SandboxProvider 接口注入（Mock/E2B）。
 */

export const RunbookStepSchema = z.object({
  order: z.number().int().nonnegative(),
  kind: z.enum(["install", "config", "build", "run", "verify"]),
  title: z.string(),
  command: z.string(),
  /** 需要用户提供的环境变量/密钥（B 级来源） */
  requiresManualConfig: z.boolean().default(false),
});
export type RunbookStep = z.infer<typeof RunbookStepSchema>;

export const RunbookSchema = z.object({
  repoId: z.number().int(),
  fullName: z.string(),
  commitSha: z.string().min(7),
  stack: z.enum(["node", "python", "rust", "go", "docker", "compose", "unknown"]),
  steps: z.array(RunbookStepSchema),
  ports: z.array(z.number().int()).default([]),
  notes: z.array(z.string()).default([]),
});
export type Runbook = z.infer<typeof RunbookSchema>;

export const VerificationResultSchema = z.object({
  runbookId: z.string(),
  grade: z.enum(["A", "B", "C", "D"]),
  steps: z.array(
    z.object({
      order: z.number().int(),
      command: z.string(),
      exitCode: z.number().int().nullable(),
      durationMs: z.number().int().nonnegative(),
      passed: z.boolean(),
    }),
  ),
  httpProbe: z
    .object({ port: z.number(), status: z.number().nullable() })
    .nullable(),
  verifiedAt: z.string(),
  sandbox: z.enum(["mock", "e2b"]),
});
export type VerificationResult = z.infer<typeof VerificationResultSchema>;

/** 沙箱 Provider：E2B 生产实现 + Mock 测试实现共用此接口 */
export interface SandboxProvider {
  readonly name: "mock" | "e2b";
  run(command: string, opts?: { timeoutMs?: number }): Promise<{ exitCode: number; durationMs: number }>;
  probeHttp(port: number): Promise<number | null>;
}
