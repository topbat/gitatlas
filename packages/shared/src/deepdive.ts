import { z } from "zod";
import { DEEP_DIVE_CHAPTERS } from "./tasks.js";

/** 深读报告（docs/DEEP-DIVE.md §3） */
export const ClaimKind = z.enum([
  "pattern", "tradeoff", "boundary", "violation", "scenario", "comparison",
]);
export type ClaimKind = z.infer<typeof ClaimKind>;

export const EvidenceSchema = z.object({
  path: z.string().min(1),
  lines: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).optional(),
  symbolPath: z.string().optional(),
  commitSha: z.string().min(7),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const ClaimSchema = z.object({
  kind: ClaimKind,
  statement: z.string().min(1),
  evidence: z.array(EvidenceSchema).min(1),
  factOrInference: z.enum(["fact", "inference"]),
  confidence: z.number().min(0).max(1),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const ChapterDocSchema = z.object({
  id: z.enum(DEEP_DIVE_CHAPTERS),
  title: z.string(),
  status: z.enum(["final", "partial", "stale"]),
  confidence: z.number().min(0).max(1),
  claims: z.array(ClaimSchema),
  figures: z
    .array(
      z.object({
        c4Level: z.enum(["context", "container", "component"]).optional(),
        format: z.enum(["mermaid", "ir"]),
        spec: z.string(),
      }),
    )
    .default([]),
  quiz: z
    .array(
      z.object({
        question: z.string(),
        answerEvidence: z.array(z.string()).min(1),
      }),
    )
    .default([]),
  modelUsage: z.object({ model: z.string(), costUsd: z.number() }).optional(),
});
export type ChapterDoc = z.infer<typeof ChapterDocSchema>;

export const DeepDiveReportSchema = z.object({
  reportId: z.string(),
  tier: z.enum(["A", "B", "C"]),
  coverage: z.object({ topModulesTotal: z.number().int(), covered: z.number().int() }),
  chapters: z.array(ChapterDocSchema),
});
export type DeepDiveReport = z.infer<typeof DeepDiveReportSchema>;

/** A5 违背点红线（DEEP-DIVE §7）：全正面报告判不合格 */
export function checkViolationRedLine(report: DeepDiveReport): {
  ok: boolean;
  violationCount: number;
} {
  const a5 = report.chapters.find((c) => c.id === "A5_principles");
  const violationCount =
    a5?.claims.filter((c) => c.kind === "violation" && c.factOrInference === "fact").length ?? 0;
  return { ok: violationCount >= 3, violationCount };
}
