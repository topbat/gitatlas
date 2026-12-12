export { getEmbedder, MockEmbedder, RemoteEmbedder, cosine, type Embedder } from "./embed.js";
export { chunkFile, chunkRepo, langOf, type CodeChunk } from "./chunk.js";
export { hybridSearch, Bm25, rrf, type IndexedChunk, type Retrieval } from "./search.js";
export { ask, AnswerSchema, type Answer, type AskResult } from "./answer.js";
export type { GatewayClient } from "./gateway.js";

import { chunkFile, type CodeChunk } from "./chunk.js";
import { getEmbedder, type Embedder } from "./embed.js";
import type { IndexedChunk } from "./search.js";

/** 构建/更新索引：chunks + 向量（内存形态；持久化由调用方写 PG chunks 表） */
export async function buildIndex(files: Record<string, string>): Promise<IndexedChunk[]> {
  const chunks: CodeChunk[] = [];
  for (const [path, content] of Object.entries(files)) {
    chunks.push(...chunkFile(path, content));
  }
  const embedder: Embedder = getEmbedder();
  const vecs = await embedder.embed(chunks.map((c) => c.content));
  return chunks.map((c, i) => ({ ...c, vec: vecs[i]! }));
}
