import { cosine } from "./embed.js";
import type { CodeChunk } from "./chunk.js";

export type IndexedChunk = CodeChunk & { vec: number[] };

/** BM25 (k1=1.5, b=0.75)，纯 TS 实现以满足「identifier 精确匹配是刚需」（AI.md §5.2） */
export class Bm25 {
  private docs: Array<Map<string, number>> = [];
  private df = new Map<string, number>();
  private avgLen = 0;

  constructor(private chunks: IndexedChunk[], private k1 = 1.5, private b = 0.75) {
    for (const c of chunks) {
      const tf = tokenize(c.content + " " + c.path);
      this.docs.push(tf);
      for (const term of tf.keys()) this.df.set(term, (this.df.get(term) ?? 0) + 1);
    }
    this.avgLen = this.docs.reduce((s, d) => s + [...d.values()].reduce((a, b) => a + b, 0), 0) / (this.docs.length || 1);
  }

  search(query: string, k: number): Array<{ index: number; score: number }> {
    const qTokens = tokenize(query);
    const n = this.chunks.length;
    const scored = this.docs.map((tf, index) => {
      const len = [...tf.values()].reduce((a, b) => a + b, 0);
      let score = 0;
      for (const t of qTokens.keys()) {
        const f = tf.get(t) ?? 0;
        if (!f) continue;
        const idf = Math.log(1 + (n - (this.df.get(t) ?? 0) + 0.5) / ((this.df.get(t) ?? 0) + 0.5));
        score += idf * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + this.b * (len / (this.avgLen || 1)))));
      }
      return { index, score };
    });
    return scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}

function tokenize(text: string): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of text.toLowerCase().split(/[^a-z0-9_\u4e00-\u9fff]+/)) {
    if (t.length > 1) tf.set(t, (tf.get(t) ?? 0) + 1);
  }
  return tf;
}

/** RRF 融合（k=60，AI.md §5.2） */
export function rrf(
  a: Array<{ index: number; score: number }>,
  b: Array<{ index: number; score: number }>,
  k = 60,
  take: number,
): Array<{ index: number; rrfScore: number }> {
  const scores = new Map<number, number>();
  for (const [rank, item] of a.entries()) scores.set(item.index, (scores.get(item.index) ?? 0) + 1 / (k + rank + 1));
  for (const [rank, item] of b.entries()) scores.set(item.index, (scores.get(item.index) ?? 0) + 1 / (k + rank + 1));
  return [...scores.entries()]
    .map(([index, rrfScore]) => ({ index, rrfScore }))
    .sort((x, y) => y.rrfScore - x.rrfScore)
    .slice(0, take);
}

export type Retrieval = {
  chunks: IndexedChunk[];
  bm25Top: Array<{ index: number; score: number }>;
  vectorTop: Array<{ index: number; score: number }>;
  merged: Array<{ index: number; rrfScore: number }>;
};

/** 混合检索：BM25 top-100 + 向量 top-100 → RRF → top-k */
export function hybridSearch(
  chunks: IndexedChunk[],
  query: string,
  queryVec: number[],
  k = 8,
): Retrieval {
  const bm25 = new Bm25(chunks).search(query, 100);
  const vectorTop = chunks
    .map((c, index) => ({ index, score: cosine(queryVec, c.vec) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, 100)
    .filter((s) => s.score > 0.01);
  const merged = rrf(bm25, vectorTop, 60, k);
  return {
    chunks,
    bm25Top: bm25.slice(0, k),
    vectorTop: vectorTop.slice(0, k),
    merged,
  };
}
