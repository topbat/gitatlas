/**
 * 账号路由（M3）：
 *   GET  /v1/auth/status
 *   GET  /v1/auth/github/start     → 302 GitHub
 *   GET  /v1/auth/github/callback  → 302 /?login=ok | /?login=failed&reason=…
 *   POST /v1/auth/logout
 *   POST /v1/auth/merge-anonymous  （登录后把匿名订阅/收藏/笔记迁过来）
 *
 * 失败一律 302 回前端，不向浏览器抛 500：OAuth 回调是导航请求，
 * 502/500 只会让用户停在白页，reason 才是可操作的信息。
 */
import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ANONYMOUS_USER_ID, OAUTH_STATE_COOKIE, SESSION_COOKIE, SESSION_TTL_DAYS } from "@gitatlas/shared";
import { AuthService, oauthStateOf, sessionTokenOf } from "./auth-service.js";
import type { PluginOptions } from "./types.js";

const STATE_TTL_SECONDS = 600;

function firstHeader(value: string | string[] | undefined): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  const trimmed = v?.split(",")[0]?.trim();
  return trimmed ? trimmed : null;
}

function isSecure(req: FastifyRequest): boolean {
  return firstHeader(req.headers["x-forwarded-proto"]) === "https";
}

function serializeCookie(
  name: string,
  value: string,
  options: { maxAge: number; secure: boolean },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${options.maxAge}`,
  ];
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

function clearCookie(name: string, secure: boolean): string {
  return serializeCookie(name, "", { maxAge: 0, secure });
}

function redirectUriOf(req: FastifyRequest): string {
  const configured = process.env.GITHUB_REDIRECT_URI?.trim();
  if (configured) return configured;
  const proto = firstHeader(req.headers["x-forwarded-proto"]) ?? "http";
  const host = firstHeader(req.headers.host) ?? "127.0.0.1:4000";
  return `${proto}://${host}/v1/auth/github/callback`;
}

function failedUrl(reason: string): string {
  return `/?login=failed&reason=${encodeURIComponent(reason)}`;
}

/** 登录失败也走 302（导航请求，不能停在 500 白页） */
function redirect(reply: FastifyReply, url: string) {
  return reply.code(302).header("location", url).send();
}

export async function authRoute(app: FastifyInstance, opts: PluginOptions) {
  const auth: AuthService = opts.authService ?? new AuthService({ db: opts.db });

  app.get("/auth/status", async (req) => auth.status(req));

  app.get("/auth/github/start", async (req, reply) => {
    const provider = auth.oauthProvider;
    if (!provider) {
      return reply.code(503).send({
        error: "oauth disabled",
        authEnabled: false,
        detail: "服务端未配置 GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET",
      });
    }
    const state = randomBytes(16).toString("hex");
    reply.header(
      "set-cookie",
      serializeCookie(OAUTH_STATE_COOKIE, state, {
        maxAge: STATE_TTL_SECONDS,
        secure: isSecure(req),
      }),
    );
    return reply
      .code(302)
      .header("location", provider.authorizeUrl({ redirectUri: redirectUriOf(req), state }))
      .send();
  });

  app.get("/auth/github/callback", async (req, reply) => {
    const provider = auth.oauthProvider;
    if (!provider) return redirect(reply, failedUrl("disabled"));

    const query = req.query as { code?: string; state?: string };
    const state = query.state?.trim();
    const cookieState = oauthStateOf(req);
    if (!state || !cookieState || state !== cookieState) {
      reply.header("set-cookie", clearCookie(OAUTH_STATE_COOKIE, isSecure(req)));
      return redirect(reply, failedUrl("state"));
    }
    if (!query.code?.trim()) {
      reply.header("set-cookie", clearCookie(OAUTH_STATE_COOKIE, isSecure(req)));
      return redirect(reply, failedUrl("missing_code"));
    }

    let profile;
    try {
      profile = await provider.exchange(query.code, redirectUriOf(req));
    } catch {
      reply.header("set-cookie", clearCookie(OAUTH_STATE_COOKIE, isSecure(req)));
      return redirect(reply, failedUrl("exchange"));
    }

    try {
      await auth.upsertUser(profile);
      const session = await auth.createSession(profile.providerUserId, req.headers["user-agent"]);
      reply.header("set-cookie", [
        serializeCookie(SESSION_COOKIE, session.token, {
          maxAge: SESSION_TTL_DAYS * 86_400,
          secure: isSecure(req),
        }),
        clearCookie(OAUTH_STATE_COOKIE, isSecure(req)),
      ]);
      return redirect(reply, "/?login=ok");
    } catch {
      reply.header("set-cookie", clearCookie(OAUTH_STATE_COOKIE, isSecure(req)));
      return redirect(reply, failedUrl("session"));
    }
  });

  app.post("/auth/logout", async (req, reply) => {
    await auth.destroySession(sessionTokenOf(req));
    reply.header("set-cookie", clearCookie(SESSION_COOKIE, isSecure(req)));
    return { ok: true as const };
  });

  app.post("/auth/merge-anonymous", async (req, reply) => {
    const userId = await auth.resolveUserId(req);
    if (userId === ANONYMOUS_USER_ID) {
      return reply.code(401).send({
        error: "login required",
        detail: "当前是匿名身份：登录后才会把匿名收藏/订阅/笔记合并到账号。",
      });
    }
    const moved = await auth.mergeAnonymous(userId);
    return { ok: true as const, userId, moved };
  });
}
