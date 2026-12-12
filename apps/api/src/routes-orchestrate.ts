import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { diagramIr, repos } from "@gitatlas/db";
import { generateRunbook, verifyRunbook, type RepoFileSnapshot } from "@gitatlas/runbook-worker/dist/generator.js";
import { generateDevContainer } from "@gitatlas/runbook-worker/dist/devcontainer.js";
import { DEMO_FILES } from "./demo-files.js";
import { MockSandbox } from "./mock-sandbox.js";
import { repoIdOf, type PluginOptions } from "./types.js";

/**
 * 编排端点：analyzer（Python）不在 API 内实现——已有 IR 返回 409，否则 501 引导 CLI。
 * runbook/devcontainer 是确定性生成（runbook-worker），服务端直调 + Mock 沙箱验证。
 */
export async function orchestrateRoute(app: FastifyInstance, opts: PluginOptions) {
  const { db } = opts;
  const store = opts.runbookStore ?? new Map();

  app.post("/repos/:id/analyze", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const [repo] = await db.select({ id: repos.id }).from(repos).where(eq(repos.id, id)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });
    const [ir] = await db
      .select({ id: diagramIr.id })
      .from(diagramIr)
      .where(eq(diagramIr.repoId, id))
      .limit(1);
    if (ir) {
      return reply.code(409).send({
        error: "已有分析结果",
        hint: "GET /v1/repos/:id/diagrams 查看；如需重跑请先清理该 repo 的 diagram_ir",
      });
    }
    return reply.code(501).send({
      error: "analyzer 未在 API 内实现（Python 服务）",
      hint: "使用 pnpm analyze <path> CLI 生成 diagram_ir 后入库",
    });
  });

  app.post("/repos/:id/runbook", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const [repo] = await db.select().from(repos).where(eq(repos.id, id)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });

    const files = (req.body as { files?: unknown } | null)?.files;
    if (!files || typeof files !== "object" || Array.isArray(files) || Object.keys(files).length === 0) {
      return reply.code(400).send({ error: "body.files required（文件快照：path → 内容）" });
    }

    const snapshot: RepoFileSnapshot = {
      repoId: id,
      fullName: repo.fullName,
      commitSha: repo.headSha ?? "0000000",
      files: files as Record<string, string>,
    };
    const runbook = generateRunbook(snapshot);
    const verification = await verifyRunbook(runbook, new MockSandbox());
    store.set(id, { files: snapshot.files, runbook, verification });
    return { runbook, verification };
  });

  app.get("/repos/:id/devcontainer", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const [repo] = await db.select().from(repos).where(eq(repos.id, id)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });

    const entry = store.get(id);
    const files = entry?.files ?? DEMO_FILES; // 无 runbook 快照时用内置演示文件集
    const devcontainer = generateDevContainer({
      repoId: id,
      fullName: repo.fullName,
      commitSha: repo.headSha ?? "0000000",
      files,
    });
    return { devcontainer, source: entry ? "runbook" : "demo" };
  });
}
