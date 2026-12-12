import { z } from "zod";

/** 变更摘要（docs/AI.md §7）：结构化变更集 → 人话摘要 + learning_impact */

export const ApiDiffSchema = z.object({
  kind: z.enum(["added", "removed", "signature_changed"]),
  symbol: z.string().min(1),
  before: z.string().optional(),
  after: z.string().optional(),
  path: z.string().optional(),
});
export type ApiDiff = z.infer<typeof ApiDiffSchema>;

export const ChangeSetSchema = z.object({
  repoId: z.number().int(),
  fullName: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  releaseTitle: z.string().optional(),
  fileStats: z
    .array(z.object({ dir: z.string(), added: z.number().int(), removed: z.number().int() }))
    .default([]),
  apiDiffs: z.array(ApiDiffSchema).default([]),
  depsChanged: z.array(z.string()).default([]),
  /** 截断至 200 条（AI.md §7.1） */
  commitMessages: z.array(z.string()).default([]),
  licenseChanged: z.boolean().default(false),
});
export type ChangeSet = z.infer<typeof ChangeSetSchema>;

export const BreakingKind = z.enum([
  "api_removed", "signature_changed", "behavior_changed", "config_changed", "deprecated",
]);

export const DiffSummarySchema = z.object({
  summary: z.string().min(1),
  highlights: z.array(z.string()).default([]),
  breaking_changes: z
    .array(
      z.object({
        kind: BreakingKind,
        symbol: z.string().default(""),
        before: z.string().optional(),
        after: z.string().optional(),
        migration: z.string().default(""),
        confidence: z.number().min(0).max(1).default(0.7),
      }),
    )
    .default([]),
  deprecations: z.array(z.string()).default([]),
  security: z.array(z.string()).default([]),
  license_change: z.string().nullable().default(null),
  upgrade_effort: z.enum(["low", "medium", "high"]).default("low"),
  audience: z.array(z.enum(["user", "plugin_author", "contributor"])).default(["user"]),
  learning_impact: z
    .object({
      affected_docs: z.array(z.string()).default([]),
      stale_lessons: z.array(z.string()).default([]),
    })
    .default({ affected_docs: [], stale_lessons: [] }),
  confidence: z.number().min(0).max(1).default(0.7),
});
export type DiffSummary = z.infer<typeof DiffSummarySchema>;

/** 破坏性变更检测（路由依据：breaking → 必须 pro，docs/AI.md §7.1） */
export function hasBreakingChanges(cs: ChangeSet): boolean {
  if (cs.apiDiffs.some((d) => d.kind === "removed" || d.kind === "signature_changed")) return true;
  if (cs.licenseChanged) return true;
  return cs.commitMessages.some(
    (m) => m.includes("BREAKING CHANGE") || /(^|\s)refactor!|feat!|fix!/.test(m),
  );
}

/** 轻量 semver major 检测（v1.2.3 → v2.0.0 视为 breaking） */
export function isMajorBump(from: string, to: string): boolean {
  const parse = (t: string) => /v?(\d+)\./.exec(t)?.[1];
  const a = parse(from);
  const b = parse(to);
  return a !== undefined && b !== undefined && Number(b) > Number(a);
}
