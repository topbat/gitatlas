/**
 * /api/me/* 同源代理（M3 账号域）：浏览器 → 本路由 → `${API_BASE}/v1/me/*`。
 *
 * - 只放行通知相关两条路径，避免变成开放代理；
 * - 转发 cookie 与 x-user-id（登录态由 API 自己从 cookie 判定，这里不解析、不重写）；
 * - 后端不可达返回 503 + `api_unreachable`，前端据此显示「通知服务未连接」，不造假通知。
 */
import { NextResponse } from "next/server";

import { forwardUserHeaders, upstreamFetch } from "@/lib/user-api";

/** method + path 白名单：新增账号端点时在这里显式登记 */
const ALLOWED: Record<string, "GET" | "POST"> = {
  notifications: "GET",
  "notifications/read": "POST",
};

async function proxy(request: Request, path: string[], method: string) {
  const joined = path.join("/");
  const allowedMethod = ALLOWED[joined];
  if (!allowedMethod) {
    return NextResponse.json({ error: "not_allowed", path: joined }, { status: 404 });
  }
  if (method !== allowedMethod) {
    return NextResponse.json(
      { error: "method_not_allowed", method, expected: allowedMethod },
      { status: 405, headers: { allow: allowedMethod } },
    );
  }

  const url = new URL(request.url);
  const headers = forwardUserHeaders(request.headers);
  let body: string | undefined;
  if (method === "POST") {
    body = await request.text();
    headers.set("content-type", request.headers.get("content-type") ?? "application/json");
  }

  const res = await upstreamFetch(`/v1/me/${joined}${url.search}`, { method, headers, body, timeoutMs: 6000 });
  if (!res) {
    return NextResponse.json(
      { error: "api_unreachable", hint: "通知服务未连接，稍后重试" },
      { status: 503 },
    );
  }
  return new NextResponse(res.body, {
    status: res.status,
    headers: { "content-type": res.contentType ?? "application/json" },
  });
}

export async function GET(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return proxy(request, path, "GET");
}

export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return proxy(request, path, "POST");
}
