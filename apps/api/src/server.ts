import type { Db } from "@gitatlas/db";
import { fastify, type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import {
  rankingsRoute, repoRoute, deepDiveRoute, diagramsRoute, termsRoute,
  searchRoute, compareRoute, similarRoute, pathRoute, skillsRoute, opsRoute,
  dossierTabRoute,
} from "./routes.js";
import { askRoute } from "./routes-ask.js";
import { learnRoute } from "./routes-user.js";
import { orchestrateRoute } from "./routes-orchestrate.js";
import { collectRoute } from "./routes-collect.js";
import type { Embedder, GatewayClient } from "@gitatlas/rag-worker";
import type { RunbookStore } from "./types.js";

export type ServerOptions = {
  db: Db;
  /** 注入嵌入器（默认 rag-worker getEmbedder()，离线为确定性 Mock） */
  embedder?: Embedder;
  /** 注入网关客户端（默认 HTTP 直连 GATEWAY_URL，默认 http://localhost:4100） */
  gatewayClient?: GatewayClient;
  /** runbook 验证结果内存存储（默认每实例一个新 Map） */
  runbookStore?: RunbookStore;
};

export async function buildServer(options: ServerOptions): Promise<FastifyInstance> {
  const { db, embedder, gatewayClient, runbookStore } = options;
  const app = fastify({ logger: false });

  // 跨域：Web（Vite 等）直连演示
  await app.register(cors, { origin: true });

  app.get("/health", async () => ({ ok: true, service: "api", version: "0.3.0" }));

  const pluginOptions = {
    prefix: "/v1",
    db,
    embedder,
    gatewayClient,
    runbookStore: runbookStore ?? new Map(),
  };

  await app.register(rankingsRoute, pluginOptions);
  await app.register(collectRoute, pluginOptions);
  await app.register(repoRoute, pluginOptions);
  await app.register(dossierTabRoute, pluginOptions);
  await app.register(deepDiveRoute, pluginOptions);
  await app.register(diagramsRoute, pluginOptions);
  await app.register(termsRoute, pluginOptions);
  await app.register(searchRoute, pluginOptions);
  await app.register(askRoute, pluginOptions);
  await app.register(learnRoute, pluginOptions);
  await app.register(compareRoute, pluginOptions);
  await app.register(similarRoute, pluginOptions);
  await app.register(pathRoute, pluginOptions);
  await app.register(orchestrateRoute, pluginOptions);
  await app.register(skillsRoute, pluginOptions);
  await app.register(opsRoute, pluginOptions);

  return app;
}
