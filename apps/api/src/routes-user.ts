import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { collections, notes, repos, subscriptions } from "@gitatlas/db";
import { repoIdOf, userIdOf, type PluginOptions } from "./types.js";

const CollectBodySchema = z.object({
  repoId: z.number().int().positive(),
  status: z.enum(["wish", "learning", "done"]).default("wish"),
});

const NoteBodySchema = z.object({
  body: z.string().min(1).max(4000),
  path: z.string().max(500).nullable().optional(),
});

/** 订阅 / 收藏 / 笔记（MVP C 组）：身份经 AuthService（cookie → x-user-id → anonymous） */
export async function learnRoute(app: FastifyInstance, { db, authService }: PluginOptions) {
  // ---- 订阅 ----
  app.post("/repos/:id/subscribe", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const [repo] = await db.select({ id: repos.id }).from(repos).where(eq(repos.id, id)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });
    const userId = await userIdOf(req, authService);
    await db.insert(subscriptions).values({ userId, repoId: id }).onConflictDoNothing();
    return { ok: true, userId, repoId: id };
  });

  app.delete("/repos/:id/unsubscribe", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const userId = await userIdOf(req, authService);
    const removed = await db
      .delete(subscriptions)
      .where(and(eq(subscriptions.userId, userId), eq(subscriptions.repoId, id)))
      .returning();
    return { ok: true, userId, repoId: id, removed: removed.length };
  });

  app.get("/me/subscriptions", async (req) => {
    const userId = await userIdOf(req, authService);
    const rows = await db
      .select({
        repoId: repos.id,
        fullName: repos.fullName,
        stars: repos.stars,
        tier: repos.tier,
        channel: subscriptions.channel,
        createdAt: subscriptions.createdAt,
      })
      .from(subscriptions)
      .innerJoin(repos, eq(subscriptions.repoId, repos.id))
      .where(eq(subscriptions.userId, userId))
      .orderBy(desc(subscriptions.createdAt));
    return { userId, items: rows };
  });

  // ---- 收藏 / 学习状态 ----
  app.post("/me/collections", async (req, reply) => {
    const body = CollectBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: "invalid body", detail: body.error.flatten() });
    }
    const userId = await userIdOf(req, authService);
    const [repo] = await db.select({ id: repos.id }).from(repos).where(eq(repos.id, body.data.repoId)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });
    await db
      .insert(collections)
      .values({ userId, repoId: body.data.repoId, status: body.data.status })
      .onConflictDoUpdate({
        target: [collections.userId, collections.repoId],
        set: { status: body.data.status },
      });
    return { ok: true, userId, repoId: body.data.repoId, status: body.data.status };
  });

  app.get("/me/collections", async (req) => {
    const userId = await userIdOf(req, authService);
    const status = (req.query as { status?: string }).status;
    const conds = [eq(collections.userId, userId)];
    if (status === "wish" || status === "learning" || status === "done") {
      conds.push(eq(collections.status, status));
    }
    const rows = await db
      .select({
        repoId: repos.id,
        fullName: repos.fullName,
        stars: repos.stars,
        primaryLanguage: repos.primaryLanguage,
        status: collections.status,
        createdAt: collections.createdAt,
      })
      .from(collections)
      .innerJoin(repos, eq(collections.repoId, repos.id))
      .where(and(...conds))
      .orderBy(desc(collections.createdAt));
    return { userId, items: rows };
  });

  // ---- 学习笔记 ----
  app.post("/repos/:id/notes", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const [repo] = await db.select({ id: repos.id }).from(repos).where(eq(repos.id, id)).limit(1);
    if (!repo) return reply.code(404).send({ error: "repo not found" });
    const body = NoteBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: "invalid body", detail: body.error.flatten() });
    }
    const userId = await userIdOf(req, authService);
    const [row] = await db
      .insert(notes)
      .values({ userId, repoId: id, body: body.data.body, path: body.data.path ?? null })
      .returning();
    return { ok: true, note: row };
  });

  app.get("/repos/:id/notes", async (req, reply) => {
    const id = repoIdOf(req);
    if (id === null) return reply.code(400).send({ error: "invalid repo id" });
    const userId = await userIdOf(req, authService);
    const rows = await db
      .select()
      .from(notes)
      .where(and(eq(notes.userId, userId), eq(notes.repoId, id)))
      .orderBy(desc(notes.createdAt))
      .limit(100);
    return { userId, repoId: id, items: rows };
  });
}
