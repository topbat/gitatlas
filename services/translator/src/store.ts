/**
 * 翻译持久化（M3，docs/I18N.md §4 / docs/M3-WORKERS.md）。
 *
 * 职责：
 * - `collectDocBlocks`：Markdown → 可译块（标题、段落、列表项、引用块）；
 *   代码块 / HTML / 表格 / 链接定义一律跳过，不制造「假可译段」。
 * - `translateRepo`：按 `blockHash` 复用既有译文，只译缺失块；把 `doc_blocks`
 *   与 `translations` 落库。重复执行幂等（唯一索引 + upsert）。
 * - `loadTerms` / `upsertTerms`：术语库读写（machine / reviewed / locked）。
 *
 * 纪律：解析不出、校验不过的块不编造译文；`codeIntact=false` 的块标 `partial`，
 * 让读取层显示原文，而不是用「看起来像中文」的译文蒙混过关。
 */

import { createHash } from "node:crypto";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import {
  docBlocks as docBlocksTable,
  terms as termsTable,
  translations as translationsTable,
} from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import {
  DocBlockSchema,
  TermSchema,
  type DocBlock,
  type Term,
  type Translation,
} from "@gitatlas/shared";
import {
  PIPELINE_VERSION,
  extractBlock,
  parseMarkdown,
  stripFrontmatter,
  type BlockKind,
  type MdNode,
} from "./parse.js";
import { translateBlocks, type TranslateFn } from "./pipeline.js";

export type SourceFile = {
  path: string;
  content: string;
  commitSha: string;
};

/**
 * 规范化块文本后计算 sha256：CRLF → LF、去掉行尾空白、去掉首尾空行。
 * 只影响增量判定键，不改写原文；同一语义内容在不同换行风格下 hash 一致。
 */
export function normalizeBlockSource(source: string): string {
  return source
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/^\n+/g, "")
    .replace(/\n+$/g, "");
}

/** 块 hash：sha256 十六进制全量（与 parse.ts 的截断版区分，持久化用全量）。 */
export function blockHashOf(source: string): string {
  return createHash("sha256").update(normalizeBlockSource(source), "utf8").digest("hex");
}

/** 不可译节点：代码、HTML、表格、链接定义、分隔线、frontmatter 残留。 */
const SKIP_NODE_TYPES = new Set([
  "code",
  "html",
  "table",
  "definition",
  "thematicBreak",
  "yaml",
  "toml",
]);

type NodeBlock = { node: MdNode; kind: BlockKind };

/** CommonMark 核心解析器不识别表格；用分隔行特征把「伪段落表格」挡在块外。 */
function looksLikeTable(source: string): boolean {
  return source
    .split(/\r?\n/)
    .some((line) => /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line));
}

/** 把一个顶层节点展开为待提取的块（列表按 listItem 拆）。 */
function expandNode(node: MdNode, body: string): NodeBlock[] {
  if (SKIP_NODE_TYPES.has(node.type)) return [];
  switch (node.type) {
    case "heading":
      return [{ node, kind: "heading" }];
    case "paragraph": {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      const source = start !== undefined && end !== undefined ? body.slice(start, end) : "";
      // 表格未启用 GFM 时会被解析成 paragraph，这里按分隔行识别并跳过
      if (looksLikeTable(source)) return [];
      return [{ node, kind: "paragraph" }];
    }
    case "blockquote":
      return [{ node, kind: "blockquote" }];
    case "list":
      return (node.children ?? [])
        .filter((child) => child.type === "listItem")
        .map((child) => ({ node: child, kind: "list-item" as const }));
    default:
      // 未知容器（如 footnoteDefinition）只下钻一层，交给 extractBlock 判断是否有可译段
      return (node.children ?? [])
        .filter((child) => !SKIP_NODE_TYPES.has(child.type))
        .map((child) => ({ node: child, kind: "paragraph" as const }));
  }
}

/**
 * 把若干 Markdown 文件切成可译块。
 *
 * 确定性：同一输入两次调用得到完全相同的 blocks（顺序、hash、astMeta）。
 * `blockIndex` 在文件内从 0 递增；被跳过的代码/表格/HTML 不占编号。
 */
export function collectDocBlocks(files: readonly SourceFile[], repoId: number): DocBlock[] {
  const blocks: DocBlock[] = [];

  for (const file of files) {
    const { body, prefixLen } = stripFrontmatter(file.content);
    const tree = parseMarkdown(body);
    const maxExisting = [...file.content.matchAll(/«T(\d+)»/g)].reduce(
      (max, match) => Math.max(max, Number(match[1])),
      -1,
    );
    let blockIndex = 0;

    for (const top of tree.children ?? []) {
      for (const { node, kind } of expandNode(top, body)) {
        const extracted = extractBlock(node, body, prefixLen, maxExisting + 1, kind);
        if (!extracted || extracted.segments.length === 0) continue;
        blocks.push(
          DocBlockSchema.parse({
            repoId,
            path: file.path,
            commitSha: file.commitSha,
            blockIndex: blockIndex++,
            ...(extracted.heading ? { heading: extracted.heading } : {}),
            sourceText: extracted.segments.map((segment) => segment.text).join("\n\n"),
            blockHash: blockHashOf(extracted.source),
            astMeta: {
              source: extracted.source,
              range: extracted.range,
              segments: extracted.segments,
              tokens: extracted.tokens,
              codeBlocks: extracted.codeBlocks,
              anchors: extracted.anchors,
              kind: extracted.kind,
              headingLevel: extracted.headingLevel,
            },
          }),
        );
      }
    }
  }

  return blocks;
}

// ---------------------------------------------------------------------------
// 术语库
// ---------------------------------------------------------------------------

/** 读全量术语表；status/aliases 等字段按契约 schema 解析（缺省值在 schema 里）。 */
export async function loadTerms(db: Db): Promise<Term[]> {
  const rows = await db.select().from(termsTable);
  return rows.map((row) =>
    TermSchema.parse({
      termEn: row.termEn,
      termZh: row.termZh,
      domain: row.domain,
      status: row.status,
      aliases: row.aliases ?? [],
      doNotTranslate: row.doNotTranslate,
      ...(row.source ? { source: row.source as Record<string, unknown> } : {}),
    }),
  );
}

/** 术语 upsert（唯一键 term_en + domain）；返回写入/更新的条数。 */
export async function upsertTerms(db: Db, terms: readonly Term[]): Promise<number> {
  let written = 0;
  for (const raw of terms) {
    const term = TermSchema.parse(raw);
    await db
      .insert(termsTable)
      .values({
        termEn: term.termEn,
        termZh: term.termZh,
        domain: term.domain,
        status: term.status,
        aliases: term.aliases,
        doNotTranslate: term.doNotTranslate,
        source: term.source ?? null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [termsTable.termEn, termsTable.domain],
        set: {
          termZh: sql`excluded.term_zh`,
          status: sql`excluded.status`,
          aliases: sql`excluded.aliases`,
          doNotTranslate: sql`excluded.do_not_translate`,
          source: sql`excluded.source`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
    written += 1;
  }
  return written;
}

// ---------------------------------------------------------------------------
// 翻译落库
// ---------------------------------------------------------------------------

export type TranslateRepoInput = {
  db: Db;
  repoId: number;
  /** 本次翻译对应的 commit；写入 doc_blocks 时以此为准 */
  commitSha: string;
  files: readonly SourceFile[];
  translate: TranslateFn;
  /** 全量术语表；只有 locked 会注入 prompt 并参与 lint */
  terms?: readonly Term[];
  pipelineVersion?: string;
};

export type TranslateRepoSummary = {
  /** 可译块总数 */
  blocks: number;
  /** 本轮复用既有译文的块数 */
  reused: number;
  /** 本轮新产出的译文块数（含 identity 透传块） */
  translated: number;
  /** 实际模型调用次数（重试计入） */
  calls: number;
  /** 代码完整性通过率（0..1）；红线应为 1 */
  codeIntactRate: number;
  /** 术语违规块占比（0..1） */
  termViolationRate: number;
};

function rowToTranslation(row: typeof translationsTable.$inferSelect): Translation {
  return {
    blockHash: row.blockHash,
    lang: row.lang,
    text: row.text,
    model: row.model,
    pipelineVersion: row.pipelineVersion,
    status: row.status,
    ...(row.quality ? { quality: row.quality as Translation["quality"] } : {}),
  };
}

/**
 * 增量翻译一个仓库的文档文件集合并落库。
 *
 * 增量判定：`translations.blockHash` 命中且 `status=ok` → 复用，不调模型。
 * 幂等：`doc_blocks` 唯一键 `(repoId, path, commitSha, blockIndex)`；
 * `translations` 唯一键 `(blockHash, lang)`。
 *
 * 空文件（如空 README）不写库：没有块就没有行，避免用空记录假装「已翻译」。
 */
export async function translateRepo(input: TranslateRepoInput): Promise<TranslateRepoSummary> {
  const { db, repoId, commitSha, files, translate } = input;
  const pipelineVersion = input.pipelineVersion ?? PIPELINE_VERSION;

  const blocks = collectDocBlocks(
    files.map((file) => ({ ...file, commitSha })),
    repoId,
  ).map((block) => ({ ...block, commitSha }));

  if (blocks.length === 0) {
    return {
      blocks: 0,
      reused: 0,
      translated: 0,
      calls: 0,
      codeIntactRate: 1,
      termViolationRate: 0,
    };
  }

  const uniqueHashes = [...new Set(blocks.map((block) => block.blockHash))];
  const existingRows = await db
    .select()
    .from(translationsTable)
    .where(and(inArray(translationsTable.blockHash, uniqueHashes), eq(translationsTable.lang, "zh")));
  const existing = new Map(existingRows.map((row) => [row.blockHash, rowToTranslation(row)] as const));

  const missingHashes = uniqueHashes.filter((hash) => existing.get(hash)?.status !== "ok");
  const missingSet = new Set(missingHashes);
  const seenMissing = new Set<string>();
  const missingBlocks = blocks.filter((block) => {
    // 同一 hash 只译一次（跨文件/跨段落共享块缓存）
    if (!missingSet.has(block.blockHash) || seenMissing.has(block.blockHash)) return false;
    seenMissing.add(block.blockHash);
    return true;
  });

  const run = await translateBlocks(missingBlocks, {
    translateFn: translate,
    lockedTerms: (input.terms ?? []).filter((term) => term.status === "locked"),
  });

  const fresh = new Map(run.translations.map((translation) => [translation.blockHash, translation] as const));

  // 新译文的 pipelineVersion 以调用方为准（便于口径升级后回填/重算）
  for (const translation of fresh.values()) {
    translation.pipelineVersion = pipelineVersion;
    // 代码完整性红线不过 → 该块必须标 partial，读取层显原文
    if (translation.quality?.codeIntact === false) translation.status = "partial";
  }

  const byPath = new Map<string, number[]>();
  for (const block of blocks) {
    const indices = byPath.get(block.path) ?? [];
    indices.push(block.blockIndex);
    byPath.set(block.path, indices);

    await db
      .insert(docBlocksTable)
      .values({
        repoId: block.repoId,
        path: block.path,
        commitSha: block.commitSha,
        blockIndex: block.blockIndex,
        heading: block.heading ?? null,
        blockHash: block.blockHash,
        sourceText: block.sourceText,
        astMeta: block.astMeta,
      })
      .onConflictDoUpdate({
        target: [
          docBlocksTable.repoId,
          docBlocksTable.path,
          docBlocksTable.commitSha,
          docBlocksTable.blockIndex,
        ],
        set: {
          heading: sql`excluded.heading`,
          blockHash: sql`excluded.block_hash`,
          sourceText: sql`excluded.source_text`,
          astMeta: sql`excluded.ast_meta`,
        },
      });
  }

  for (const translation of fresh.values()) {
    await db
      .insert(translationsTable)
      .values({
        blockHash: translation.blockHash,
        lang: translation.lang,
        text: translation.text,
        model: translation.model,
        pipelineVersion: translation.pipelineVersion,
        status: translation.status,
        quality: translation.quality ?? null,
      })
      .onConflictDoUpdate({
        target: [translationsTable.blockHash, translationsTable.lang],
        set: {
          text: sql`excluded.text`,
          model: sql`excluded.model`,
          pipelineVersion: sql`excluded.pipeline_version`,
          status: sql`excluded.status`,
          quality: sql`excluded.quality`,
        },
      });
  }

  // 同一 path + commit 内块数变少时清理旧编号（空文件不删：没有块 ≠ 删文档）
  for (const [path, indices] of byPath) {
    await db
      .delete(docBlocksTable)
      .where(
        and(
          eq(docBlocksTable.repoId, repoId),
          eq(docBlocksTable.path, path),
          eq(docBlocksTable.commitSha, commitSha),
          notInArray(docBlocksTable.blockIndex, indices),
        ),
      );
  }

  const resolve = (block: DocBlock): Translation | undefined =>
    fresh.get(block.blockHash) ?? existing.get(block.blockHash);
  const codes = blocks.map((block) => resolve(block)?.quality?.codeIntact !== false);
  const violations = blocks.map((block) => (resolve(block)?.quality?.termViolations ?? 0) > 0);
  const reused = blocks.filter((block) => existing.get(block.blockHash)?.status === "ok").length;

  return {
    blocks: blocks.length,
    reused,
    translated: blocks.length - reused,
    calls: run.calls,
    codeIntactRate: codes.filter(Boolean).length / blocks.length,
    termViolationRate: violations.filter(Boolean).length / blocks.length,
  };
}
