import type { CompletionResult, CompleteRequest, Provider } from "../index.js";

/** 确定性 Mock：测试与离线开发用。只在 provider=mock 时接受 mockResponse。 */
export class MockProvider implements Provider {
  name = "mock";

  async complete(req: CompleteRequest, model: string): Promise<CompletionResult> {
    const inputTokens = Math.ceil(
      (req.system.length + req.messages.reduce((n, m) => n + m.content.length, 0)) / 4,
    );
    const content =
      req.mockResponse ??
      (req.jsonMode
        ? JSON.stringify({ summary: "mock", confidence: 0.5 })
        : `mock response for task=${req.task}`);
    const outputTokens = Math.ceil(content.length / 4);
    const cachedTokens = Math.floor(inputTokens * 0.7); // 模拟前缀缓存命中
    return {
      content,
      model,
      provider: this.name,
      usage: { inputTokens, cachedTokens, outputTokens, costUsd: 0.000001 },
    };
  }
}
