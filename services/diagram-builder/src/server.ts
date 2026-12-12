import { pathToFileURL } from "node:url";
import Fastify from "fastify";
import cors from "@fastify/cors";
import type { FastifyInstance } from "fastify";
import { DiagramIrSchema } from "@gitatlas/shared";
import { layoutDiagram, type DiagramLayout } from "./layout.js";
import { toMermaid, type MermaidExport } from "./mermaid.js";

/** Fastify 服务：POST /v1/layout、POST /v1/export/mermaid、GET /health。 */
export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify();
  await app.register(cors, { origin: true });

  app.get("/health", async () => ({ ok: true, service: "@gitatlas/diagram-builder" }));

  app.post("/v1/layout", async (request, reply) => {
    const parsed = DiagramIrSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_ir", issues: parsed.error.issues });
    }
    const layout: DiagramLayout = await layoutDiagram(parsed.data);
    return { layout };
  });

  app.post("/v1/export/mermaid", async (request, reply) => {
    const parsed = DiagramIrSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_ir", issues: parsed.error.issues });
    }
    const out: MermaidExport | null = toMermaid(parsed.data);
    // sequence 类图：mermaid/mapping 均为 null，调用方自行降级
    return { mermaid: out?.mermaid ?? null, mapping: out?.mapping ?? null };
  });

  return app;
}

// 可选启动：node dist/server.js 或 pnpm --filter @gitatlas/diagram-builder serve
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4310);
  buildServer()
    .then((app) => app.listen({ port, host: "127.0.0.1" }))
    .then((address) => console.log(`diagram-builder listening on ${address}`))
    .catch((err: unknown) => {
      console.error(err);
      process.exit(1);
    });
}
