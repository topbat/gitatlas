/**
 * POST /api/ask：仓库问答的同源入口（M3）。
 *
 * 浏览器只看到 `{ repo: "owner/name", question }`；本路由负责：
 * 1. 校验 owner/repo 与问题长度（≤ ASK_MAX_QUESTION）；
 * 2. 用已收录详情端点把 fullName 换成数字 repoId（问答应答契约是 /v1/repos/:id/ask）；
 * 3. 把 `/v1/repos/:id/ask` 的响应原样透传（含 degraded / citationStats，旧版缺字段由前端兜底）。
 *
 * 任何失败都返回 JSON 错误 + 非 2xx，前端显示「问答服务不可用」，绝不编造答案。
 */
import { NextResponse } from "next/server";
import { ASK_MAX_QUESTION } from "@gitatlas/shared";

import { upstreamFetch } from "@/lib/user-api";

const SEGMENT = /^[A-Za-z0-9._-]+$/;
const ASK_TIMEOUT_MS = 60_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function parseRepo(value: unknown): { owner: string; name: string; fullName: string } | null {
  if (typeof value !== "string") return null;
  const parts = value.trim().split("/");
  if (parts.length !== 2) return null;
  const [owner, name] = parts;
  if (!owner || !name) return null;
  if (!SEGMENT.test(owner) || !SEGMENT.test(name)) return null;
  if ([owner, name].some((part) => part === "." || part === "..")) return null;
  return { owner, name, fullName: `${owner}/${name}` };
}

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_body", hint: "请求体必须是 JSON" }, { status: 400 });
  }

  const body = asRecord(raw);
  if (!body) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) {
    return NextResponse.json({ error: "invalid_body", hint: "问题不能为空" }, { status: 400 });
  }
  if (question.length > ASK_MAX_QUESTION) {
    return NextResponse.json(
      { error: "question_too_long", hint: `问题最长 ${ASK_MAX_QUESTION} 字` },
      { status: 400 },
    );
  }

  const repo = parseRepo(body.repo);
  if (!repo) {
    return NextResponse.json({ error: "invalid_repo", hint: "repo 必须是 owner/name" }, { status: 400 });
  }

  /* repoId 允许调用方直接给（深读页未来可以直接传）；缺省时用详情端点解析 */
  const givenId = typeof body.repoId === "number" && Number.isInteger(body.repoId) && body.repoId > 0 ? body.repoId : null;
  let repoId = givenId;
  if (repoId === null) {
    const detail = await upstreamFetch(
      `/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`,
      { timeoutMs: 6000 },
    );
    if (!detail) {
      return NextResponse.json(
        { error: "api_unreachable", hint: "问答服务不可用：仓库接口未连接" },
        { status: 503 },
      );
    }
    if (detail.status === 404) {
      return NextResponse.json(
        { error: "repo_not_found", hint: `${repo.fullName} 还没有收录，无法问答` },
        { status: 404 },
      );
    }
    if (detail.status < 200 || detail.status >= 300) {
      return NextResponse.json(
        { error: "repo_lookup_failed", status: detail.status, hint: "解析仓库 ID 失败" },
        { status: 502 },
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(detail.body) as unknown;
    } catch {
      return NextResponse.json({ error: "bad_shape", hint: "仓库接口返回的数据无法识别" }, { status: 502 });
    }
    const obj = asRecord(parsed);
    const id = obj?.id;
    if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "bad_shape", hint: "仓库接口没有返回数字 id" }, { status: 502 });
    }
    repoId = id;
  }

  const answer = await upstreamFetch(`/v1/repos/${repoId}/ask`, {
    method: "POST",
    headers: new Headers({ Accept: "application/json", "content-type": "application/json" }),
    body: JSON.stringify({ question }),
    timeoutMs: ASK_TIMEOUT_MS,
  });
  if (!answer) {
    return NextResponse.json(
      { error: "qa_unavailable", hint: "问答服务不可用，稍后重试" },
      { status: 503 },
    );
  }

  return new NextResponse(answer.body, {
    status: answer.status,
    headers: { "content-type": answer.contentType ?? "application/json" },
  });
}
