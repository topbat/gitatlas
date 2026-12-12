import type { CompletionResult, CompleteRequest, Provider } from "../types.js";

/** 确定性 Mock：测试与离线开发用。只在 provider=mock 时接受 mockResponse。 */
export class MockProvider implements Provider {
  name = "mock";

  async complete(req: CompleteRequest, model: string): Promise<CompletionResult> {
    const inputTokens = Math.ceil(
      (req.system.length + req.messages.reduce((n, m) => n + m.content.length, 0)) / 4,
    );
    const content = req.mockResponse ?? this.deterministic(req);
    const outputTokens = Math.ceil(content.length / 4);
    const cachedTokens = Math.floor(inputTokens * 0.7); // 模拟前缀缓存命中
    return {
      content,
      model,
      provider: this.name,
      usage: { inputTokens, cachedTokens, outputTokens, costUsd: 0.000001 },
    };
  }

  /** 离线开发：deepdive.chapter 产出可通过引用校验与 A5 红线的章节 JSON */
  private deterministic(req: CompleteRequest): string {
    if (req.jsonMode && req.task === "deepdive.chapter") {
      const prompt = req.messages[0]?.content ?? "";
      const chapterId = /章节：(\w+)/.exec(prompt)?.[1] ?? "A1_architecture";
      const pathList = /允许引用的文件路径[^\n]*\n([\s\S]+)/.exec(prompt)?.[1] ?? "";
      const firstPath = pathList.split("\n").find((l) => l.trim().length > 0)?.trim() ?? "README.md";
      const claims = Array.from({ length: chapterId === "A5_principles" ? 3 : 1 }, (_, i) => ({
        kind: chapterId === "A5_principles" ? "violation" : "pattern",
        statement: `mock claim #${i}`,
        evidence: [{ path: firstPath, lines: [1, 20], commitSha: "mock00000000000" }],
        factOrInference: "fact",
        confidence: 0.8,
      }));
      return JSON.stringify({
        id: chapterId,
        title: chapterId,
        status: "final",
        confidence: 0.8,
        claims,
        figures: [],
        quiz: [],
      });
    }
    if (req.jsonMode) return JSON.stringify({ summary: "mock", confidence: 0.5 });
    return `mock response for task=${req.task}`;
  }
}
