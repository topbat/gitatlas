import { z } from "zod";
import fastify, { type FastifyInstance } from "fastify";
import { TASKS, type TaskName } from "@gitatlas/shared";
import { MockProvider } from "./providers/mock.js";
import { DeepSeekProvider } from "./providers/deepseek.js";
import { PRICING, estimateCost } from "./pricing.js";
import { UsageLedger } from "./usage.js";

export type Provider = {
  name: string;
  complete(req: CompleteRequest, model: string): Promise<CompletionResult>;
};

const CompleteRequestSchema = z.object({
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

/** 任务 → 模型路由（docs/AI.md §2.2：默认 flash，判断类任务 pro） */
export function routeModel(task: string, requirePro: boolean): string {
  if (requirePro) return "deepseek-v4-pro";
  if (task === TASKS.diffSummary || task === TASKS.archReport) return "deepseek-v4-pro";
  return "deepseek-flash";
}

export function buildGatewayServer(options?: {
  providers?: Provider[];
  perRequestCapUsd?: number;
}): FastifyInstance {
  const providers: Provider[] = options?.providers ?? [
    new DeepSeekProvider(process.env.DEEPSEEK_API_KEY),
    new MockProvider(),
  ];
  const ledger = new UsageLedger();
  const capUsd = options?.perRequestCapUsd ?? 1.0;

  const app = fastify({ logger: false });

  app.post("/v1/complete", async (req, reply) => {
    const parsed = CompleteRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid request", detail: parsed.error.flatten() });
    }
    const body = parsed.data;
    const model = routeModel(body.task, body.requirePro);
    const providerName = process.env.DEEPSEEK_API_KEY ? "deepseek" : "mock";
    const provider = providers.find((p) => p.name === providerName) ?? providers[0]!;

    const result = await provider.complete(body, model);

    if (result.usage.costUsd > capUsd) {
      return reply.code(402).send({
        error: "budget cap exceeded",
        costUsd: result.usage.costUsd,
        capUsd,
      });
    }
    ledger.record(body.task, model, result.usage);
    return result;
  });

  app.get("/usage", async () => ledger.snapshot());

  return app;
}

export { PRICING, estimateCost, UsageLedger, MockProvider, DeepSeekProvider };
export type { TaskName };
