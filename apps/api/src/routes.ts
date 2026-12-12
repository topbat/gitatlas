import type { FastifyInstance } from "fastify";
import type { Db } from "@gitatlas/db";
import { repos, deepDiveReports, deepDiveChapters, diagramIr, terms } from "@gitatlas/db";
import { desc, eq, and, sql } from "drizzle-orm";

type PluginOptions = { prefix: string; db: Db };

/** 榜单：board=fastest_7d（先以 stars 近似，指标 SQL 由 compute.metrics_daily 演进） */
export async function rankingsRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/rankings", async (req) => {
    const q = req.query as { board?: string; limit?: string };
    const limit = Math.min(Number(q.limit ?? 20), 100);
    const rows = await db
      .select()
      .from(repos)
      .where(eq(repos.archived, false))
      .orderBy(desc(repos.stars))
      .limit(limit);
    return { board: q.board ?? "fastest_7d", asOf: new Date().toISOString(), items: rows };
  });
}

/** 仓库详情 */
export async function repoRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/repos/:owner/:repo", async (req, reply) => {
    const { owner, repo } = req.params as { owner: string; repo: string };
    const [row] = await db
      .select()
      .from(repos)
      .where(eq(repos.fullName, `${owner}/${repo}`))
      .limit(1);
    if (!row) return reply.code(404).send({ error: "repo not found" });
    return row;
  });
}

/** 深读目录与章节（docs/DEEP-DIVE.md） */
export async function deepDiveRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/repos/:id/deepdive", async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const [report] = await db
      .select()
      .from(deepDiveReports)
      .where(eq(deepDiveReports.repoId, id))
      .orderBy(desc(deepDiveReports.createdAt))
      .limit(1);
    if (!report) return reply.code(404).send({ error: "no deep dive report" });
    const chapters = await db
      .select()
      .from(deepDiveChapters)
      .where(eq(deepDiveChapters.reportId, report.id));
    return { report, chapters };
  });

  app.get("/repos/:id/deepdive/:chapter", async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const chapterId = (req.params as { chapter: string }).chapter;
    const [row] = await db
      .select({ chapter: deepDiveChapters })
      .from(deepDiveChapters)
      .innerJoin(deepDiveReports, eq(deepDiveChapters.reportId, deepDiveReports.id))
      .where(and(eq(deepDiveReports.repoId, id), eq(deepDiveChapters.chapterId, chapterId)))
      .limit(1);
    if (!row) return reply.code(404).send({ error: "chapter not found" });
    return row.chapter;
  });
}

/** 图清单与 IR（docs/DIAGRAMS.md） */
export async function diagramsRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/repos/:id/diagrams", async (req) => {
    const id = Number((req.params as { id: string }).id);
    const rows = await db
      .select({
        diagramType: diagramIr.diagramType,
        commitSha: diagramIr.commitSha,
        hasLayout: sql<boolean>`(${diagramIr.layout} is not null)`,
      })
      .from(diagramIr)
      .where(eq(diagramIr.repoId, id));
    return { items: rows };
  });

  app.get("/repos/:id/diagrams/:type", async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const type = (req.params as { type: string }).type;
    const [row] = await db
      .select()
      .from(diagramIr)
      .where(and(eq(diagramIr.repoId, id), eq(diagramIr.diagramType, type)))
      .limit(1);
    if (!row) return reply.code(404).send({ error: "diagram not found" });
    return row;
  });
}

/** 术语库查询 */
export async function termsRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/terms", async (req) => {
    const q = req.query as { status?: string; domain?: string };
    const conds = [];
    if (q.status) conds.push(eq(terms.status, q.status as "machine" | "reviewed" | "locked"));
    if (q.domain) conds.push(eq(terms.domain, q.domain));
    const rows = await db
      .select()
      .from(terms)
      .where(conds.length ? and(...conds) : undefined)
      .limit(500);
    return { items: rows };
  });
}
