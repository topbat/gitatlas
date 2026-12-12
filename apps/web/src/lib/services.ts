"use client";

/**
 * 边缘服务数据层：apps/api 之外的两个直接调用方——
 *  - services/translator（POST /v1/translate/doc，默认 http://localhost:4100）
 *  - services/diagram-builder（POST /v1/export/mermaid，默认 http://localhost:4310）
 * 与 api.ts 同一容错哲学：网络失败抛错由组件捕获展示降级 UI，页面永不白屏。
 * 地址可用 NEXT_PUBLIC_TRANSLATOR_URL / NEXT_PUBLIC_DIAGRAM_URL 覆盖。
 */
import type { DiagramIr, MermaidExportResponse, TranslatorDocResponse } from "./types";

export const TRANSLATOR_BASE =
  process.env.NEXT_PUBLIC_TRANSLATOR_URL ?? "http://localhost:4100";
export const DIAGRAM_BASE = process.env.NEXT_PUBLIC_DIAGRAM_URL ?? "http://localhost:4310";

/** 详情页固定携带的审定术语（locked：服务端注入 prompt 并参与译后 lint） */
const TRANSLATE_TERMS = [
  { termEn: "plugin registry", termZh: "插件注册表", status: "locked" as const },
];

/** 调用一键翻译；失败（网络/非 2xx）抛错，调用方展示「翻译服务不可用」并回落占位 */
export async function translateDoc(markdown: string): Promise<TranslatorDocResponse> {
  const res = await fetch(`${TRANSLATOR_BASE}/v1/translate/doc`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ markdown, terms: TRANSLATE_TERMS }),
  });
  if (!res.ok) throw new Error(`translator ${res.status}`);
  return (await res.json()) as TranslatorDocResponse;
}

/** IR → Mermaid 导出；sequence 类图返回 mermaid=null，调用方自行提示降级 */
export async function exportMermaid(ir: DiagramIr): Promise<MermaidExportResponse> {
  const res = await fetch(`${DIAGRAM_BASE}/v1/export/mermaid`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    // 服务端契约：body 即 DiagramIr 本身（DiagramIrSchema.safeParse(request.body)）
    body: JSON.stringify(ir),
  });
  if (!res.ok) throw new Error(`diagram-builder ${res.status}`);
  return (await res.json()) as MermaidExportResponse;
}

/** 轻量探活：按钮置灰判定用；服务不在或超时均视为不可用 */
export async function probeService(base: string, timeoutMs = 2500): Promise<boolean> {
  try {
    const res = await fetch(`${base}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok;
  } catch {
    return false;
  }
}
