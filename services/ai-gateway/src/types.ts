import { z } from "zod";

/** 网关公共类型（独立模块，避免 index ↔ provider 循环引用 —— analyzer 压测发现的真实代码环） */

export const CompleteRequestSchema = z.object({
  task: z.string(),
  /** 深读 A2/A5/A7 等必须 pro 的任务由调用方显式声明 */
  requirePro: z.boolean().default(false),
  system: z.string().default("You are a precise assistant."),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() })),
  /** JSON mode：传入 zod-like 描述由 provider 落地为各自格式 */
  jsonMode: z.boolean().default(false),
  maxTokens: z.number().int().positive().default(2048),
  /** 仅 provider=mock 时允许，测试用 */
  mockResponse: z.string().optional(),
});
export type CompleteRequest = z.infer<typeof CompleteRequestSchema>;

export type CompletionResult = {
  content: string;
  model: string;
  provider: string;
  usage: {
    inputTokens: number;
    cachedTokens: number;
    outputTokens: number;
    costUsd: number;
  };
};

export type Provider = {
  name: string;
  complete(req: CompleteRequest, model: string): Promise<CompletionResult>;
};
