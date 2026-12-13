/**
 * /api/ops/* 同源代理。
 *
 * 为什么需要它：浏览器侧的 API_BASE 只能来自 NEXT_PUBLIC_*（构建期烧进 bundle），
 * 而后端地址属于服务端配置。这里用 Route Handler 把 GET/POST 转发到 API_BASE，
 * 前端只认同源路径，既不用暴露后端地址，也不会因为换环境而失效。
 *
 * 只放行采集看板用到的读接口与一个重放动作，不做通用转发（避免变成开放代理）。
 */
import { NextResponse } from "next/server";
import { API_BASE } from "@/lib/server-api";

const ALLOWED = [/^tasks$/, /^tasks\/[\w-]+\/runs$/, /^dlq$/, /^dlq\/\d+\/replay$/, /^freshness$/, /^quota$/, /^ready$/];

function pathAllowed(path: string[]) {
  const joined = path.join("/");
  return ALLOWED.some((re) => re.test(joined));
}

async function proxy(request: Request, path: string[]) {
  if (!pathAllowed(path)) {
    return NextResponse.json({ error: "not_allowed", path: path.join("/") }, { status: 404 });
  }
  const url = new URL(request.url);
  const target = `${API_BASE}/v1/ops/${path.join("/")}${url.search}`;
  try {
    const res = await fetch(target, {
      method: request.method,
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
      { error: "api_unreachable", hint: "采集 API 未连接，稍后重试" },
      { status: 503 },
    );
  }
}

export async function GET(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return proxy(request, path);
}

export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return proxy(request, path);
}
