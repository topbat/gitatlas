/**
 * 账号与会话服务（M3）。
 *
 * 身份解析顺序（写死并有测试）：
 *   1. 会话 cookie `gitatlas_session`（真实登录，优先级最高——不允许用 header 覆盖已登录身份）
 *   2. `x-user-id` header（M1 / 本地 demo 兼容）
 *   3. `anonymous`（未登录）
 *
 * 会话表只存 token 的 sha256；明文 token 只出现在 Set-Cookie 与浏览器。
 * OAuth provider 可注入，测试不需要真实 GITHUB_CLIENT_SECRET。
 */
import { createHash, randomBytes } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "@gitatlas/db";
import { collections, notes, sessions, subscriptions, users } from "@gitatlas/db";
import {
  ANONYMOUS_USER_ID,
  OAUTH_STATE_COOKIE,
  SESSION_COOKIE,
  SESSION_TTL_DAYS,
  type AuthStatus,
  type OAuthProfile,
  type OAuthProvider,
  type OAuthStartInput,
  type SessionUser,
} from "@gitatlas/shared";

export type SessionRecord = { token: string; expiresAt: Date };

type HeadersLike = { headers: IncomingHttpHeaders };

/** Cookie 只解析一层，不依赖 @fastify/cookie；值按 encodeURIComponent 解码 */
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (!name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      out[name] = decodeURIComponent(raw);
    } catch {
      out[name] = raw;
    }
  }
  return out;
}

export function cookieOf(req: HeadersLike, name: string): string | null {
  const value = parseCookies(req.headers.cookie)?.[name];
  return value && value.length > 0 ? value : null;
}

export function sessionTokenOf(req: HeadersLike): string | null {
  return cookieOf(req, SESSION_COOKIE);
}

export function oauthStateOf(req: HeadersLike): string | null {
  return cookieOf(req, OAUTH_STATE_COOKIE);
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** M1 兼容 header 的合法形状：避免把任意字符串当成 userId 写入数据归属 */
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function headerUserId(req: HeadersLike): string | null {
  const raw = req.headers["x-user-id"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed && USER_ID_PATTERN.test(trimmed) ? trimmed : null;
}

/** 常量时间比较，避免 state 校验被计时侧信道（长度不同直接 false） */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 真实 GitHub OAuth 客户端：配置从环境变量读取，两个都齐全才算启用 */
export class GitHubOAuthProvider implements OAuthProvider {
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {}

  static fromEnv(env: NodeJS.ProcessEnv = process.env): GitHubOAuthProvider | null {
    const id = env.GITHUB_CLIENT_ID?.trim();
    const secret = env.GITHUB_CLIENT_SECRET?.trim();
    return id && secret ? new GitHubOAuthProvider(id, secret) : null;
  }

  /** 两个环境变量都齐全才算启用；前端的登录入口也只看这个结果 */
  static isConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
    return Boolean(env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim());
  }

  authorizeUrl(input: OAuthStartInput): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: input.redirectUri,
      scope: "read:user user:email",
      state: input.state,
      allow_signup: "true",
    });
    return `https://github.com/login/oauth/authorize?${params.toString()}`;
  }

  async exchange(code: string, redirectUri: string): Promise<OAuthProfile> {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!tokenRes.ok) {
      throw new Error(`github token ${tokenRes.status}`);
    }
    const tokenBody = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenBody.access_token) {
      throw new Error(tokenBody.error_description ?? tokenBody.error ?? "no access_token");
    }

    const userRes = await fetch("https://api.github.com/user", {
      headers: {
        authorization: `Bearer ${tokenBody.access_token}`,
        accept: "application/vnd.github+json",
        "user-agent": "GitAtlas",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!userRes.ok) {
      throw new Error(`github user ${userRes.status}`);
    }
    const profile = (await userRes.json()) as {
      id: number | string;
      login: string;
      name?: string | null;
      avatar_url?: string | null;
      email?: string | null;
    };
    if (profile.id === undefined || !profile.login) {
      throw new Error("github profile missing id/login");
    }
    return {
      providerUserId: String(profile.id),
      login: profile.login,
      name: profile.name ?? null,
      avatarUrl: profile.avatar_url ?? null,
      email: profile.email ?? null,
    };
  }
}

export type AuthServiceOptions = {
  db: Db;
  /** null = 显式关闭 OAuth；undefined = 从环境变量读取 */
  provider?: OAuthProvider | null;
  /** 注入时钟，测试过期会话时不必等待 */
  now?: () => Date;
};

export class AuthService {
  private readonly db: Db;
  private readonly provider: OAuthProvider | null;
  private readonly now: () => Date;

  constructor(options: AuthServiceOptions) {
    this.db = options.db;
    this.provider =
      options.provider === null
        ? null
        : (options.provider ?? GitHubOAuthProvider.fromEnv());
    this.now = options.now ?? (() => new Date());
  }

  get oauthProvider(): OAuthProvider | null {
    return this.provider;
  }

  isAuthEnabled(): boolean {
    return this.provider !== null;
  }

  /** 有效会话 → 用户；过期 / 不存在 / cookie 都没有 → null */
  async resolveSessionUser(req: HeadersLike): Promise<SessionUser | null> {
    const token = sessionTokenOf(req);
    if (!token) return null;
    const [row] = await this.db
      .select({
        id: users.id,
        login: users.login,
        name: users.name,
        avatarUrl: users.avatarUrl,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, this.now())))
      .limit(1);
    if (!row) return null;
    return {
      id: row.id,
      login: row.login,
      name: row.name,
      avatarUrl: row.avatarUrl,
      provider: "github",
    };
  }

  /**
   * 数据归属 userId：会话 cookie 优先，其次 x-user-id，最后 anonymous。
   *
   * 安全边界：x-user-id 只是 M1/demo 兼容。OAuth 一旦启用，任何无有效会话的
   * 请求一律是 anonymous，header 直接忽略——否则匿名调用者可以伪造 GitHub
   * 数字 id 读写别人的通知/收藏（身份穿越）。
   */
  async resolveUserId(req: HeadersLike): Promise<string> {
    const user = await this.resolveSessionUser(req);
    if (user) return user.id;
    if (this.isAuthEnabled()) return ANONYMOUS_USER_ID;
    return headerUserId(req) ?? ANONYMOUS_USER_ID;
  }

  async status(req: HeadersLike): Promise<AuthStatus> {
    const user = await this.resolveSessionUser(req);
    return { authed: user !== null, user, authEnabled: this.isAuthEnabled() };
  }

  async createSession(userId: string, userAgent?: string | null): Promise<SessionRecord> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(this.now().getTime() + SESSION_TTL_DAYS * 86_400_000);
    await this.db.insert(sessions).values({
      id: hashToken(token),
      userId,
      expiresAt,
      userAgent: userAgent?.slice(0, 500) ?? null,
    });
    return { token, expiresAt };
  }

  async destroySession(token: string | null): Promise<void> {
    if (!token) return;
    await this.db.delete(sessions).where(eq(sessions.id, hashToken(token)));
  }

  /**
   * GitHub 身份 upsert：`users.id` 以 providerUserId 为准。
   * 若同一个 login 被另一条旧 id 占用，以稳定 id 为准删掉旧行（会话级联删除）。
   */
  async upsertUser(profile: OAuthProfile): Promise<SessionUser> {
    const id = profile.providerUserId;
    const [loginHolder] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.login, profile.login))
      .limit(1);
    if (loginHolder && loginHolder.id !== id) {
      await this.db.delete(users).where(eq(users.id, loginHolder.id));
    }

    const now = this.now();
    await this.db
      .insert(users)
      .values({
        id,
        login: profile.login,
        name: profile.name,
        avatarUrl: profile.avatarUrl,
        email: profile.email,
        provider: "github",
        lastLoginAt: now,
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          login: profile.login,
          name: profile.name,
          avatarUrl: profile.avatarUrl,
          email: profile.email,
          lastLoginAt: now,
        },
      });
    return {
      id,
      login: profile.login,
      name: profile.name,
      avatarUrl: profile.avatarUrl,
      provider: "github",
    };
  }

  /**
   * 匿名 → 登录：把 anonymous 的订阅/收藏/笔记迁到当前用户。
   * 冲突（同一 repo 已存在）保留当前用户的行，删除匿名副本 → 重复调用是幂等的。
   */
  async mergeAnonymous(userId: string): Promise<{
    subscriptions: number;
    collections: number;
    notes: number;
  }> {
    if (userId === ANONYMOUS_USER_ID) {
      return { subscriptions: 0, collections: 0, notes: 0 };
    }

    const anonSubs = await this.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, ANONYMOUS_USER_ID));
    const insertedSubs = anonSubs.length
      ? await this.db
          .insert(subscriptions)
          .values(anonSubs.map((s) => ({ userId, repoId: s.repoId, channel: s.channel, createdAt: s.createdAt })))
          .onConflictDoNothing()
          .returning({ id: subscriptions.id })
      : [];

    const anonCollections = await this.db
      .select()
      .from(collections)
      .where(eq(collections.userId, ANONYMOUS_USER_ID));
    const insertedCollections = anonCollections.length
      ? await this.db
          .insert(collections)
          .values(
            anonCollections.map((c) => ({
              userId,
              repoId: c.repoId,
              status: c.status,
              createdAt: c.createdAt,
            })),
          )
          .onConflictDoNothing()
          .returning({ id: collections.id })
      : [];

    const anonNotes = await this.db
      .select()
      .from(notes)
      .where(eq(notes.userId, ANONYMOUS_USER_ID));
    const insertedNotes = anonNotes.length
      ? await this.db
          .insert(notes)
          .values(
            anonNotes.map((n) => ({
              userId,
              repoId: n.repoId,
              path: n.path,
              body: n.body,
              createdAt: n.createdAt,
            })),
          )
          .returning({ id: notes.id })
      : [];

    // 先复制再删除；第二次调用时匿名侧为空，因此 moved = 0，幂等。
    await this.db.delete(subscriptions).where(eq(subscriptions.userId, ANONYMOUS_USER_ID));
    await this.db.delete(collections).where(eq(collections.userId, ANONYMOUS_USER_ID));
    await this.db.delete(notes).where(eq(notes.userId, ANONYMOUS_USER_ID));

    return {
      subscriptions: insertedSubs.length,
      collections: insertedCollections.length,
      notes: insertedNotes.length,
    };
  }
}
