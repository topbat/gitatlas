/**
 * /api/repos/* 同源代理（只读）。
 *
 * 关注页在浏览器里逐个取仓库详情；后端地址属于服务端配置（API_BASE），
 * 不能指望它在客户端 bundle 里。这里把 `/api/repos/owner/name` 转成
 * `${API_BASE}/v1/repos/owner/name`，前端只认同源路径。
 *
 * 只放行两段式 owner/repo，且字符集与 GitHub 一致，避免退化成开放代理。
 */
import { NextResponse } from "next/server";
import { API_BASE } from "@/lib/server-api";

const SEGMENT = /^[A-Za-z0-9._-]+$/;

async function proxy(request: Request, path: string[]) {
  if (path.length !== 2 || !path.every((p) => SEGMENT.test(p) && p !== "." && p !== "..")) {
    return NextResponse.json({ error: "not_allowed", path: path.join("/") }, { status: 404 });
  }
  const url = new URL(request.url);
  const target = `${API_BASE}/v1/repos/${path[0]}/${path[1]}${url.search}`;
  try {
    const res = await fetch(target, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
      headers: { Accept: "application/json" },
    });
    const body = await res.text();
    return new NextResponse(body, {
      status: res.status,
      headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
    });
  } catch {
    return NextResponse.json(
      { error: "api_unreachable", hint: "仓库 API 未连接，稍后重试" },
      { status: 503 },
    );
  }
}

export async function GET(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return proxy(request, path);
}
