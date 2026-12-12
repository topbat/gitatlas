import type { FastifyInstance } from "fastify";
import type { Db } from "@gitatlas/db";
import {
  repos, deepDiveReports, deepDiveChapters, diagramIr, terms, skills, translations,
} from "@gitatlas/db";
import { desc, eq, and, sql, ilike, ne } from "drizzle-orm";
import { buildLearningPath } from "./learning-path.js";
import { DEFAULT_GATEWAY_URL } from "./gateway.js";
import { repoIdOf, type PluginOptions } from "./types.js";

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

/** 全局搜索：fullName/description ILIKE + topics jsonb 包含 */
export async function searchRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/search", async (req, reply) => {
    const q = (req.query as { q?: string }).q?.trim();
    if (!q) return reply.code(400).send({ error: "query param q required" });
    const pattern = `%${q}%`;
    const rows = await db
      .select()
      .from(repos)
      .where(
        sql`${repos.fullName} ilike ${pattern}
          or coalesce(${repos.description}, '') ilike ${pattern}
          or ${repos.topics} @> ${JSON.stringify([q.toLowerCase()])}::jsonb`,
      )
      .orderBy(desc(repos.stars))
      .limit(20);
    return { q, items: rows };
  });
}

/** 两仓并排对比 */
export async function compareRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/compare", async (req, reply) => {
    const { a, b } = req.query as { a?: string; b?: string };
    if (!a || !b) return reply.code(400).send({ error: "query params a and b required (owner/repo)" });
    const [ra] = await db.select().from(repos).where(eq(repos.fullName, a)).limit(1);
    const [rb] = await db.select().from(repos).where(eq(repos.fullName, b)).limit(1);
    const missing = [!ra && a, !rb && b].filter(Boolean);
    if (!ra || !rb) return reply.code(404).send({ error: "repo not found", missing });
    const pick = (r: typeof ra) => ({
      fullName: r.fullName,
      stars: r.stars,
      forks: r.forks,
      openIssues: r.openIssues,
      primaryLanguage: r.primaryLanguage,
      tier: r.tier,
      licenseSpdx: r.licenseSpdx,
      topics: r.topics,
    });
    const bTopics = new Set(rb.topics);
    return {
      a: pick(ra),
      b: pick(rb),
      sharedTopics: ra.topics.filter((t) => bTopics.has(t)),
    };
  });
}

/** 相似推荐：topics 重叠数 ×2 + 同语言 +1，前 5 */
export async function similarRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/repos/:id/similar", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const [repo] = await db.select().from(repos).where(eq(repos.id, id)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });
    const others = await db.select().from(repos).where(ne(repos.id, id));
    const items = others
      .map((r) => {
        const sharedTopics = repo.topics.filter((t) => r.topics.includes(t));
        const score = sharedTopics.length * 2 + (r.primaryLanguage && r.primaryLanguage === repo.primaryLanguage ? 1 : 0);
        return {
          repoId: r.id,
          fullName: r.fullName,
          stars: r.stars,
          primaryLanguage: r.primaryLanguage,
          tier: r.tier,
          sharedTopics,
          score,
        };
      })
      .sort((x, y) => y.score - x.score || y.stars - x.stars)
      .slice(0, 5);
    return { repoId: id, items };
  });
}

/** 学习路径：优先最新 sequence IR，否则最新 module_dep；无 IR → 404 提示先跑 analyze */
export async function pathRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/repos/:id/path", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const [repo] = await db.select({ id: repos.id }).from(repos).where(eq(repos.id, id)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });

    const latest = async (type: string) =>
      db
        .select()
        .from(diagramIr)
        .where(and(eq(diagramIr.repoId, id), eq(diagramIr.diagramType, type)))
        .orderBy(desc(diagramIr.createdAt))
        .limit(1);
    const [seq] = await latest("sequence");
    const [mod] = await latest("module_dep");
    const row = seq ?? mod;
    if (!row) {
      return reply.code(404).send({ error: "no diagram IR", hint: "先运行 pnpm analyze" });
    }
    const ir = row.ir as { nodes?: unknown[]; edges?: unknown[] };
    const steps = buildLearningPath(ir as Parameters<typeof buildLearningPath>[0]);
    if (steps.length === 0) {
      return reply.code(404).send({ error: "diagram IR has no nodes", hint: "先运行 pnpm analyze" });
    }
    return { repoId: id, source: row.diagramType, commitSha: row.commitSha, steps };
  });
}

/** Skill / MCP 目录（PRD D8）：kind 与安全评级过滤 */
export async function skillsRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/skills", async (req) => {
    const { kind, security } = req.query as { kind?: string; security?: string };
    const conds = [];
    if (kind === "skill" || kind === "mcp") conds.push(eq(skills.kind, kind));
    if (security && ["verified", "reviewed", "unrated", "flagged"].includes(security)) {
      conds.push(eq(skills.securityRating, security as "verified" | "reviewed" | "unrated" | "flagged"));
    }
    const rows = await db
      .select()
      .from(skills)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(skills.stars))
      .limit(50);
    return { items: rows };
  });
}

/** 运维/成本：usage 代理网关（失败降级）；stats 全库计数 */
export async function opsRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/ops/usage", async () => {
    const base = process.env.GATEWAY_URL ?? DEFAULT_GATEWAY_URL;
    try {
      const res = await fetch(`${base}/usage`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) throw new Error(`gateway ${res.status}`);
      return { degraded: false, usage: await res.json() };
    } catch {
      return {
        degraded: true,
        usage: null,
        hint: `ai-gateway 未运行（GATEWAY_URL 默认 ${DEFAULT_GATEWAY_URL}）`,
      };
    }
  });

  app.get("/ops/stats", async () => {
    const [repoN] = await db.select({ n: sql<number>`count(*)::int` }).from(repos);
    const [chapterN] = await db.select({ n: sql<number>`count(*)::int` }).from(deepDiveChapters);
    const [translationN] = await db.select({ n: sql<number>`count(*)::int` }).from(translations);
    const [avgC] = await db
      .select({ avg: sql<number>`coalesce(avg(${deepDiveChapters.confidence}), 0)::float8` })
      .from(deepDiveChapters);
    return {
      repos: repoN?.n ?? 0,
      chapters: chapterN?.n ?? 0,
      translations: translationN?.n ?? 0,
      avgConfidence: Math.round(Number(avgC?.avg ?? 0) * 1000) / 1000,
    };
  });
}
