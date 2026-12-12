import { z } from "zod";
import fastify, { type FastifyInstance } from "fastify";
import { TASKS, type TaskName } from "@gitatlas/shared";
import { MockProvider } from "./providers/mock.js";
import { DeepSeekProvider } from "./providers/deepseek.js";
import { PRICING, estimateCost } from "./pricing.js";
import { UsageLedger } from "./usage.js";
import { SemanticCache } from "./cache.js";
import { CompleteRequestSchema, type Provider, type CompleteRequest, type CompletionResult } from "./types.js";

export { CompleteRequestSchema } from "./types.js";
export type { CompleteRequest, CompletionResult, Provider } from "./types.js";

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
  const cache = new SemanticCache();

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

    const key = SemanticCache.key(body, model);
    const cached = cache.get(key);
    if (cached) {
      const result = { ...cached, usage: { ...cached.usage, costUsd: 0 } };
      ledger.record(body.task, model, result.usage, true);
      return { ...result, cached: true };
    }

    const result = await provider.complete(body, model);

    if (result.usage.costUsd > capUsd) {
      return reply.code(402).send({
        error: "budget cap exceeded",
        costUsd: result.usage.costUsd,
        capUsd,
      });
    }
    cache.set(key, result);
    ledger.record(body.task, model, result.usage);
    return result;
  });

  app.get("/usage", async () => ({
    byTask: ledger.snapshot(),
    cacheSize: cache.size,
  }));

  return app;
}

export { PRICING, estimateCost, UsageLedger, MockProvider, DeepSeekProvider };
export type { TaskName };
