/**
 * 账号域的服务端取数（M3）：/v1/me/*、/v1/auth/*。
 *
 * 边界：
 * - 只在 Server Component / Route Handler 里运行；cookie 与 x-user-id 的透传逻辑只有这一份，
 *   SSR 与 BFF（app/api/me、app/api/auth）共用，浏览器永远拿不到 API_BASE；
 * - 不回落 demo：通知列表取不到就返回失败原因，页面显示「通知服务未连接」；
 * - OAuth 的 302 与 Set-Cookie 由 BFF 原样透传，这里只负责把上游响应读出来，不改写 cookie。
 */
import { cookies, headers } from "next/headers";
import type { AuthStatus, NotificationList, SessionUser } from "@gitatlas/shared";

import { API_BASE } from "./server-api";
import { normalizeNotificationList } from "./notifications";

export type UserFailure = "unreachable" | "http-error" | "bad-shape" | "unauthorized";

export type UserResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: UserFailure; status: number | null };

const TIMEOUT_MS = 4000;

/** 原样读取上游响应，交给 BFF 透传（状态码 / content-type / location / set-cookie） */
export type UpstreamResult = {
  status: number;
  contentType: string | null;
  location: string | null;
  setCookie: string[];
  body: string;
};

type UpstreamInit = {
  method?: string;
  headers?: Headers;
  body?: string;
  timeoutMs?: number;
  redirect?: RequestRedirect;
};

/** 上游不可达返回 null；HTTP 错误状态照样返回（BFF 要原样透传） */
export async function upstreamFetch(path: string, init: UpstreamInit = {}): Promise<UpstreamResult | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: init.method ?? "GET",
      headers: init.headers,
      body: init.body,
      cache: "no-store",
      redirect: init.redirect ?? "manual",
      signal: AbortSignal.timeout(init.timeoutMs ?? TIMEOUT_MS),
    });
    const body = await res.text();
    const setCookie =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : (() => {
            const single = res.headers.get("set-cookie");
            return single ? [single] : [];
          })();

    return {
      status: res.status,
      contentType: res.headers.get("content-type"),
      location: res.headers.get("location"),
      setCookie,
      body,
    };
  } catch {
    return null;
  }
}

/** 透传登录态相关的请求头；不凭空伪造身份，缺省由 API 按 anonymous 处理 */
export function forwardUserHeaders(source: { get(name: string): string | null }): Headers {
  const out = new Headers({ Accept: "application/json" });
  const cookie = source.get("cookie");
  if (cookie) out.set("cookie", cookie);
  const userId = source.get("x-user-id");
  if (userId) out.set("x-user-id", userId);
  return out;
}

/** SSR 用：从当前请求的 cookie jar 里拼出 Cookie 头（只发往 API_BASE） */
async function serverHeaders(): Promise<Headers> {
  const jar = await cookies();
  const out = new Headers({ Accept: "application/json" });
  const cookie = jar
    .getAll()
    .map((entry) => `${entry.name}=${entry.value}`)
    .join("; ");
  if (cookie) out.set("cookie", cookie);
  const incoming = await headers();
  const userId = incoming.get("x-user-id");
  if (userId) out.set("x-user-id", userId);
  return out;
}

function failureOf(upstream: UpstreamResult): { ok: false; reason: UserFailure; status: number | null } {
  if (upstream.status === 401 || upstream.status === 403) return { ok: false, reason: "unauthorized", status: upstream.status };
  return { ok: false, reason: "http-error", status: upstream.status };
}

/* ------------------------------ 通知 ------------------------------ */

/** GET /v1/me/notifications（SSR）：cookie 只在这里读取并转发 */
export async function getNotifications(): Promise<UserResult<NotificationList>> {
  const res = await upstreamFetch("/v1/me/notifications", { headers: await serverHeaders() });
  if (!res) return { ok: false, reason: "unreachable", status: null };
  if (res.status < 200 || res.status >= 300) return failureOf(res);

  let raw: unknown;
  try {
    raw = JSON.parse(res.body) as unknown;
  } catch {
    return { ok: false, reason: "bad-shape", status: res.status };
  }
  const data = normalizeNotificationList(raw);
  return data ? { ok: true, data } : { ok: false, reason: "bad-shape", status: res.status };
}

/* ------------------------------ 登录状态 ------------------------------ */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asUser(value: unknown): SessionUser | null {
  const obj = asRecord(value);
  if (!obj) return null;
  if (typeof obj.id !== "string" || typeof obj.login !== "string" || obj.provider !== "github") return null;
  return {
    id: obj.id,
    login: obj.login,
    name: typeof obj.name === "string" ? obj.name : null,
    avatarUrl: typeof obj.avatarUrl === "string" && obj.avatarUrl !== "" ? obj.avatarUrl : null,
    provider: "github",
  };
}

/**
 * GET /v1/auth/status：
 * - `authEnabled:false` 时前端必须藏掉登录入口；
 * - 认证服务不可达返回 null（页面写「认证服务未连接」，与「未配置 OAuth」严格区分）。
 */
export async function getAuthStatus(): Promise<AuthStatus | null> {
  const res = await upstreamFetch("/v1/auth/status", { headers: await serverHeaders(), timeoutMs: 2500 });
  if (!res || res.status < 200 || res.status >= 300) return null;

  let raw: unknown;
  try {
    raw = JSON.parse(res.body) as unknown;
  } catch {
    return null;
  }
  const obj = asRecord(raw);
  if (!obj) return null;

  const user = asUser(obj.user);
  const authed = typeof obj.authed === "boolean" ? obj.authed : user !== null;
  return {
    authed: authed && user !== null,
    user: authed ? user : null,
    authEnabled: typeof obj.authEnabled === "boolean" ? obj.authEnabled : false,
  };
}
