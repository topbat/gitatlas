import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import type { OAuthProfile, OAuthProvider, OAuthStartInput } from "@gitatlas/shared";
import { collections, createTestDb, notes, repos, sessions, subscriptions, users } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import { buildServer } from "./server.js";
import { AuthService, hashToken, parseCookies } from "./auth-service.js";

const PROFILE: OAuthProfile = {
  providerUserId: "42",
  login: "octocat",
  name: "The Octocat",
  avatarUrl: "https://avatars.example/octocat.png",
  email: "octocat@example.com",
};

function fakeProvider(outcome: OAuthProfile | Error = PROFILE) {
  const start: OAuthStartInput[] = [];
  const exchanged: string[] = [];
  const provider: OAuthProvider = {
    authorizeUrl(input) {
      start.push(input);
      return `https://fake.github/authorize?state=${input.state}&redirect_uri=${encodeURIComponent(input.redirectUri)}`;
    },
    async exchange(code) {
      exchanged.push(code);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
  return { provider, start, exchanged };
}

async function testDb() {
  return (await createTestDb()).db;
}

type HeaderValue = string | string[] | number | undefined;
type Injected = { headers: Record<string, HeaderValue> };

function setCookies(res: Injected): string[] {
  const raw = res.headers["set-cookie"];
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string");
  return [];
}

function cookieValue(res: Injected, name: string): string | null {
  for (const raw of setCookies(res)) {
    const [pair] = raw.split(";");
    const eq = pair!.indexOf("=");
    if (pair!.slice(0, eq) === name) return decodeURIComponent(pair!.slice(eq + 1));
  }
  return null;
}

function cookieHeader(res: Injected, name: string): string | null {
  const value = cookieValue(res, name);
  return value ? `${name}=${encodeURIComponent(value)}` : null;
}

async function login(app: FastifyInstance, provider: ReturnType<typeof fakeProvider>) {
  const start = await app.inject({ method: "GET", url: "/v1/auth/github/start" });
  const state = provider.start.at(-1)!.state;
  const stateCookie = cookieHeader(start, "gitatlas_oauth_state")!;
  const callback = await app.inject({
    method: "GET",
    url: `/v1/auth/github/callback?code=code-1&state=${state}`,
    headers: { cookie: stateCookie },
  });
  return { start, callback, sessionCookie: cookieHeader(callback, "gitatlas_session") };
}

describe("auth: session + identity resolution", () => {
  it("status is authEnabled:false when no provider is configured", async () => {
    const db = await testDb();
    const app = await buildServer({ db, oauthProvider: null });
    const status = await app.inject({ method: "GET", url: "/v1/auth/status" });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ authed: false, user: null, authEnabled: false });

    const start = await app.inject({ method: "GET", url: "/v1/auth/github/start" });
    expect(start.statusCode).toBe(503);
    expect(start.json().authEnabled).toBe(false);
  });

  it("start redirects to GitHub and sets a short-lived state cookie", async () => {
    const db = await testDb();
    const fake = fakeProvider();
    const app = await buildServer({ db, oauthProvider: fake.provider });

    const status = await app.inject({ method: "GET", url: "/v1/auth/status" });
    expect(status.json().authEnabled).toBe(true);

    const res = await app.inject({
      method: "GET",
      url: "/v1/auth/github/start",
      headers: { host: "api.test", "x-forwarded-proto": "https" },
    });
    expect(res.statusCode).toBe(302);
    expect(fake.start[0]!.redirectUri).toBe("https://api.test/v1/auth/github/callback");
    expect(res.headers.location).toContain(fake.start[0]!.state);

    const cookie = setCookies(res).find((c) => c.startsWith("gitatlas_oauth_state="));
    expect(cookie).toBeDefined();
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Max-Age=600");
    expect(cookie).toContain("Secure");
  });

  it("rejects a callback whose state does not match the cookie", async () => {
    const db = await testDb();
    const app = await buildServer({ db, oauthProvider: fakeProvider().provider });

    const res = await app.inject({
      method: "GET",
      url: "/v1/auth/github/callback?code=c&state=attacker",
      headers: { cookie: "gitatlas_oauth_state=expected" },
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/?login=failed&reason=state");
    expect(await db.select().from(sessions)).toHaveLength(0);
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it("provider errors still redirect (302) instead of throwing 500", async () => {
    const db = await testDb();
    const app = await buildServer({
      db,
      oauthProvider: fakeProvider(new Error("github down")).provider,
    });

    const res = await app.inject({
      method: "GET",
      url: "/v1/auth/github/callback?code=c&state=s1",
      headers: { cookie: "gitatlas_oauth_state=s1" },
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/?login=failed&reason=exchange");
    expect(await db.select().from(sessions)).toHaveLength(0);
  });

  it("successful callback upserts the user, creates a session and status reports it", async () => {
    const db = await testDb();
    const fake = fakeProvider();
    const app = await buildServer({ db, oauthProvider: fake.provider });

    const { callback, sessionCookie } = await login(app, fake);
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe("/?login=ok");
    expect(sessionCookie).toBeTruthy();

    const status = await app.inject({
      method: "GET",
      url: "/v1/auth/status",
      headers: { cookie: sessionCookie! },
    });
    expect(status.json()).toEqual({
      authed: true,
      user: {
        id: "42",
        login: "octocat",
        name: "The Octocat",
        avatarUrl: "https://avatars.example/octocat.png",
        provider: "github",
      },
      authEnabled: true,
    });

    const rows = await db.select().from(users);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe("42");
    // sessions 只存 sha256，不存明文 token
    const token = cookieValue(callback, "gitatlas_session")!;
    const sessionRows = await db.select().from(sessions);
    expect(sessionRows).toHaveLength(1);
    expect(sessionRows[0]!.id).toBe(hashToken(token));
    expect(sessionRows[0]!.id).not.toBe(token);
  });

  it("cookie parsing tolerates malformed / encoded values", () => {
    expect(parseCookies("a=1; b=hello%20world; broken; c=")).toEqual({
      a: "1",
      b: "hello world",
      c: "",
    });
    expect(parseCookies(undefined)).toEqual({});
  });

  it("expired sessions are invalid (falls back to anonymous)", async () => {
    const db = await testDb();
    await db.insert(users).values({ id: "u1", login: "u1" });
    await db.insert(sessions).values({
      id: hashToken("stale-token"),
      userId: "u1",
      expiresAt: new Date(Date.now() - 60_000),
    });
    const app = await buildServer({ db, oauthProvider: null });

    const status = await app.inject({
      method: "GET",
      url: "/v1/auth/status",
      headers: { cookie: "gitatlas_session=stale-token" },
    });
    expect(status.json()).toEqual({ authed: false, user: null, authEnabled: false });
  });

  it("x-user-id still works for M1 clients when no session cookie exists", async () => {
    const db = await testDb();
    const app = await buildServer({ db, oauthProvider: null });
    const [repo] = await db
      .insert(repos)
      .values({ githubId: 900, fullName: "demo/legacy", stars: 1 })
      .returning();

    const sub = await app.inject({
      method: "POST",
      url: `/v1/repos/${repo!.id}/subscribe`,
      headers: { "x-user-id": "legacy-user" },
    });
    expect(sub.json().userId).toBe("legacy-user");

    const mine = await app.inject({
      method: "GET",
      url: "/v1/me/subscriptions",
      headers: { "x-user-id": "legacy-user" },
    });
    expect(mine.json().items).toHaveLength(1);
  });

  it("ignores x-user-id entirely when OAuth is enabled (no identity traversal)", async () => {
    const db = await testDb();
    await db.insert(users).values({ id: "42", login: "victim" });
    const app = await buildServer({ db, oauthProvider: fakeProvider().provider });

    // 伪造一个真实存在的 GitHub 数字 id，但没有会话 cookie
    const res = await app.inject({
      method: "GET",
      url: "/v1/me/subscriptions",
      headers: { "x-user-id": "42" },
    });
    expect(res.json()).toEqual({ userId: "anonymous", items: [] });
  });

  it("validates x-user-id shape when OAuth is disabled", async () => {
    const db = await testDb();
    const app = await buildServer({ db, oauthProvider: null });

    const legal = await app.inject({
      method: "GET",
      url: "/v1/me/subscriptions",
      headers: { "x-user-id": "M1_user-01" },
    });
    expect(legal.json().userId).toBe("M1_user-01");

    for (const bad of ["bad id", "../42", "a".repeat(65), "用户"]) {
      const res = await app.inject({
        method: "GET",
        url: "/v1/me/subscriptions",
        headers: { "x-user-id": bad },
      });
      expect(res.json().userId).toBe("anonymous");
    }
  });

  it("valid session cookie wins over x-user-id (identity cannot be spoofed)", async () => {
    const db = await testDb();
    const fake = fakeProvider();
    const app = await buildServer({ db, oauthProvider: fake.provider });
    const { sessionCookie } = await login(app, fake);
    const [repo] = await db
      .insert(repos)
      .values({ githubId: 901, fullName: "demo/cookie", stars: 1 })
      .returning();

    const sub = await app.inject({
      method: "POST",
      url: `/v1/repos/${repo!.id}/subscribe`,
      headers: { cookie: sessionCookie!, "x-user-id": "someone-else" },
    });
    expect(sub.json().userId).toBe("42");
  });

  it("logout clears the session cookie and invalidates the session row", async () => {
    const db = await testDb();
    const fake = fakeProvider();
    const app = await buildServer({ db, oauthProvider: fake.provider });
    const { sessionCookie } = await login(app, fake);

    const out = await app.inject({
      method: "POST",
      url: "/v1/auth/logout",
      headers: { cookie: sessionCookie! },
    });
    expect(out.statusCode).toBe(200);
    expect(out.json()).toEqual({ ok: true });
    expect(setCookies(out).some((c) => c.includes("Max-Age=0"))).toBe(true);
    expect(await db.select().from(sessions)).toHaveLength(0);

    const status = await app.inject({
      method: "GET",
      url: "/v1/auth/status",
      headers: { cookie: sessionCookie! },
    });
    expect(status.json().authed).toBe(false);
  });
});

describe("auth: merge anonymous data", () => {
  async function setup(db: Db) {
    const [repo1] = await db
      .insert(repos)
      .values({ githubId: 910, fullName: "demo/one", stars: 1 })
      .returning();
    const [repo2] = await db
      .insert(repos)
      .values({ githubId: 911, fullName: "demo/two", stars: 1 })
      .returning();
    await db.insert(users).values({ id: "u-merge", login: "merge" });
    const auth = new AuthService({ db, provider: null });
    const { token } = await auth.createSession("u-merge");
    const cookie = `gitatlas_session=${encodeURIComponent(token)}`;

    // 匿名侧：订阅 2 个仓、收藏 1 个、笔记 1 条
    await db.insert(subscriptions).values([
      { userId: "anonymous", repoId: repo1!.id },
      { userId: "anonymous", repoId: repo2!.id },
    ]);
    await db.insert(collections).values({ userId: "anonymous", repoId: repo1!.id, status: "done" });
    await db.insert(notes).values({ userId: "anonymous", repoId: repo1!.id, body: "匿名笔记" });

    // 登录侧已存在冲突数据：repo1 订阅 + 收藏（状态应保留登录侧）
    await db.insert(subscriptions).values({ userId: "u-merge", repoId: repo1!.id });
    await db.insert(collections).values({ userId: "u-merge", repoId: repo1!.id, status: "learning" });

    return { app: await buildServer({ db, oauthProvider: null }), cookie, repo1: repo1!.id, repo2: repo2!.id };
  }

  it("moves anonymous rows, keeps conflicts, and is idempotent", async () => {
    const db = await testDb();
    const { app, cookie } = await setup(db);

    const first = await app.inject({
      method: "POST",
      url: "/v1/auth/merge-anonymous",
      headers: { cookie },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      ok: true,
      userId: "u-merge",
      moved: { subscriptions: 1, collections: 0, notes: 1 },
    });

    expect(
      await db.select().from(subscriptions).where(eq(subscriptions.userId, "anonymous")),
    ).toHaveLength(0);
    expect(
      await db.select().from(collections).where(eq(collections.userId, "anonymous")),
    ).toHaveLength(0);
    expect(await db.select().from(notes).where(eq(notes.userId, "anonymous"))).toHaveLength(0);

    const mine = await app.inject({
      method: "GET",
      url: "/v1/me/subscriptions",
      headers: { cookie },
    });
    expect(mine.json().items).toHaveLength(2);
    const mineCollections = await app.inject({
      method: "GET",
      url: "/v1/me/collections",
      headers: { cookie },
    });
    expect(mineCollections.json().items[0].status).toBe("learning");

    const second = await app.inject({
      method: "POST",
      url: "/v1/auth/merge-anonymous",
      headers: { cookie },
    });
    expect(second.json().moved).toEqual({ subscriptions: 0, collections: 0, notes: 0 });
  });

  it("401 when still anonymous", async () => {
    const db = await testDb();
    const app = await buildServer({ db, oauthProvider: null });
    const res = await app.inject({ method: "POST", url: "/v1/auth/merge-anonymous" });
    expect(res.statusCode).toBe(401);
  });
});
