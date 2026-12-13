import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { citationChecks, repos } from "@gitatlas/db";
import { ask, getEmbedder, hybridSearch } from "@gitatlas/rag-worker";
import {
  ASK_MAX_CITATIONS,
  AskRequestSchema,
  AskResponseSchema,
  summarizeVerdicts,
  type AskCitation,
  type AskResponse,
} from "@gitatlas/shared";
import { ensureIndexed, loadRepoChunks } from "./rag.js";
import { httpGatewayClient } from "./gateway.js";
import { repoIdOf, type PluginOptions } from "./types.js";

const DEGRADED_ANSWER =
  "暂时无法给出可证实的回答：AI 网关不可用或引用校验未通过，请稍后重试。";

const ZERO_STATS = { total: 0, ok: 0, degraded: 0, invalid: 0 } as const;

/** 一条引用 → 台账 verdict 与可审计原因（行号漂移是整次回答级别的降级信号） */
function verdictOf(citation: AskCitation, degradedToFileLevel: boolean): AskCitation["verdict"] {
  if (!citation.lines) return "degraded";
  return degradedToFileLevel ? "degraded" : "ok";
}

function reasonOf(citation: AskCitation, degradedToFileLevel: boolean): string {
  if (!citation.lines) return "file-level citation (no line range)";
  if (degradedToFileLevel) return "line drift narrowed to retrieved chunk range";
  return "path+lines within retrieved chunk";
}

/** POST /v1/repos/:id/ask：惰性建索引 → hybridSearch → ask（引用校验，失败降级） */
export async function askRoute(app: FastifyInstance, opts: PluginOptions) {
  const { db, embedder, gatewayClient } = opts;
  const callGateway = gatewayClient ?? httpGatewayClient();

  app.post("/repos/:id/ask", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const [repo] = await db.select().from(repos).where(eq(repos.id, id)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });

    const body = AskRequestSchema.safeParse(req.body);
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

    const queryId = randomUUID();
    const result = await ask(body.data.question, retrieved, callGateway);

    if (!result.answer) {
      // 全部尝试失败（网关不可用 / 引用校验不过）→ 降级也必须返回完整契约字段
      const degraded: AskResponse = {
        answer: DEGRADED_ANSWER,
        citations: [],
        confidence: 0,
        degraded: true,
        attempts: result.attempts,
        citationStats: { ...ZERO_STATS },
        queryId,
      };
      return AskResponseSchema.parse(degraded);
    }

    const citations: AskCitation[] = result.answer.citations
      .slice(0, ASK_MAX_CITATIONS)
      .map((c) => {
        const lines =
          c.lines && c.lines.length === 2
            ? ([Math.min(c.lines[0], c.lines[1]), Math.max(c.lines[0], c.lines[1])] as [number, number])
            : null;
        const citation: AskCitation = {
          path: c.path,
          lines,
          quote: c.quote?.trim() ? c.quote : null,
          verdict: "ok",
        };
        citation.verdict = verdictOf(citation, result.degradedToFileLevel);
        return citation;
      });

    const citationStats = summarizeVerdicts(citations);
    if (citations.length > 0) {
      await db.insert(citationChecks).values(
        citations.map((c) => ({
          artifactKind: "answer" as const,
          artifactId: queryId,
          path: c.path,
          startLine: c.lines?.[0] ?? null,
          endLine: c.lines?.[1] ?? null,
          verdict: c.verdict,
          reason: reasonOf(c, result.degradedToFileLevel),
        })),
      );
    }

    const response: AskResponse = {
      answer: result.answer.answer,
      citations,
      confidence: result.answer.confidence,
      degraded: result.degradedToFileLevel,
      attempts: result.attempts,
      citationStats,
      queryId,
    };
    return AskResponseSchema.parse(response);
  });
}
