/**
 * /api/auth/* 同源代理（M3 GitHub OAuth）。
 *
 * 关键：Go/API 端返回的 302 与 Set-Cookie 必须原样透传 —— 尤其是会话 cookie 的
 * Domain / Path / HttpOnly / SameSite / Max-Age，任何一项被 Next 重写都会让登录态失效。
 * 所以这里用 redirect: "manual" 拦住跳转，逐个 append `set-cookie`，其余响应体照抄。
 *
 * 放行：status（JSON）、logout、github/start、github/callback。
 */
import { NextResponse } from "next/server";

import { forwardUserHeaders, upstreamFetch } from "@/lib/user-api";

const ALLOWED = new Set(["status", "logout", "github/start", "github/callback"]);

const SEGMENT = /^[A-Za-z0-9._-]+$/;

async function proxy(request: Request, path: string[], method: string) {
  if (!path.length || !path.every((part) => SEGMENT.test(part) && part !== "." && part !== "..")) {
    return NextResponse.json({ error: "not_allowed", path: path.join("/") }, { status: 404 });
  }
  const joined = path.join("/");
  if (!ALLOWED.has(joined)) {
    return NextResponse.json({ error: "not_allowed", path: joined }, { status: 404 });
  }

  const url = new URL(request.url);
  const headers = forwardUserHeaders(request.headers);
  let body: string | undefined;
  if (method === "POST") {
    body = await request.text();
    if (body) headers.set("content-type", request.headers.get("content-type") ?? "application/x-www-form-urlencoded");
  }

  const res = await upstreamFetch(`/v1/auth/${joined}${url.search}`, {
    method,
    headers,
    body,
    timeoutMs: 10_000,
  });
  if (!res) {
    return NextResponse.json(
      { error: "auth_unreachable", hint: "认证服务未连接，稍后重试" },
      { status: 503 },
    );
  }

  /* 无 body 的状态（302 / 204）不能传空字符串，否则 Content-Length 与实际不符 */
  const responseBody = res.status === 204 || res.status === 304 || (res.status >= 300 && res.status < 400) ? null : res.body;
  const out = new NextResponse(responseBody, { status: res.status });
  if (res.contentType) out.headers.set("content-type", res.contentType);
  if (res.location) out.headers.set("location", res.location);
  /* 不合并、不重写：每条 Set-Cookie 单独 append */
  for (const cookie of res.setCookie) out.headers.append("set-cookie", cookie);
  /* OAuth 响应不应被中间缓存 */
  out.headers.set("cache-control", "no-store");
  return out;
}

export async function GET(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return proxy(request, path, "GET");
}

export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return proxy(request, path, "POST");
}
