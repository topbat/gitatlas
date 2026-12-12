/** Fastify 服务（docs/I18N.md 一键翻译入口）：POST /v1/translate/doc、GET /health。 */
import fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { z } from "zod";
import { TermSchema, TranslationSchema } from "@gitatlas/shared";
import { splitBlocks } from "./parse.js";
import { mergeTranslation, translateBlocks, type TranslateFn } from "./pipeline.js";

export type TranslatorServerOptions = {
  /** 测试注入的模型替身；缺省走 ai-gateway HTTP */
  translateFn?: TranslateFn;
  gatewayUrl?: string;
};

const BodySchema = z.object({
  markdown: z.string().min(1),
  /** 全量术语表；服务端只把 status=locked 的注入 prompt 并参与 lint */
  terms: z.array(TermSchema).default([]),
  mockResponse: z.string().optional(),
  repoId: z.number().int().default(0),
  path: z.string().default("doc.md"),
  commitSha: z.string().min(7).default("0000000"),
  /** 增量：上次译文按 blockHash 复用（docs/I18N.md §4） */
  previousTranslations: z.array(TranslationSchema).default([]),
});

export async function buildTranslatorServer(options: TranslatorServerOptions = {}): Promise<FastifyInstance> {
  const app = fastify({ logger: false });
  await app.register(cors, { origin: true });

  app.post("/v1/translate/doc", async (req, reply) => {
    const parsed = BodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid request", detail: parsed.error.flatten() });
    }
    const body = parsed.data;
    const { blocks } = splitBlocks(body.markdown, {
      repoId: body.repoId,
      path: body.path,
      commitSha: body.commitSha,
    });
    const locked = body.terms.filter((t) => t.status === "locked");
    const { translations, calls } = await translateBlocks(blocks, {
      translateFn: options.translateFn,
      gatewayUrl: options.gatewayUrl,
      lockedTerms: locked,
      mockResponse: body.mockResponse,
      previous: body.previousTranslations,
    });
    const merged = mergeTranslation(body.markdown, blocks, translations);
    return {
      blocks,
      translations,
      merged,
      calls,
      quality: {
        codeIntact: translations.every((t) => t.quality?.codeIntact !== false),
        termViolations: translations.reduce((n, t) => n + (t.quality?.termViolations ?? 0), 0),
      },
    };
  });

  app.get("/health", async () => ({ ok: true, service: "translator" }));

  return app;
}
