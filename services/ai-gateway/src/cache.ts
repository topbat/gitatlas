import { createHash } from "node:crypto";
import type { CompletionResult, CompleteRequest } from "./types.js";

/**
 * 语义缓存（V1 W16）：相同 (model, system, messages, jsonMode) 直接命中缓存。
 * 成本计 0，但调用次数照记（usage snapshot 里可见 cacheHits）。
 * LRU 容量默认 512；`cache: "no"` 请求级跳过（预留）。
 */
export class SemanticCache {
  private map = new Map<string, CompletionResult>();

  constructor(private capacity = 512) {}

  static key(req: CompleteRequest, model: string): string {
    const payload = JSON.stringify({
      model,
      system: req.system,
      messages: req.messages,
      jsonMode: req.jsonMode,
    });
    return createHash("sha256").update(payload).digest("hex");
  }

  get(key: string): CompletionResult | null {
    const hit = this.map.get(key);
    if (!hit) return null;
    // LRU：重新插入移到最新
    this.map.delete(key);
    this.map.set(key, hit);
    return { ...hit, cached: true } as CompletionResult & { cached: boolean };
  }

  set(key: string, value: CompletionResult): void {
    if (this.map.size >= this.capacity) {
      const oldest = this.map.keys().next().value;
      if (oldest) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }

  get size(): number {
    return this.map.size;
  }
}
