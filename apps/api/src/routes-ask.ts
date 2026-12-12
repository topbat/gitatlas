import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { repos } from "@gitatlas/db";
import { ask, getEmbedder, hybridSearch } from "@gitatlas/rag-worker";
import { ensureIndexed, loadRepoChunks } from "./rag.js";
import { httpGatewayClient } from "./gateway.js";
import { repoIdOf, type PluginOptions } from "./types.js";

const AskBodySchema = z.object({ question: z.string().min(1).max(2000) });

/** POST /v1/repos/:id/ask：惰性建索引 → hybridSearch → ask（引用校验，失败降级） */
export async function askRoute(app: FastifyInstance, opts: PluginOptions) {
  const { db, embedder, gatewayClient } = opts;
  const callGateway = gatewayClient ?? httpGatewayClient();

  app.post("/repos/:id/ask", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const [repo] = await db.select().from(repos).where(eq(repos.id, id)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });

    const body = AskBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: "invalid body", detail: body.error.flatten() });
    }

    await ensureIndexed(db, id, embedder);
    const allChunks = await loadRepoChunks(db, id);
    const queryEmbedder = embedder ?? getEmbedder();
    const [queryVec] = await queryEmbedder.embed([body.data.question]);

    const retrieval = hybridSearch(allChunks, body.data.question, queryVec!, 8);
    const retrieved = retrieval.merged.length
      ? retrieval.merged.map((m) => allChunks[m.index]!)
      : allChunks.slice(0, 4);

    const result = await ask(body.data.question, retrieved, callGateway);

    if (!result.answer) {
      // 全部尝试失败（网关不可用 / 引用校验不过）→ 降级返回，页面不依赖真实服务
      return {
        answer: "暂时无法给出可证实的回答：AI 网关不可用或引用校验未通过，请稍后重试。",
        citations: [],
        confidence: 0,
        degraded: true,
        attempts: result.attempts,
      };
    }
    return {
      answer: result.answer.answer,
      citations: result.answer.citations,
      confidence: result.answer.confidence,
      degraded: result.degradedToFileLevel,
      attempts: result.attempts,
    };
  });
}
