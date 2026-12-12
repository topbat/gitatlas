import type { CompletionResult, CompleteRequest, Provider } from "../types.js";
import { estimateCost, type ModelName } from "../pricing.js";

const API_BASE = "https://api.deepseek.com";

/** DeepSeek Chat Completions（docs/AI.md §2.1）。退役模型名禁用（deepseek-chat/deepseek-reasoner）。 */
export class DeepSeekProvider implements Provider {
  name = "deepseek";

  constructor(private apiKey: string | undefined) {}

  get available(): boolean {
    return Boolean(this.apiKey);
  }

  async complete(req: CompleteRequest, model: string): Promise<CompletionResult> {
    if (!this.apiKey) throw new Error("DEEPSEEK_API_KEY is not set");

    const messages = [{ role: "system" as const, content: req.system }, ...req.messages];
    const res = await fetch(`${API_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: req.maxTokens,
        ...(req.jsonMode ? { response_format: { type: "json_object" } } : {}),
      }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`deepseek ${res.status}: ${detail.slice(0, 300)}`);
    }
    const data = (await res.json()) as {
      choices: Array<{ message: { content: string } }>;
      usage: {
        prompt_tokens: number;
        prompt_cache_hit_tokens?: number;
        completion_tokens: number;
      };
    };
    const inputTokens = data.usage.prompt_tokens;
    const cachedTokens = data.usage.prompt_cache_hit_tokens ?? 0;
    const outputTokens = data.usage.completion_tokens;
    return {
      content: data.choices[0]?.message?.content ?? "",
      model,
      provider: this.name,
      usage: {
        inputTokens,
        cachedTokens,
        outputTokens,
        costUsd: estimateCost(model as ModelName, inputTokens, cachedTokens, outputTokens),
      },
    };
  }
}
