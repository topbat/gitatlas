import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@gitatlas/db";
import { chunks, repos } from "@gitatlas/db";
import {
  buildIndex, chunkRepo, getEmbedder,
  type Embedder, type IndexedChunk,
} from "@gitatlas/rag-worker";
import { DEMO_FILES } from "./demo-files.js";

const contentHash = (s: string) => createHash("md5").update(s).digest("hex");

/** 内置演示文件集 → 带向量的索引（默认走 rag-worker buildIndex；测试可注入 Embedder） */
export async function indexedDemoChunks(embedder?: Embedder): Promise<IndexedChunk[]> {
  if (embedder) {
    const codeChunks = chunkRepo(DEMO_FILES);
    const vecs = await embedder.embed(codeChunks.map((c) => c.content));
    return codeChunks.map((c, i) => ({ ...c, vec: vecs[i]! }));
  }
  return buildIndex(DEMO_FILES);
}

/** 惰性建索引：该 repo 尚无 chunks 行时，写入内置演示文件集的向量索引 */
export async function ensureIndexed(db: Db, repoId: number, embedder?: Embedder): Promise<boolean> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(chunks)
    .where(eq(chunks.repoId, repoId));
  if ((row?.n ?? 0) > 0) return false;
  const [repo] = await db.select({ headSha: repos.headSha }).from(repos).where(eq(repos.id, repoId)).limit(1);
  const indexed = await indexedDemoChunks(embedder);
  await db
    .insert(chunks)
    .values(
      indexed.map((c) => ({
        repoId,
        commitSha: repo?.headSha ?? "demo000000000",
        path: c.path,
        lang: c.lang,
        symbolPath: null,
        startLine: c.startLine,
        endLine: c.endLine,
        content: c.content,
        vec: c.vec,
        contentHash: contentHash(c.content),
      })),
    )
    .onConflictDoNothing();
  return true;
}

/** 读回 repo 全部 chunks，转为 hybridSearch 需要的 IndexedChunk 形态 */
export async function loadRepoChunks(db: Db, repoId: number): Promise<IndexedChunk[]> {
  const rows = await db.select().from(chunks).where(eq(chunks.repoId, repoId));
  return rows.map((r) => ({
    path: r.path,
    lang: r.lang,
    startLine: r.startLine,
    endLine: r.endLine,
    content: r.content,
    vec: r.vec ?? [],
  }));
}
