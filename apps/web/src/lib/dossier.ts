/**
 * 深读页归一化层（纯函数，无 React / 网络依赖，node:test 可直接测）。
 *
 * 为什么要有这一层：API 的字段可能缺、tab 可能非法、旧数据可能没有
 * `contributorsCount` / `runbookRating`。页面只依赖这里产出的稳定形状，
 * 缺字段一律 `null` → 页面显示「—」，绝不用 0 / 空字符串冒充「已生成」。
 *
 * 契约见 packages/shared/src/dossier.ts（不要在这里发明端点或字段）。
 */
import {
  DEEP_DIVE_TABS,
  isDeepDiveTab,
  TAB_META,
  type DeepDiveTab,
  type DocsData,
  type TabEnvelope,
  type TabState,
} from "@gitatlas/shared";

import { fmtAsOf } from "./format";

export { DEEP_DIVE_TABS, TAB_META, isDeepDiveTab };

/** 缺失值的统一占位符：全站「—」，不写 0 / N/A / null */
export const DASH = "—";

export const TAB_STATE_LABEL: Record<TabState, string> = {
  ready: "数据完整",
  partial: "部分缺失",
  empty: "暂无内容",
};

/* ------------------------------ 基础读字段 ------------------------------ */

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

export function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function boolOrNull(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

/** 字符串数组：过滤非字符串与空串，保持原顺序 */
export function stringList(value: unknown): string[] {
  return asArray<unknown>(value).filter(
    (item): item is string => typeof item === "string" && item.trim() !== "",
  );
}

/* ------------------------------ 格式化 ------------------------------ */

/** 任意标量 → 字符串；null / 空串 / NaN →「—」 */
export function fmtMaybe(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return DASH;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : DASH;
  return value.trim() === "" ? DASH : value;
}

/** 整数（千分位）；缺失 →「—」 */
export function fmtMaybeInt(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? DASH
    : value.toLocaleString("en-US");
}

/** 已经是百分数（87.4 → "87.4%"）；缺失 →「—」 */
export function fmtMaybePct(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? DASH
    : `${value.toFixed(digits)}%`;
}

/** ISO 时间 → "2026-12-13 10:05"（UTC 切片，避免 SSR/CSR 时区不一致） */
export function fmtMaybeTime(iso: string | null | undefined): string {
  return iso ? fmtAsOf(iso) : DASH;
}

/** 0–1 可信度 → "0.93"；缺失 →「—」 */
export function fmtMaybeConfidence(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? DASH
    : value.toFixed(2);
}

export function shortSha(sha: string | null | undefined): string {
  const s = (sha ?? "").trim();
  return s === "" ? DASH : s.slice(0, 7);
}

/* ------------------------------ Tab 解析 ------------------------------ */

/**
 * `?tab=` → 合法 tab；非法 / 缺失 / 数组首项也非法时回落 overview。
 * URL 是唯一真源，服务端与 metadata 都走这一个函数，避免两处判断漂移。
 */
export function parseTab(value: string | string[] | undefined): DeepDiveTab {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && isDeepDiveTab(raw) ? raw : "overview";
}

/** 页内链接：只改 tab 参数，owner/repo 做 URL 编码 */
export function tabHref(owner: string, repo: string, tab: DeepDiveTab): string {
  return `/repo/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}?tab=${tab}`;
}

/** GitHub 外链：按路径段编码，保留 owner/repo 的斜杠 */
export function buildGithubUrl(fullName: string): string {
  return `https://github.com/${fullName
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

/* ------------------------------ Envelope 归一化 ------------------------------ */

const TAB_STATES: readonly TabState[] = ["ready", "partial", "empty"];

function isTabState(value: unknown): value is TabState {
  return typeof value === "string" && (TAB_STATES as readonly string[]).includes(value);
}

/**
 * 把 API 的任意 JSON 归一化成 `TabEnvelope<T>`：
 * - 未知 state：有 data 记 partial，无 data 记 empty（不假装 ready）；
 * - 缺 notes → []；notes 里非字符串/空串过滤掉；
 * - 缺 asOf → ""（页面显示「—」）；
 * - tab 以调用方请求的 tab 为准（URL 是唯一真源，防止响应串 tab）。
 */
export function normalizeEnvelope<T>(raw: unknown, tab: DeepDiveTab): TabEnvelope<T> {
  const obj = asRecord(raw);
  const data = obj && "data" in obj ? ((obj.data ?? null) as T | null) : null;
  const declared: TabState | null = isTabState(obj?.state) ? obj.state : null;
  // ready 但没有 data 是自相矛盾的响应：降为 empty，避免页面渲染一屏空卡片
  const state: TabState =
    declared === null ? (data === null ? "empty" : "partial") : declared === "ready" && data === null
      ? "empty"
      : declared;

  return {
    tab,
    asOf: textOrNull(obj?.asOf) ?? "",
    state,
    notes: stringList(obj?.notes),
    data,
  };
}

/* ------------------------------ 文档三态 ------------------------------ */

export type DocsMode = "source" | "translated" | "bilingual";

export type DocsModeAvailability = {
  source: boolean;
  translated: boolean;
  bilingual: boolean;
  /** 不可用时的原因（放按钮 title / 页面说明） */
  reason: string | null;
};

/** 有任意块存在非空译文才启用译文/双语；M2 未接翻译时两个按钮禁用并说明 */
export function docsModeAvailability(docs: DocsData | null): DocsModeAvailability {
  const hasTranslation = asArray<DocsData["blocks"][number]>(docs?.blocks).some(
    (block) => typeof block?.translated === "string" && block.translated.trim() !== "",
  );
  return {
    source: true,
    translated: hasTranslation,
    bilingual: hasTranslation,
    reason: hasTranslation ? null : "该仓库暂无中文译文（翻译任务尚未运行）",
  };
}

export type DocSegment = { kind: "text" | "code"; lang: string | null; text: string };

/**
 * 文档块原文按 ``` 围栏切成 text / code 段。只做这一件小事：
 * 不用 markdown 渲染器、不执行 HTML —— code 段由页面原样放进 `<pre>`。
 */
export function splitDocSegments(raw: string): DocSegment[] {
  const lines = (raw ?? "").split("\n");
  const segments: DocSegment[] = [];
  let buffer: string[] = [];
  let inCode = false;
  let lang: string | null = null;

  const flush = (kind: "text" | "code") => {
    if (buffer.length === 0) return;
    segments.push({ kind, lang: kind === "code" ? lang : null, text: buffer.join("\n") });
    buffer = [];
  };

  for (const line of lines) {
    const fence = line.trim().startsWith("```");
    if (fence && !inCode) {
      flush("text");
      inCode = true;
      lang = line.trim().slice(3).trim() || null;
      continue;
    }
    if (fence && inCode) {
      flush("code");
      inCode = false;
      lang = null;
      continue;
    }
    buffer.push(line);
  }
  // 未闭合围栏：按代码段处理，绝不丢内容
  flush(inCode ? "code" : "text");
  return segments;
}

/* ------------------------------ 仓库页头 ------------------------------ */

export type RepoHeader = {
  fullName: string;
  owner: string;
  name: string;
  description: string | null;
  topics: string[];
  language: string | null;
  stars: number | null;
  forks: number | null;
  openIssues: number | null;
  /** M2 新增字段；旧数据没有 → null →「—」 */
  contributorsCount: number | null;
  tier: "A" | "B" | "C" | null;
  health: number | null;
  learn: number | null;
  /** 0–1 可信度 */
  confidence: number | null;
  /** M2 新增：A/B/C/D；缺失 →「未评估」 */
  runbookRating: "A" | "B" | "C" | "D" | null;
  asOf: string | null;
  license: string | null;
  archived: boolean | null;
};

const TIERS = ["A", "B", "C"] as const;
const RUN_RATINGS = ["A", "B", "C", "D"] as const;

function pickString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const hit = textOrNull(obj[key]);
    if (hit !== null) return hit;
  }
  return null;
}

function pickNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const hit = numberOrNull(obj[key]);
    if (hit !== null) return hit;
  }
  return null;
}

/** `{ overall: 87 }` 与 `87` 两种评分形状都能读 */
function scoreOverall(value: unknown): number | null {
  const direct = numberOrNull(value);
  if (direct !== null) return direct;
  const obj = asRecord(value);
  return obj ? pickNumber(obj, ["overall", "score", "value"]) : null;
}

function pickTier(raw: unknown): "A" | "B" | "C" | null {
  const v = textOrNull(raw)?.toUpperCase();
  return v && (TIERS as readonly string[]).includes(v) ? (v as "A" | "B" | "C") : null;
}

function pickRunRating(raw: unknown): "A" | "B" | "C" | "D" | null {
  const v = textOrNull(raw)?.toUpperCase();
  return v && (RUN_RATINGS as readonly string[]).includes(v)
    ? (v as "A" | "B" | "C" | "D")
    : null;
}

/**
 * 详情接口不返回 `asOf` 时，用日指标序列的最后一天当「数据截至」。
 * 这是真实的数据日期（metrics_daily.dt），不是当前时间，也不是编的。
 */
function lastSeriesDay(obj: Record<string, unknown>): string | null {
  const series = asArray<Record<string, unknown>>(obj.series);
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const item = asRecord(series[i]);
    const day = textOrNull(item?.dt) ?? textOrNull(item?.date);
    if (day) return day;
  }
  return null;
}

/**
 * `GET /v1/repos/:owner/:repo` → RepoHeader。
 * 形状完全不像仓库（没有任何已知字段）时返回 null，页面显示「接口返回异常」，
 * 而不是渲染一张全是「—」的假页头。
 */
export function normalizeRepoHeader(raw: unknown, owner: string, repo: string): RepoHeader | null {
  const obj = asRecord(raw);
  if (!obj) return null;

  const knownKeys = [
    "fullName",
    "full_name",
    "id",
    "stars",
    "forks",
    "description",
    "tier",
    "primaryLanguage",
    "openIssues",
  ];
  if (!knownKeys.some((key) => key in obj)) return null;

  const fullName = pickString(obj, ["fullName", "full_name"]) ?? `${owner}/${repo}`;
  const [nameOwner, nameRepo] = fullName.split("/");
  const scores = asRecord(obj.scores);

  const confidenceRaw =
    pickNumber(obj, ["confidence", "conf", "trustScore"]) ??
    (scores ? pickNumber(scores, ["confidence", "conf", "trustScore"]) : null);
  // 后端可能给 0–100，统一到 0–1（仅做单位换算，不改数值语义）
  const confidence =
    confidenceRaw === null ? null : confidenceRaw > 1 && confidenceRaw <= 100
      ? confidenceRaw / 100
      : confidenceRaw;

  return {
    fullName,
    owner: nameOwner || owner,
    name: nameRepo || repo,
    description: pickString(obj, ["description", "desc"]),
    topics: stringList(obj.topics),
    language: pickString(obj, ["primaryLanguage", "primary_language", "language"]),
    stars: pickNumber(obj, ["stars", "stargazersCount", "stargazers_count"]),
    forks: pickNumber(obj, ["forks", "forksCount", "forks_count"]),
    openIssues: pickNumber(obj, ["openIssues", "open_issues", "openIssuesCount"]),
    contributorsCount: pickNumber(obj, [
      "contributorsCount",
      "contributors_count",
      "contributors",
    ]),
    tier: pickTier(obj.tier),
    health: scoreOverall(obj.health) ?? (scores ? scoreOverall(scores.health) : null),
    learn: scoreOverall(obj.learn) ?? (scores ? scoreOverall(scores.learn) : null),
    confidence,
    runbookRating: pickRunRating(
      obj.runbookRating ?? obj.runbook_rating ?? obj.runnableRating ?? obj.runnable_rating,
    ),
    asOf: pickString(obj, ["asOf", "as_of", "dataAsOf", "data_as_of"]) ?? lastSeriesDay(obj),
    license: pickString(obj, ["licenseSpdx", "license_spdx", "license"]),
    archived: boolOrNull(obj.archived),
  };
}

/* ------------------------------ 图 IR ------------------------------ */

export type DiagramNode = { id: string; label: string; layer: string; path: string | null };
export type DiagramEdge = { src: string; dst: string; type: string | null; evidence: string | null };

/** IR 只读：未知形状返回 null，页面退回「图未生成 / 清单不可用」说明，不臆造节点 */
export function parseDiagramIr(ir: unknown): { nodes: DiagramNode[]; edges: DiagramEdge[] } | null {
  const obj = asRecord(ir);
  if (!obj) return null;
  const rawNodes = asArray<unknown>(obj.nodes);
  const rawEdges = asArray<unknown>(obj.edges);
  if (rawNodes.length === 0) return null;

  const nodes: DiagramNode[] = [];
  for (const item of rawNodes) {
    const n = asRecord(item);
    const id = textOrNull(n?.id);
    if (!id) continue;
    nodes.push({
      id,
      label: textOrNull(n?.label) ?? id,
      layer: textOrNull(n?.layer) ?? "other",
      path: textOrNull(n?.path),
    });
  }
  if (nodes.length === 0) return null;

  const known = new Set(nodes.map((n) => n.id));
  const edges: DiagramEdge[] = [];
  for (const item of rawEdges) {
    const e = asRecord(item);
    const src = textOrNull(e?.src);
    const dst = textOrNull(e?.dst);
    // 端点不在 nodes 里就丢弃：不能给图补出 IR 里不存在的节点/连线
    if (!src || !dst || !known.has(src) || !known.has(dst)) continue;
    const ev = asRecord(e?.evidence);
    const evFile = textOrNull(ev?.file);
    edges.push({
      src,
      dst,
      type: textOrNull(e?.type),
      evidence: evFile ? `${evFile}${numberOrNull(ev?.line) !== null ? `:${ev?.line}` : ""}` : null,
    });
  }
  return { nodes, edges };
}

/** 事件流摘要：payload 里按常见键取一句人话；没有就 null（页面显示「—」） */
export function eventSummary(payload: Record<string, unknown> | null | undefined): string | null {
  const obj = asRecord(payload);
  if (!obj) return null;
  for (const key of ["summary", "title", "message", "text", "name", "tag", "action"]) {
    const hit = textOrNull(obj[key]);
    if (hit) return hit;
  }
  return null;
}
