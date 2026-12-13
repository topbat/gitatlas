/** 解析与分块（docs/I18N.md §2）：remark mdast → DocBlock[]；代码块/行内 code/URL 以 «Tn» 占位保护。 */
import { createHash } from "node:crypto";
import { unified } from "unified";
import remarkParse from "remark-parse";
import { DocBlockSchema, type DocBlock } from "@gitatlas/shared";

export const PIPELINE_VERSION = "translator-v0.2.0";

/** 块 hash（增量重译判定键，docs/I18N.md §4）。blake3 为生产目标；
 *  当前以 node:crypto sha256 前 16 hex 作为确定性等价实现。 */
export function blockHash(source: string): string {
  return createHash("sha256").update(source, "utf8").digest("hex").slice(0, 16);
}

/** 最小 mdast 结构类型：pnpm 严格布局下避免未声明的 @types/mdast 直接依赖。 */
export type MdPos = { line: number; column: number; offset?: number };
export type MdPosition = { start: MdPos; end: MdPos };
export type MdNode = {
  type: string;
  value?: string;
  url?: string;
  lang?: string | null;
  depth?: number;
  children?: MdNode[];
  position?: MdPosition;
};

const parser = unified().use(remarkParse);

export function parseMarkdown(md: string): MdNode {
  return parser.parse(md) as unknown as MdNode;
}

/** frontmatter 整体透传（I18N §8：frontmatter 键名不译），不进入任何块。 */
const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
export function stripFrontmatter(md: string): { body: string; prefixLen: number } {
  const m = md.match(FRONTMATTER_RE);
  if (!m) return { body: md, prefixLen: 0 };
  return { body: md.slice(m[0].length), prefixLen: m[0].length };
}

export type SegmentMeta = {
  /** 送模型的文本（受保护子串已替换为 «Tn»） */
  text: string;
  /** 块内相对偏移（merge 时按此 splice 回写） */
  start: number;
  end: number;
};
export type TokenRef = { token: string; value: string };

/** DocBlock.astMeta 的内部结构：块级合并与校验元数据。 */
export type BlockAstMeta = {
  /** 块原始 markdown 字节（透传部分的保真来源） */
  source: string;
  /** 块在全文中的绝对偏移（mergeTranslation 用） */
  range: { start: number; end: number };
  /** 可译段：文本 + 块内相对偏移 */
  segments: SegmentMeta[];
  /** «Tn» → 原文字节（行内 code / 行内 html / autolink / link·image URL） */
  tokens: TokenRef[];
  /** 块内代码块原始字节（红线比对基线） */
  codeBlocks: string[];
  /** 块内链接/图片 ]( 数量（锚点校验基线） */
  anchors: number;
};

export function metaOf(block: DocBlock): BlockAstMeta {
  return block.astMeta as unknown as BlockAstMeta;
}

function walk(node: MdNode, fn: (n: MdNode) => void): void {
  fn(node);
  for (const c of node.children ?? []) walk(c, fn);
}

function sliceOf(node: MdNode, body: string): string {
  const s = node.position?.start.offset;
  const e = node.position?.end.offset;
  return s === undefined || e === undefined ? "" : body.slice(s, e);
}

export function plainText(node: MdNode): string {
  if (!node.children) return node.value ?? "";
  return node.children.map(plainText).join("");
}

/** 从任意 markdown 文本提取代码块原始字节（红线校验两侧统一走这条路径） */
export function extractCodeBlocks(md: string): string[] {
  const out: string[] = [];
  walk(parseMarkdown(md), (n) => {
    if (n.type === "code") out.push(sliceOf(n, md));
  });
  return out;
}

/** 链接/图片锚点计数：`](…)` 出现次数（docs/I18N.md §5 结构完整性） */
export function countAnchors(md: string): number {
  return (md.match(/\]\(/g) ?? []).length;
}

/** 标题结构计数（docs/I18N.md §5：标题层级数比对） */
export function countHeadings(md: string): number {
  return (md.match(/^#{1,6}\s/gm) ?? []).length;
}

type TokenCtx = { counter: number; tokens: TokenRef[] };

function newToken(ctx: TokenCtx, value: string): string {
  const token = `«T${ctx.counter++}»`;
  ctx.tokens.push({ token, value });
  return token;
}

/** 行内保护：该节点的原始字节绝不送模型，仅以 «Tn» 占位（I18N §8 绝不译清单）。 */
function protect(node: MdNode, ctx: TokenCtx, body: string): string {
  return newToken(ctx, sliceOf(node, body));
}

/** 行内渲染：可译文本 + 占位符；markdown 标记按原样重建。 */
function renderInline(node: MdNode, ctx: TokenCtx, body: string): string {
  switch (node.type) {
    case "text":
      return node.value ?? "";
    case "inlineCode":
    case "html":
      return protect(node, ctx, body);
    case "link": {
      const raw = sliceOf(node, body);
      // CommonMark autolink <https://…>：整体保护，不改写形态
      if (raw.startsWith("<") && plainText(node) === node.url) return protect(node, ctx, body);
      return `[${renderChildren(node, ctx, body)}](${newToken(ctx, node.url ?? "")})`;
    }
    case "image":
      // I18N §8：译 alt，URL 不动
      return `![${renderChildren(node, ctx, body)}](${newToken(ctx, node.url ?? "")})`;
    case "strong":
      return `**${renderChildren(node, ctx, body)}**`;
    case "emphasis":
      return `*${renderChildren(node, ctx, body)}*`;
    case "delete":
      return `~~${renderChildren(node, ctx, body)}~~`;
    case "break":
      return "\n";
    default:
      return renderChildren(node, ctx, body);
  }
}

function renderChildren(node: MdNode, ctx: TokenCtx, body: string): string {
  return (node.children ?? []).map((c) => renderInline(c, ctx, body)).join("");
}

/** 可译容器（叶子）：段落/标题/表格单元格；list/blockquote/table 等容器只下钻。 */
const LEAF_CONTAINERS = new Set(["paragraph", "heading", "tableCell"]);

function collectSegments(node: MdNode, ctx: TokenCtx, body: string, out: SegmentMeta[]): void {
  if (LEAF_CONTAINERS.has(node.type)) {
    const s = node.position?.start.offset;
    const e = node.position?.end.offset;
    if (s === undefined || e === undefined) return;
    let text = renderChildren(node, ctx, body);
    if (node.type === "heading") text = `${"#".repeat(Math.min(node.depth ?? 1, 6))} ${text}`;
    if (text.trim()) out.push({ text, start: s, end: e });
    return; // 容器即叶子，不再下钻
  }
  for (const c of node.children ?? []) collectSegments(c, ctx, body, out);
}

function collectCode(node: MdNode, body: string, out: string[]): void {
  walk(node, (n) => {
    if (n.type === "code") out.push(sliceOf(n, body));
  });
}

/** 块类型（M3 持久化 astMeta.kind）：标题 / 段落 / 列表项 / 引用块。 */
export type BlockKind = "heading" | "paragraph" | "list-item" | "blockquote";

export type ExtractedBlock = {
  /** 块原始 markdown（代码块等透传部分保真） */
  source: string;
  /** 全文档绝对偏移 */
  range: { start: number; end: number };
  segments: SegmentMeta[];
  tokens: TokenRef[];
  codeBlocks: string[];
  anchors: number;
  kind: BlockKind;
  headingLevel: number | null;
  heading?: string;
};

/**
 * 从单个 mdast 顶层节点提取可译块。
 *
 * 与 `splitBlocks` 共用同一套占位/偏移语义（segments 的 start/end 为块内相对
 * 偏移，tokens 为 «Tn» → 原文字节），因此 extractBlocks 产出的 DocBlock 可以
 * 直接交给 `translateBlocks` / `mergeTranslation`。
 *
 * 调用方负责过滤：代码块、HTML、表格、链接定义等节点不应传入这里；即使传入，
 * 若没有任何可译段（segments 为空）也会被判定为不可译块。
 */
export function extractBlock(
  node: MdNode,
  body: string,
  prefixLen: number,
  tokenStart: number,
  kind: BlockKind,
): ExtractedBlock | null {
  const s = node.position?.start.offset;
  const e = node.position?.end.offset;
  if (s === undefined || e === undefined) return null;

  const start = s + prefixLen;
  const end = e + prefixLen;
  const tokCtx: TokenCtx = { counter: tokenStart, tokens: [] };
  const segments: SegmentMeta[] = [];
  collectSegments(node, tokCtx, body, segments);
  const relSegments = segments.map((seg) => ({
    ...seg,
    start: seg.start + prefixLen - start,
    end: seg.end + prefixLen - start,
  }));

  const codeBlocks: string[] = [];
  collectCode(node, body, codeBlocks);
  const source = body.slice(s, e);
  const headingNode = kind === "heading" ? node : undefined;
  const heading = headingNode ? plainText(headingNode) : undefined;

  return {
    source,
    range: { start, end },
    segments: relSegments,
    tokens: tokCtx.tokens,
    codeBlocks,
    anchors: countAnchors(source),
    kind,
    headingLevel: headingNode ? headingNode.depth ?? 1 : null,
    ...(heading ? { heading } : {}),
  };
}

export type SplitContext = { repoId: number; path: string; commitSha: string };
export type SplitResult = {
  blocks: DocBlock[];
  /** 全文档代码块原始字节（附属物） */
  codeBlocks: string[];
  /** 全文档锚点数（附属物） */
  anchors: number;
};

/** 单块 token 上限（docs/I18N.md §2：400–2000 tok/块；粗估 4 字符 ≈ 1 tok） */
export const MAX_BLOCK_TOKENS = 2000;
const estTokens = (s: string): number => Math.ceil(s.length / 4);

/** 解析与分块：mdast → 按 H2/H3 切块（无 H2/H3 则整文档一块；>2000 tok 再按顶层节点切）。 */
export function splitBlocks(
  markdown: string,
  ctx: SplitContext = { repoId: 0, path: "doc.md", commitSha: "0000000" },
): SplitResult {
  const { body, prefixLen } = stripFrontmatter(markdown);
  const tree = parseMarkdown(body);
  const top = tree.children ?? [];

  // 防碰撞：若原文已含 «Tn»，计数器从最大编号之后起步
  const maxExisting = [...markdown.matchAll(/«T(\d+)»/g)].reduce(
    (m, x) => Math.max(m, Number(x[1])),
    -1,
  );

  // 顶层按 H2/H3 分节：H1 与前言文本并入当前节，不切（docs/I18N.md §2）
  const sections: MdNode[][] = [];
  for (const child of top) {
    if ((child.type === "heading" && (child.depth ?? 1) >= 2) || sections.length === 0) {
      sections.push([child]);
    } else {
      sections[sections.length - 1]!.push(child);
    }
  }

  // 超 2000 tok 的节再按顶层子节点累积切分（无标题文档 = 整文档一块 → 同规则生效）
  const groups: MdNode[][] = [];
  for (const section of sections) {
    const sectionSource = section.map((n) => sliceOf(n, body)).join("");
    if (estTokens(sectionSource) <= MAX_BLOCK_TOKENS) {
      groups.push(section);
      continue;
    }
    let cur: MdNode[] = [];
    let curTok = 0;
    for (const child of section) {
      const t = estTokens(sliceOf(child, body));
      if (cur.length > 0 && curTok + t > MAX_BLOCK_TOKENS) {
        groups.push(cur);
        cur = [];
        curTok = 0;
      }
      cur.push(child);
      curTok += t;
    }
    if (cur.length > 0) groups.push(cur);
  }

  const blocks: DocBlock[] = [];
  const docCode: string[] = [];
  let docAnchors = 0;
  let blockIndex = 0;

  for (const group of groups) {
    const startBody = group[0]!.position?.start.offset;
    const endBody = group[group.length - 1]!.position?.end.offset;
    if (startBody === undefined || endBody === undefined) continue;
    const start = startBody + prefixLen;
    const end = endBody + prefixLen;
    const source = markdown.slice(start, end);

    const tokCtx: TokenCtx = { counter: maxExisting + 1, tokens: [] };
    const segments: SegmentMeta[] = [];
    for (const node of group) collectSegments(node, tokCtx, body, segments);
    // 全文绝对偏移 → 块内相对偏移
    const relSegments = segments.map((s) => ({
      ...s,
      start: s.start + prefixLen - start,
      end: s.end + prefixLen - start,
    }));

    const codeBlocks: string[] = [];
    for (const node of group) collectCode(node, body, codeBlocks);
    const anchors = countAnchors(source);
    const headingNode = group.find((n) => n.type === "heading");
    const heading = headingNode ? plainText(headingNode) : undefined;

    blocks.push(
      DocBlockSchema.parse({
        repoId: ctx.repoId,
        path: ctx.path,
        commitSha: ctx.commitSha,
        blockIndex: blockIndex++,
        ...(heading ? { heading } : {}),
        sourceText: relSegments.map((s) => s.text).join("\n\n"),
        blockHash: blockHash(source),
        astMeta: {
          source,
          range: { start, end },
          segments: relSegments,
          tokens: tokCtx.tokens,
          codeBlocks,
          anchors,
        },
      }),
    );
    docCode.push(...codeBlocks);
    docAnchors += anchors;
  }

  return { blocks, codeBlocks: docCode, anchors: docAnchors };
}
