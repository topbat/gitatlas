/**
 * POST / DELETE /api/subscriptions —— 关注按钮的服务端订阅。
 *
 * 为什么需要它：`/notifications` 是服务端按 `subscriptions` 表投影出来的；
 * 关注按钮如果只写 localStorage，通知永远不会来。这里做 best-effort 同步：
 * - 本机 localStorage 仍是 UI 的事实来源（离线 / API 未连接时照常工作）；
 * - 服务端订阅成功与否不影响按钮状态，只决定「会不会收到通知」。
 *
 * 身份：转发 cookie / x-user-id，由 API 决定 anonymous 还是登录用户。
 */
import { NextResponse } from "next/server";

import { forwardUserHeaders, upstreamFetch } from "@/lib/user-api";

const SEGMENT = /^[A-Za-z0-9._-]{1,100}$/;

async function resolveRepoId(owner: string, name: string, headers: Headers): Promise<number | null | "unreachable"> {
  const res = await upstreamFetch(`/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, {
    headers,
    timeoutMs: 6000,
  });
  if (!res) return "unreachable";
  if (res.status < 200 || res.status >= 300) return null;
  try {
    const parsed = JSON.parse(res.body) as { id?: unknown };
    return typeof parsed.id === "number" && Number.isInteger(parsed.id) && parsed.id > 0 ? parsed.id : null;
  } catch {
    return null;
  }
}

async function handle(request: Request, method: "POST" | "DELETE") {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_body", hint: "需要 JSON：{ fullName: \"owner/name\" }" }, { status: 400 });
  }
  const fullName = typeof (body as { fullName?: unknown })?.fullName === "string" ? (body as { fullName: string }).fullName.trim() : "";
  const parts = fullName.split("/");
  if (parts.length !== 2 || !parts.every((part) => SEGMENT.test(part))) {
    return NextResponse.json({ error: "invalid_full_name", hint: "fullName 必须是 owner/name" }, { status: 400 });
  }
  const [owner, name] = parts as [string, string];

  const headers = forwardUserHeaders(request.headers);
  const repoId = await resolveRepoId(owner, name, headers);
  if (repoId === "unreachable") {
    return NextResponse.json({ error: "api_unreachable", hint: "仓库服务未连接，关注只保存在本机" }, { status: 503 });
  }
  if (repoId === null) {
    return NextResponse.json({ error: "repo_not_found", hint: `${owner}/${name} 还没有被收录` }, { status: 404 });
  }

  const action = method === "POST" ? "subscribe" : "unsubscribe";
  const res = await upstreamFetch(`/v1/repos/${repoId}/${action}`, { method, headers, timeoutMs: 6000 });
  if (!res) {
    return NextResponse.json({ error: "api_unreachable", hint: "订阅服务未连接，关注只保存在本机" }, { status: 503 });
  }
  if (res.status < 200 || res.status >= 300) {
    return NextResponse.json({ error: "subscription_failed", status: res.status }, { status: res.status === 404 ? 404 : 502 });
  }
  return NextResponse.json({ ok: true, repoId, subscribed: method === "POST" }, { status: 200 });
}

export async function POST(request: Request) {
  return handle(request, "POST");
}

export async function DELETE(request: Request) {
  return handle(request, "DELETE");
}
