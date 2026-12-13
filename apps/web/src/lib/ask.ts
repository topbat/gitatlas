/**
 * 仓库问答的展示层归一化（M3，契约 packages/shared/src/qa.ts）。
 *
 * 为什么单独一层：
 * - 旧版 /v1/repos/:id/ask 还没有 `citationStats` / `queryId`，页面不能因为缺字段就崩；
 * - `citationStats` 缺失或与 citations 对不上时按 verdict 重算，绝不照抄一个更大的数字；
 * - `path:line` → GitHub blob 链接只在这里生成一次，行号降级（null）显式标注「文件级」。
 *
 * 本文件不发起网络请求，node:test 可直接测。
 */
import type { AskCitation, AskCitationStats } from "@gitatlas/shared";

/** 与 packages/shared/src/qa.ts 的 ASK_MAX_QUESTION 保持一致（客户端不引入 shared 运行时） */
export const ASK_QUESTION_LIMIT = 2000;

export type AskView = {
  answer: string;
  citations: AskCitation[];
  /** 0–1；缺失或越界时为 null（显示「—」） */
  confidence: number | null;
  degraded: boolean;
  attempts: number | null;
  stats: AskCitationStats;
  /** 旧版 API 没有；缺失时为 null，页面不展示记录号 */
  queryId: string | null;
};

const VERDICTS = ["ok", "degraded", "invalid"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonNegativeInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function toCitation(raw: unknown): AskCitation | null {
  if (!isRecord(raw)) return null;
  const path = typeof raw.path === "string" ? raw.path.trim() : "";
  if (!path) return null;
  if (typeof raw.verdict !== "string" || !(VERDICTS as readonly string[]).includes(raw.verdict)) return null;

  let lines: AskCitation["lines"] = null;
  if (Array.isArray(raw.lines) && raw.lines.length === 2) {
    const from = nonNegativeInt(raw.lines[0]);
    const to = nonNegativeInt(raw.lines[1]);
    if (from === null || to === null) return null;
    lines = [from, to];
  } else if (raw.lines !== null && raw.lines !== undefined) {
    return null;
  }

  return {
    path,
    lines,
    quote: typeof raw.quote === "string" && raw.quote.trim() !== "" ? raw.quote : null,
    verdict: raw.verdict as AskCitation["verdict"],
  };
}

function summarizeVerdicts(citations: AskCitation[]): AskCitationStats {
  const stats: AskCitationStats = { total: citations.length, ok: 0, degraded: 0, invalid: 0 };
  for (const citation of citations) {
    if (citation.verdict === "ok") stats.ok += 1;
    else if (citation.verdict === "degraded") stats.degraded += 1;
    else stats.invalid += 1;
  }
  return stats;
}

/** 统计只接受「四项内部自洽且与 citations 条数一致」的后端值，否则重算 */
function statsFrom(raw: unknown, citations: AskCitation[]): AskCitationStats {
  if (isRecord(raw)) {
    const total = nonNegativeInt(raw.total);
    const ok = nonNegativeInt(raw.ok);
    const degraded = nonNegativeInt(raw.degraded);
    const invalid = nonNegativeInt(raw.invalid);
    if (
      total !== null &&
      ok !== null &&
      degraded !== null &&
      invalid !== null &&
      total === ok + degraded + invalid &&
      total === citations.length
    ) {
      return { total, ok, degraded, invalid };
    }
  }
  return summarizeVerdicts(citations);
}

/**
 * 把任意响应归一成 AskView；答案文本缺失时返回 null（调用方显示「问答服务不可用」，
 * 绝不拼一句假答案）。
 */
export function normalizeAskResponse(raw: unknown): AskView | null {
  if (!isRecord(raw)) return null;
  const answer = typeof raw.answer === "string" ? raw.answer.trim() : "";
  if (!answer) return null;

  const citations = (Array.isArray(raw.citations) ? raw.citations : [])
    .map(toCitation)
    .filter((citation): citation is AskCitation => citation !== null)
    .slice(0, 12);

  const stats = statsFrom(raw.citationStats, citations);
  const confidence =
    typeof raw.confidence === "number" && Number.isFinite(raw.confidence) && raw.confidence >= 0 && raw.confidence <= 1
      ? raw.confidence
      : null;

  return {
    answer,
    citations,
    confidence,
    /**
     * 旧版 API 没有 degraded 时，用引用判定兜底：有降级 / 丢弃的引用就不能装作「已证实」。
     */
    degraded: typeof raw.degraded === "boolean" ? raw.degraded : stats.degraded + stats.invalid > 0,
    attempts: nonNegativeInt(raw.attempts),
    stats,
    queryId: typeof raw.queryId === "string" && raw.queryId.trim() !== "" ? raw.queryId : null,
  };
}

/* ------------------------------ 引用展示 ------------------------------ */

const REPO_SEGMENT = /^[A-Za-z0-9._-]+$/;

function encodePath(path: string): string {
  return path
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/**
 * 引用 → GitHub blob 链接。
 * - 行号区间 → `#L10-L20`，单行 → `#L10`；
 * - 行号为 null（行号漂移降级到文件级）→ 文件链接，不带 fragment；
 * - 仓库名或路径非法 → null，页面退化成纯文本，不造一个必然 404 的链接。
 * 分支用 HEAD，避免猜 main/master。
 */
export function citationHref(repoFullName: string, citation: AskCitation): string | null {
  const parts = repoFullName.split("/");
  if (parts.length !== 2 || !parts.every((part) => REPO_SEGMENT.test(part) && part !== "." && part !== "..")) {
    return null;
  }
  const path = encodePath(citation.path);
  if (!path) return null;

  const base = `https://github.com/${parts[0]}/${parts[1]}/blob/HEAD/${path}`;
  const lines = citation.lines;
  if (!lines) return base;
  const [from, to] = lines;
  if (from < 1) return base;
  return to > from ? `${base}#L${from}-L${to}` : `${base}#L${from}`;
}

/** 引用标签：有行号 `path:10-20`，降级文件级时显式写出来 */
export function citationLabel(citation: AskCitation): string {
  const lines = citation.lines;
  if (!lines) return `${citation.path}（文件级，未定位到行）`;
  const [from, to] = lines;
  if (from < 1) return citation.path;
  return to > from ? `${citation.path}:${from}-${to}` : `${citation.path}:${from}`;
}

/** 引用统计的一句话总结：「引用 5 条：4 条核实、1 条降级」 */
export function describeCitationStats(stats: AskCitationStats): string {
  if (stats.total === 0) return "无引用：答案没有给出可核实的代码位置。";
  const parts = [`${stats.ok} 条核实`];
  if (stats.degraded > 0) parts.push(`${stats.degraded} 条降级`);
  if (stats.invalid > 0) parts.push(`${stats.invalid} 条丢弃`);
  return `引用 ${stats.total} 条：${parts.join("、")}`;
}

/** 单条引用是否已降级 / 不可信（页面加「未证实」角标） */
export function isDegradedCitation(citation: AskCitation): boolean {
  return citation.verdict !== "ok";
}
