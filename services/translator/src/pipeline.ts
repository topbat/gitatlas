/** 翻译执行与校验（docs/I18N.md §2/§5）：网关调用、占位回填、红线校验、重试与合并。 */
import {
  TASKS,
  lintLockedTerms,
  verifyCodeBlocksIntact,
  type DocBlock,
  type Term,
  type Translation,
} from "@gitatlas/shared";
import {
  PIPELINE_VERSION,
  countAnchors,
  countHeadings,
  extractCodeBlocks,
  metaOf,
  type BlockAstMeta,
  type TokenRef,
} from "./parse.js";

export type TranslateFnRequest = {
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  jsonMode: boolean;
  mockResponse?: string;
  maxTokens?: number;
};

/** 可注入的翻译函数：测试直连模型替身（不经网络），生产走 ai-gateway HTTP。 */
export type TranslateFn = (req: TranslateFnRequest) => Promise<{ content: string; model: string }>;

export type TranslateOptions = {
  /** ai-gateway 地址；默认 GATEWAY_URL env，再默认 http://localhost:4100 */
  gatewayUrl?: string;
  /** 测试注入：绕过网络直连模型替身 */
  translateFn?: TranslateFn;
  /** locked 术语：拼进 system（稳定前缀，利于缓存）+ 译后 lint */
  lockedTerms?: Term[];
  /** 透传网关（仅 mock provider 接受，测试用） */
  mockResponse?: string;
  maxTokens?: number;
  /** 校验失败重试次数，默认 1（docs/I18N.md §2） */
  retries?: number;
  /** 增量（docs/I18N.md §4）：blockHash 命中且 status=ok 的译文直接复用，不调模型 */
  previous?: Translation[];
};

export type TranslateRunResult = { translations: Translation[]; calls: number };

type Quality = NonNullable<Translation["quality"]>;

/** «Tn» 占位符 */
const TOKEN_RE = /«T(\d+)»/g;

/**
 * system prompt：全局规则在前、术语表拼在尾部——同术语表下前缀逐字节稳定，
 * 对齐 docs/I18N.md §2「Prompt 排列（稳定 → 变化）」的前缀缓存要求。
 */
export function buildSystemPrompt(lockedTerms: Term[] = []): string {
  const lines = [
    "你是技术文档译者。把用户消息中的段落数组逐条从英文翻译为简体中文，并输出 JSON。",
    "规则：",
    '1. 只输出 JSON 对象 {"translations": string[]}，与输入段落一一对应、顺序一致、数量相等。',
    "2. «T0»、«T1» 等占位符代表行内代码或 URL，必须原样保留：不得翻译、改写、增删。",
    "3. 保留 Markdown 结构：行首 # 标题标记、**加粗**、*强调*、[链接文本](«Tn») 结构原样保留，仅翻译自然语言。",
    "4. 代码、命令、文件路径、URL、HTML 标签、版本号一律不译。",
    "5. 中文与英文/数字之间加一个空格。",
  ];
  if (lockedTerms.length > 0) {
    lines.push("审定术语表（locked，译文中必须采用以下译法）：");
    for (const t of lockedTerms) lines.push(`- ${t.termEn} → ${t.termZh}`);
  }
  return lines.join("\n");
}

/** 解析模型输出：兼容裸 JSON 与 ```json 围栏；要求 translations: string[]。 */
function parseTranslations(content: string): string[] | null {
  let raw = content.trim();
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (fence) raw = fence[1]!.trim();
  const candidates = [raw, /\{[\s\S]*\}/.exec(raw)?.[0] ?? ""];
  for (const c of candidates) {
    if (!c) continue;
    try {
      const obj = JSON.parse(c) as { translations?: unknown };
      if (Array.isArray(obj.translations) && obj.translations.every((t) => typeof t === "string")) {
        return obj.translations as string[];
      }
    } catch {
      /* 尝试下一候选 */
    }
  }
  return null;
}

/** 占位回填：«Tn» → 原文字节；出现未知编号判失败。 */
function backfill(text: string, tokens: TokenRef[]): { text: string; ok: boolean } {
  const byIndex = new Map(tokens.map((t, i) => [i, t] as const));
  let ok = true;
  const out = text.replace(TOKEN_RE, (m, n) => {
    const ref = byIndex.get(Number(n));
    if (!ref) {
      ok = false;
      return m;
    }
    return ref.value;
  });
  return { text: out, ok };
}

/**
 * 块级校验（docs/I18N.md §5）：
 * - 代码完整性 100% 红线：verifyCodeBlocksIntact 整块 code 数组比对 + 行内 code 占位回填逐字节还原；
 * - 结构完整性：`](…)` 锚点计数、标题层级数一致；
 * - 术语一致性：lintLockedTerms。
 */
function evaluateBlock(
  meta: BlockAstMeta,
  segTranslations: string[],
  locked: Term[],
): { ok: boolean; reasons: string[]; text: string; quality: Quality } {
  const reasons = new Set<string>();

  // 占位保护回填 + 按块内相对偏移 splice 重建块译文
  let text = meta.source;
  let inlineCodeIntact = true;
  const pieces = meta.segments.map((seg, i) => {
    const tr = segTranslations[i] ?? "";
    for (const ref of seg.text.match(TOKEN_RE) ?? []) {
      if (!tr.includes(ref)) {
        inlineCodeIntact = false;
        reasons.add(`占位符 ${ref} 在译文中丢失`);
      }
    }
    const bf = backfill(tr, meta.tokens);
    if (!bf.ok) {
      inlineCodeIntact = false;
      reasons.add("译文含未知占位符");
    }
    return { seg, text: bf.text };
  });
  for (const p of [...pieces].reverse()) {
    text = text.slice(0, p.seg.start) + p.text + text.slice(p.seg.end);
  }

  // 红线：整块代码数组逐字节比对（I18N §5：失败整块重译，不可放行）
  const codeIntact = verifyCodeBlocksIntact(meta.codeBlocks, extractCodeBlocks(text)) && inlineCodeIntact;
  if (!verifyCodeBlocksIntact(meta.codeBlocks, extractCodeBlocks(text))) {
    reasons.add("代码块完整性校验失败");
  }

  const anchorPreserved = countAnchors(text) === meta.anchors;
  if (!anchorPreserved) {
    reasons.add(`链接/锚点数量不一致：期望 ${meta.anchors}，得到 ${countAnchors(text)}`);
  }

  const headingOk = countHeadings(text) === countHeadings(meta.source);
  if (!headingOk) {
    reasons.add("标题结构不一致");
  }

  const lint = lintLockedTerms(meta.source, text, locked);
  for (const d of lint.details) reasons.add(d);

  const quality: Quality = {
    codeIntact,
    anchorPreserved,
    termViolations: lint.violations,
  };
  return { ok: codeIntact && anchorPreserved && headingOk && lint.violations === 0, reasons: [...reasons], text, quality };
}

/** 默认通道：POST {GATEWAY_URL}/v1/complete，task="translate"，jsonMode=true。 */
function defaultGatewayFn(baseUrl: string): TranslateFn {
  const url = `${baseUrl.replace(/\/+$/, "")}/v1/complete`;
  return async (req) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        task: TASKS.translate,
        system: req.system,
        messages: req.messages,
        jsonMode: req.jsonMode,
        ...(req.maxTokens !== undefined ? { maxTokens: req.maxTokens } : {}),
        ...(req.mockResponse !== undefined ? { mockResponse: req.mockResponse } : {}),
      }),
    });
    if (!res.ok) throw new Error(`ai-gateway ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { content: string; model?: string };
    return { content: data.content, model: data.model ?? "unknown" };
  };
}

/**
 * 逐块翻译：模型只见到可译段（代码/URL 已占位），回填后重建块译文并跑红线校验；
 * 失败重试 1 次，仍失败标 partial（I18N §2：该段显原文）。
 */
export async function translateBlocks(
  blocks: DocBlock[],
  opts: TranslateOptions = {},
): Promise<TranslateRunResult> {
  const locked = opts.lockedTerms ?? [];
  const system = buildSystemPrompt(locked);
  const call =
    opts.translateFn ??
    defaultGatewayFn(opts.gatewayUrl ?? process.env.GATEWAY_URL ?? "http://localhost:4100");
  const retries = opts.retries ?? 1;
  const prevByHash = new Map((opts.previous ?? []).map((t) => [t.blockHash, t] as const));

  const translations: Translation[] = [];
  let calls = 0;

  for (const block of blocks) {
    const meta = metaOf(block);

    // 增量：hash 命中且之前 ok → 直接复用（docs/I18N.md §4 只重译变更块）
    const prev = prevByHash.get(block.blockHash);
    if (prev && prev.status === "ok") {
      translations.push(prev);
      continue;
    }

    // 无可译段（纯代码/透传块）：不调模型，原样通过
    if (meta.segments.length === 0) {
      translations.push({
        blockHash: block.blockHash,
        lang: "zh",
        text: meta.source,
        model: "identity",
        pipelineVersion: PIPELINE_VERSION,
        status: "ok",
        quality: { codeIntact: true, anchorPreserved: true, termViolations: 0 },
      });
      continue;
    }

    const segments = meta.segments.map((s) => s.text);
    const baseMessages = [{ role: "user" as const, content: JSON.stringify({ segments }) }];
    let reasons: string[] = [];
    let lastContent = "";
    let lastModel = "unknown";
    let outcome: ReturnType<typeof evaluateBlock> | null = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      const messages =
        attempt === 0
          ? baseMessages
          : [
              ...baseMessages,
              { role: "assistant" as const, content: lastContent },
              {
                role: "user" as const,
                content: `上一次输出未通过校验（${reasons.join("；")}）。请严格遵循系统规则重新输出。待翻译段落：${baseMessages[0]!.content}`,
              },
            ];
      calls += 1;
      const res = await call({
        system,
        messages,
        jsonMode: true,
        ...(opts.maxTokens !== undefined ? { maxTokens: opts.maxTokens } : {}),
        ...(opts.mockResponse !== undefined ? { mockResponse: opts.mockResponse } : {}),
      });
      lastContent = res.content;
      lastModel = res.model;

      const parsed = parseTranslations(res.content);
      if (!parsed) {
        reasons = ["输出不是合法的 JSON 或缺少 translations 数组"];
        continue;
      }
      if (parsed.length !== segments.length) {
        reasons = [`translations 数量不匹配：期望 ${segments.length}，得到 ${parsed.length}`];
        continue;
      }
      const evaluation = evaluateBlock(meta, parsed, locked);
      outcome = evaluation;
      if (evaluation.ok) break;
      reasons = evaluation.reasons;
    }

    if (outcome?.ok) {
      translations.push({
        blockHash: block.blockHash,
        lang: "zh",
        text: outcome.text,
        model: lastModel,
        pipelineVersion: PIPELINE_VERSION,
        status: "ok",
        quality: outcome.quality,
      });
    } else {
      // partial：quality 标注失败点；mergeTranslation 对 partial 显原文
      translations.push({
        blockHash: block.blockHash,
        lang: "zh",
        text: outcome?.text ?? meta.source,
        model: lastModel,
        pipelineVersion: PIPELINE_VERSION,
        status: "partial",
        quality: outcome?.quality ?? { codeIntact: false, anchorPreserved: false, termViolations: 0 },
      });
    }
  }

  return { translations, calls };
}

/** 合并输出：ok 块按绝对偏移写回，partial/缺失块显原文；块间空白与透传节点天然保真。 */
export function mergeTranslation(
  originalMarkdown: string,
  blocks: DocBlock[],
  translations: Translation[],
): string {
  const byHash = new Map(translations.map((t) => [t.blockHash, t] as const));
  const items = blocks
    .map((b) => ({ hash: b.blockHash, meta: metaOf(b) }))
    .sort((a, b) => a.meta.range.start - b.meta.range.start);
  let out = "";
  let cursor = 0;
  for (const { hash, meta } of items) {
    out += originalMarkdown.slice(cursor, meta.range.start);
    const t = byHash.get(hash);
    out += t && t.status === "ok" ? t.text : originalMarkdown.slice(meta.range.start, meta.range.end);
    cursor = meta.range.end;
  }
  out += originalMarkdown.slice(cursor);
  return out;
}
