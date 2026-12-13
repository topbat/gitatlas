/**
 * 仓库问答契约（M3，docs/AI.md §5.2）。
 *
 * 红线：答案里的每条引用都必须能在检索到的 chunk 里找到；行号漂移降级到
 * 文件级，文件不存在则该答案作废重生成。`citationStats` 是验收（≥90%）
 * 的唯一依据，因此随响应一起返回，并落 `citation_checks` 台账。
 */
import { z } from "zod";

export const ASK_MAX_QUESTION = 2000;
export const ASK_MAX_CITATIONS = 12;

export const AskCitationSchema = z.object({
  path: z.string().min(1),
  /** 行号区间；降级到文件级时为 null */
  lines: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).nullable(),
  quote: z.string().nullable(),
  /** ok = 路径+行号都在 chunk 内；degraded = 行号漂移已收窄；invalid = 丢弃 */
  verdict: z.enum(["ok", "degraded", "invalid"]),
});
export type AskCitation = z.infer<typeof AskCitationSchema>;

export const AskCitationStatsSchema = z.object({
  total: z.number().int().nonnegative(),
  ok: z.number().int().nonnegative(),
  degraded: z.number().int().nonnegative(),
  invalid: z.number().int().nonnegative(),
});
export type AskCitationStats = z.infer<typeof AskCitationStatsSchema>;

export const AskResponseSchema = z.object({
  answer: z.string().min(1),
  citations: z.array(AskCitationSchema).max(ASK_MAX_CITATIONS),
  confidence: z.number().min(0).max(1),
  /** 网关不可用或引用校验未过时为 true；页面必须显示「未证实」而不是装作正常 */
  degraded: z.boolean(),
  attempts: z.number().int().nonnegative(),
  citationStats: AskCitationStatsSchema,
  /** 记录一次问答用于台账；页面可显示给用户 */
  queryId: z.string().min(1),
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

export const AskRequestSchema = z.object({
  question: z.string().min(1).max(ASK_MAX_QUESTION),
});
export type AskRequest = z.infer<typeof AskRequestSchema>;

/** 逐条判定引用（与 rag-worker 的 validateCitations 同口径，供 API 落台账） */
export function summarizeVerdicts(citations: AskCitation[]): AskCitationStats {
  const stats: AskCitationStats = { total: citations.length, ok: 0, degraded: 0, invalid: 0 };
  for (const c of citations) {
    if (c.verdict === "ok") stats.ok += 1;
    else if (c.verdict === "degraded") stats.degraded += 1;
    else stats.invalid += 1;
  }
  return stats;
}

/** 引用准确率：ok / (ok + degraded + invalid)；无引用时为 null（不是 0） */
export function citationAccuracy(stats: AskCitationStats): number | null {
  const considered = stats.ok + stats.degraded + stats.invalid;
  if (considered === 0) return null;
  return stats.ok / considered;
}
