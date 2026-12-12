import { z } from "zod";

/** 一键翻译（docs/I18N.md）：块、术语、译文 */

export const DocBlockSchema = z.object({
  repoId: z.number().int(),
  path: z.string(),
  commitSha: z.string().min(7),
  blockIndex: z.number().int().nonnegative(),
  heading: z.string().optional(),
  /** mdast 序列化后的可译文本；代码块等不译节点不在此列 */
  sourceText: z.string(),
  /** blake3/sha256，增量重译的判定键 */
  blockHash: z.string(),
  astMeta: z.record(z.unknown()).default({}),
});
export type DocBlock = z.infer<typeof DocBlockSchema>;

export const TranslationSchema = z.object({
  blockHash: z.string(),
  lang: z.string().default("zh"),
  text: z.string(),
  model: z.string(),
  pipelineVersion: z.string(),
  status: z.enum(["ok", "partial"]),
  quality: z
    .object({
      codeIntact: z.boolean(),
      anchorPreserved: z.boolean(),
      termViolations: z.number().int().nonnegative().default(0),
    })
    .optional(),
});
export type Translation = z.infer<typeof TranslationSchema>;

export const TermStatus = z.enum(["machine", "reviewed", "locked"]);
export type TermStatus = z.infer<typeof TermStatus>;

export const TermSchema = z.object({
  termEn: z.string().min(1),
  termZh: z.string().min(1),
  domain: z.string().default("general"),
  status: TermStatus.default("machine"),
  aliases: z.array(z.string()).default([]),
  doNotTranslate: z.boolean().default(false),
  source: z.record(z.unknown()).optional(),
});
export type Term = z.infer<typeof TermSchema>;

/** 绝不译清单（I18N §8）：管线中用占位符保护，这里给规则名 */
export const NEVER_TRANSLATE = [
  "code_block", "inline_code", "url", "anchor", "frontmatter_key", "html_tag",
  "file_path", "command", "env_var", "commit_sha", "version_number",
  "mermaid_node_id", "license_text", "issue_ref",
] as const;

/** 术语 lint：locked 术语未按库译出即违规（I18N §5） */
export function lintLockedTerms(
  sourceText: string,
  translatedText: string,
  lockedTerms: Array<Pick<Term, "termEn" | "termZh" | "doNotTranslate">>,
): { violations: number; details: string[] } {
  const details: string[] = [];
  for (const t of lockedTerms) {
    if (t.doNotTranslate) continue;
    const presentInSource = sourceText.includes(t.termEn);
    const correctlyTranslated = translatedText.includes(t.termZh);
    const englishLeft = translatedText.includes(t.termEn);
    if (presentInSource && !correctlyTranslated && !englishLeft) {
      details.push(`term "${t.termEn}" 未按审定译法 "${t.termZh}" 翻译`);
    }
  }
  return { violations: details.length, details };
}

/** 代码完整性红线（I18N §5）：译前译后代码块逐字节一致 */
export function verifyCodeBlocksIntact(
  sourceCodeBlocks: string[],
  translatedCodeBlocks: string[],
): boolean {
  if (sourceCodeBlocks.length !== translatedCodeBlocks.length) return false;
  return sourceCodeBlocks.every((b, i) => b === translatedCodeBlocks[i]);
}
