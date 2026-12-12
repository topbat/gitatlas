import { z } from "zod";
import type { IndexedChunk } from "./search.js";
import type { GatewayClient } from "./gateway.js";

/** RAG 问答（docs/AI.md §5.2）：检索 → 生成 → 引用校验 → 失败重试 → 文件级降级 */

export const AnswerSchema = z.object({
  answer: z.string().min(1),
  citations: z
    .array(
      z.object({
        path: z.string().min(1),
        lines: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).optional(),
        quote: z.string().optional(),
      }),
    )
    .min(1),
  confidence: z.number().min(0).max(1).default(0.6),
});
export type Answer = z.infer<typeof AnswerSchema>;

const SYSTEM = `你是 GitAtlas 的仓库问答助手。
规则：
1. 只根据提供的代码片段回答；片段不足以回答时明确说"无法从代码证实"。
2. 每个结论必须给 citations：{path, lines:[起,止]}，path/行号必须来自提供的片段。
3. 区分事实与推断，推断处降低 confidence。
4. 中文回答，术语保留英文。
输出 JSON：{"answer":"…","citations":[{"path":"…","lines":[1,20],"quote":"…"}],"confidence":0.0}`;

function contextBlock(chunks: IndexedChunk[]): string {
  return chunks
    .map(
      (c, i) =>
        `[片段${i + 1}] ${c.path}:${c.startLine}-${c.endLine}\n${c.content.slice(0, 1500)}`,
    )
    .join("\n\n---\n\n");
}

function validateCitations(answer: Answer, chunks: IndexedChunk[]): "ok" | "degrade" | "fail" {
  const byPath = new Map(chunks.map((c) => [c.path, c]));
  let allOk = true;
  for (const cite of answer.citations) {
    const chunk = byPath.get(cite.path);
    if (!chunk) return "fail"; // 引用了未检索到的文件 → 重生成
    if (cite.lines) {
      const [s, e] = cite.lines;
      if (s < chunk.startLine - 5 || e > chunk.endLine + 5) {
        allOk = false; // 行号漂移 → 文件级降级
        cite.lines = [chunk.startLine, chunk.endLine];
      }
    }
  }
  return allOk ? "ok" : "degrade";
}

export type AskResult = {
  answer: Answer | null;
  degradedToFileLevel: boolean;
  attempts: number;
  errors: string[];
};

export async function ask(
  question: string,
  retrieved: IndexedChunk[],
  callGateway: GatewayClient,
  maxAttempts = 3,
): Promise<AskResult> {
  const errors: string[] = [];
  const user = `问题：${question}\n\n代码片段：\n${contextBlock(retrieved)}\n\n输出 JSON（Answer）。`;
  let last: Answer | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await callGateway({
      task: "rag_answer",
      system: SYSTEM,
      messages: [{ role: "user", content: user }],
      jsonMode: true,
    });
    let candidate: Answer;
    try {
      candidate = AnswerSchema.parse(JSON.parse(res.content));
    } catch (e) {
      errors.push(`attempt ${attempt}: ${e instanceof Error ? e.message.slice(0, 120) : "parse error"}`);
      continue;
    }
    const verdict = validateCitations(candidate, retrieved);
    if (verdict === "ok") {
      return { answer: candidate, degradedToFileLevel: false, attempts: attempt, errors };
    }
    if (verdict === "degrade") {
      // 行号越界已收敛为文件级引用 —— 可直接接受
      return { answer: candidate, degradedToFileLevel: true, attempts: attempt, errors };
    }
    last = candidate;
    errors.push(`attempt ${attempt}: cited unknown file`);
  }
  // 全部失败：退化为文件级引用
  if (last) {
    const fixed: Answer = {
      ...last,
      citations: last.citations
        .filter((c) => retrieved.some((r) => r.path === c.path))
        .map((c) => ({ path: c.path })),
      confidence: Math.min(last.confidence, 0.4),
    };
    if (fixed.citations.length) {
      return { answer: fixed, degradedToFileLevel: true, attempts: maxAttempts, errors };
    }
  }
  return { answer: null, degradedToFileLevel: false, attempts: maxAttempts, errors };
}
