import type { FastifyInstance } from "fastify";
import type { Db } from "@gitatlas/db";
import {
  repos, deepDiveReports, deepDiveChapters, diagramIr, terms, skills, translations,
  metricsDaily, repoScores, rankingSnapshots, releases,
} from "@gitatlas/db";
import { desc, eq, and, asc, gte, sql, ilike, ne } from "drizzle-orm";
import {
  BOARD_META,
  RANKING_BOARDS,
  SCORING_META,
  DEEP_DIVE_TABS,
  isDeepDiveTab,
  rankingResponseSchema,
  type RankingBoard,
  type RankingFactor,
} from "@gitatlas/shared";
import { computeBoard, loadBoardData, readBoardSnapshot } from "./ranking-service.js";
import { getRepoExtras, getTab } from "./dossier-service.js";
import { buildLearningPath } from "./learning-path.js";
import { DEFAULT_GATEWAY_URL } from "./gateway.js";
import { repoIdOf, type PluginOptions } from "./types.js";

const IS_BOARD = new Set<string>(RANKING_BOARDS);
const asBoard = (value: string | undefined): RankingBoard | null =>
  value && IS_BOARD.has(value) ? (value as RankingBoard) : null;

function parseLimit(raw: string | undefined, fallback: number, max: number): number | null {
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) return null;
  return n;
}

function parseMinConfidence(raw: string | undefined): number | null | undefined {
  if (raw === undefined || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 1) return undefined;
  return n;
}

/**
 * 榜单：快照快路径（当日 ranking_snapshots 命中）→ live computeBoard 慢路径。
 * 返回结构严格由 rankingResponseSchema 校验，source 同时写在响应头与 body。
 */
export async function rankingsRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/rankings", async (req, reply) => {
    const q = req.query as {
      board?: string;
      limit?: string;
      lang?: string;
      category?: string;
      minConfidence?: string;
    };

    const board = asBoard(q.board ?? "trending_d7");
    if (!board) {
      return reply.code(400).send({
        error: "invalid board",
        board: q.board ?? null,
        validBoards: RANKING_BOARDS,
      });
    }

    const limit = parseLimit(q.limit, 20, 100);
    if (limit === null) {
      return reply.code(400).send({ error: "invalid limit", hint: "1–100" });
    }
    const minConfidence = parseMinConfidence(q.minConfidence);
    if (minConfidence === undefined) {
      return reply.code(400).send({ error: "invalid minConfidence", hint: "0–1" });
    }

    const lang = q.lang?.trim() || null;
    const category = q.category?.trim() || null;
    const now = new Date();
    const opts = { now, limit, lang, category, minConfidence };

    const snapshot = await readBoardSnapshot(db, board, opts);
    const response =
      snapshot ??
      computeBoard(board, await loadBoardData(db, { lang, category, now }), {
        ...opts,
        source: "live",
      });

    reply.header("x-rankings-source", response.source ?? "live");
    return rankingResponseSchema.parse(response);
  });

  /** 首页「今日增长最快」：按 7 日增量的日均值排序（复用 computeBoard 的准入与 why）。 */
  app.get("/rankings/:board/movers", async (req, reply) => {
    const board = asBoard((req.params as { board?: string }).board);
    if (!board) {
      return reply.code(400).send({
        error: "invalid board",
        board: (req.params as { board?: string }).board ?? null,
        validBoards: RANKING_BOARDS,
      });
    }
    const q = req.query as { limit?: string; lang?: string; category?: string };
    const limit = parseLimit(q.limit, 5, 50);
    if (limit === null) return reply.code(400).send({ error: "invalid limit", hint: "1–50" });

    const now = new Date();
    const computed = computeBoard(
      board,
      await loadBoardData(db, {
        lang: q.lang?.trim() || null,
        category: q.category?.trim() || null,
        now,
      }),
      { now, limit: 100 },
    );

    const items = computed.items
      .map((item) => ({
        ...item,
        delta7d: item.starsDelta7d,
        dayAvg:
          item.starsDelta7d === null
            ? null
            : Math.round((item.starsDelta7d / 7) * 10) / 10,
      }))
      .filter((item) => item.dayAvg !== null)
      .sort((a, b) => (b.dayAvg ?? 0) - (a.dayAvg ?? 0))
      .slice(0, limit);

    return {
      board,
      asOf: computed.asOf,
      source: "live",
      basis: "starsDelta7d / 7",
      // movers 不是主榜，排序依据是日均增量而不是主榜分，公式不能复用主榜那条
      scoring: { ...SCORING_META, formula: "movers: sort by ΔS7 / 7 (admission rules from the board)" },
      items,
    };
  });

  /** 真实计数：空库返回 0 与 asOf: null，不伪造任务健康度或成本。 */
  app.get("/meta", async () => {
    const [repoN] = await db.select({ n: sql<number>`count(*)::int` }).from(repos);
    const [latest] = await db
      .select({ dt: sql<string | null>`max(${rankingSnapshots.dt})` })
      .from(rankingSnapshots);

    const snapshotsAsOf = latest?.dt ? `${latest.dt}T00:00:00.000Z` : null;
    const counts = new Map<string, number>();
    if (latest?.dt) {
      const rows = await db
        .select({ board: rankingSnapshots.board, n: sql<number>`count(*)::int` })
        .from(rankingSnapshots)
        .where(eq(rankingSnapshots.dt, latest.dt))
        .groupBy(rankingSnapshots.board);
      for (const row of rows) counts.set(row.board, row.n);
    }

    return {
      repos: repoN?.n ?? 0,
      snapshotsAsOf,
      boards: RANKING_BOARDS.map((board) => ({
        board,
        label: BOARD_META[board].label,
        snapshots: counts.get(board) ?? 0,
      })),
    };
  });
}

/** 仓库详情：保留 repos 行，追加 30 点 series、health/learn 评分台账、最近 5 个 release 与上榜理由。 */
export async function repoRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/repos/:owner/:repo", async (req, reply) => {
    const { owner, repo } = req.params as { owner: string; repo: string };
    const [row] = await db
      .select()
      .from(repos)
      .where(eq(repos.fullName, `${owner}/${repo}`))
      .limit(1);
    if (!row) return reply.code(404).send({ error: "repo not found" });

    const since = new Date(Date.now() - 29 * 86_400_000);
    const series = await db
      .select({ dt: metricsDaily.dt, stars: metricsDaily.stars })
      .from(metricsDaily)
      .where(
        and(
          eq(metricsDaily.repoId, row.id),
          gte(metricsDaily.dt, since.toISOString().slice(0, 10)),
        ),
      )
      .orderBy(asc(metricsDaily.dt))
      .limit(30);

    const scoreRows = await db
      .select()
      .from(repoScores)
      .where(eq(repoScores.repoId, row.id))
      .orderBy(desc(repoScores.version), desc(repoScores.computedAt));

    const latestScore = (kind: "health" | "learn") => {
      const hit = scoreRows.find((s) => s.kind === kind);
      if (!hit) return null;
      return {
        kind: hit.kind,
        overall: hit.overall,
        coveredWeight: hit.coveredWeight,
        dims: hit.dims as Record<string, number | null>,
        weights: hit.weights as Record<string, number>,
        cohort: hit.cohort,
        cohortPercentile: hit.cohortPercentile,
        version: hit.version,
        computedAt: hit.computedAt,
      };
    };

    const recentReleases = await db
      .select()
      .from(releases)
      .where(eq(releases.repoId, row.id))
      .orderBy(desc(releases.publishedAt))
      .limit(5);

    const [snapshot] = await db
      .select()
      .from(rankingSnapshots)
      .where(eq(rankingSnapshots.repoId, row.id))
      .orderBy(desc(rankingSnapshots.dt), asc(rankingSnapshots.rank))
      .limit(1);

    // 增量字段：深读页需要的三个指标；取不到就是 null（不伪造 0）
    const extras = await getRepoExtras(db, row.id);

    return {
      ...row,
      series: series as Array<{ dt: string; stars: number }>,
      scores: {
        health: latestScore("health"),
        learn: latestScore("learn"),
      },
      releases: recentReleases,
      why: snapshot
        ? {
            board: snapshot.board,
            asOf: `${snapshot.dt}T00:00:00.000Z`,
            rank: snapshot.rank,
            score: snapshot.score,
            factors: (snapshot.factors ?? []) as RankingFactor[],
          }
        : null,
      contributorsCount: extras.contributorsCount,
      usage: extras.usage,
      runbookRating: extras.runbookRating,
    };
  });
}

/** 深读页 7 Tab（契约见 packages/shared/src/dossier.ts） */
export async function dossierTabRoute(app: FastifyInstance, { db }: PluginOptions) {
  app.get("/repos/:owner/:repo/tabs/:tab", async (req, reply) => {
    const { owner, repo, tab } = req.params as { owner: string; repo: string; tab: string };
    if (!isDeepDiveTab(tab)) {
      return reply.code(400).send({
        error: "invalid tab",
        tab,
        validTabs: DEEP_DIVE_TABS,
      });
    }
    const envelope = await getTab(db, `${owner}/${repo}`, tab);
    if (!envelope) return reply.code(404).send({ error: "repo not found" });
    return envelope;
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
