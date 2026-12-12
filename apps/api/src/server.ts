import type { Db } from "@gitatlas/db";
import { fastify, type FastifyInstance } from "fastify";
import { rankingsRoute, repoRoute, deepDiveRoute, diagramsRoute, termsRoute } from "./routes.js";

export type ServerOptions = { db: Db };

export async function buildServer({ db }: ServerOptions): Promise<FastifyInstance> {
  const app = fastify({ logger: false });

  app.get("/health", async () => ({ ok: true, service: "api", version: "0.2.0" }));

  await app.register(rankingsRoute, { prefix: "/v1", db });
  await app.register(repoRoute, { prefix: "/v1", db });
  await app.register(deepDiveRoute, { prefix: "/v1", db });
  await app.register(diagramsRoute, { prefix: "/v1", db });
  await app.register(termsRoute, { prefix: "/v1", db });

  return app;
}
