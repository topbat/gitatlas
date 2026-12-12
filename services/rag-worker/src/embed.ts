import { createHash } from "node:crypto";

/** Embedding 接口：Mock（确定性哈希 BoW）用于离线；真实端点经 env 切换 */
export interface Embedder {
  readonly name: string;
  embed(texts: string[]): Promise<number[][]>;
}

const DIM = 256;

/** 确定性哈希词袋：无外部依赖，测试/演示稳定可复现 */
export class MockEmbedder implements Embedder {
  readonly name = "mock";

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.one(t));
  }

  private one(text: string): number[] {
    const vec = new Array<number>(DIM).fill(0);
    const tokens = text
      .toLowerCase()
      .split(/[^a-z0-9_\u4e00-\u9fff]+/)
      .filter((t) => t.length > 1);
    for (const tok of tokens) {
      const h = createHash("md5").update(tok).digest();
      const dim = ((h[0]! << 8) | h[1]!) % DIM;
      const sign = h[2]! & 1 ? 1 : -1;
      vec[dim]! += sign;
    }
    const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
    return vec.map((v) => v / norm);
  }
}

/** OpenAI 兼容 /embeddings（EMBEDDING_URL + EMBEDDING_API_KEY + EMBEDDING_MODEL） */
export class RemoteEmbedder implements Embedder {
  readonly name = "remote";

  constructor(
    private url = process.env.EMBEDDING_URL,
    private apiKey = process.env.EMBEDDING_API_KEY,
    private model = process.env.EMBEDDING_MODEL ?? "voyage-code-3",
  ) {}

  get available(): boolean {
    return Boolean(this.url && this.apiKey);
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (!this.available) throw new Error("remote embedder not configured");
    const res = await fetch(`${this.url}/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ model: this.model, input: texts }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`embedding ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { data: Array<{ embedding: number[] }> };
    return data.data.map((d) => d.embedding);
  }
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! ** 2;
    nb += b[i]! ** 2;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

export function getEmbedder(): Embedder {
  const remote = new RemoteEmbedder();
  return remote.available ? remote : new MockEmbedder();
}
