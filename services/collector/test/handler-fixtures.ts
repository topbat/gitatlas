/**
 * M2 handler 测试的共用夹具：PGlite 仓库行 + 可注入的第三方 fetch。
 *
 * 约定：
 * - 所有时间固定为 2026-12-13T12:00:00Z（周日），周窗口 = 2026-12-07；
 * - 第三方源走 `mockSourceFetch`，未注册的 URL 一律 404（与真实上游「没有这条数据」一致），
 *   测试因此可以断言「有没有多打请求」。
 */

import { repos } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import type { SourceFetch } from "../src/http.js";
import { getCollectTask } from "../src/tasks.js";
import type { TaskContext, TaskRepo } from "../src/task-types.js";

export const NOW = new Date("2026-12-13T12:00:00.000Z");
export const TODAY = NOW.toISOString().slice(0, 10);

export async function seedRepo(
  db: Db,
  overrides: {
    githubId?: number;
    owner?: string;
    name?: string;
    primaryLanguage?: string | null;
    stars?: number;
  } = {},
): Promise<TaskRepo> {
  const owner = overrides.owner ?? "acme";
  const name = overrides.name ?? "demo";
  const [row] = await db
    .insert(repos)
    .values({
      githubId: overrides.githubId ?? 7001,
      fullName: `${owner}/${name}`,
      description: "fixture repo",
      primaryLanguage: overrides.primaryLanguage ?? "Python",
      stars: overrides.stars ?? 1_000,
      forks: 10,
      openIssues: 3,
      confidence: 0.9,
      tier: "B",
      githubCreatedAt: new Date("2024-01-01T00:00:00.000Z"),
    })
    .returning();
  return {
    id: row.id,
    fullName: row.fullName,
    githubId: row.githubId,
    tier: row.tier,
    owner,
    name,
  };
}

export function taskContext(
  db: Db,
  taskName: string,
  repo: TaskRepo | null,
  options: { payload?: Record<string, unknown>; client?: TaskContext["client"] } = {},
): TaskContext {
  const task = getCollectTask(taskName);
  if (!task) throw new Error(`未知任务 ${taskName}`);
  return {
    task,
    db,
    client: options.client ?? ({} as TaskContext["client"]),
    repo,
    repoFullName: repo?.fullName ?? null,
    owner: repo?.owner ?? null,
    name: repo?.name ?? null,
    payload: options.payload ?? {},
    now: () => NOW,
    signal: new AbortController().signal,
    log: () => {},
  };
}

export interface MockRoute {
  /** URL 前缀或完整地址匹配（按顺序取第一条命中） */
  match: (url: string) => boolean;
  reply: (url: string) => { status?: number; body?: unknown };
}

export interface MockSource {
  fetch: SourceFetch;
  calls: string[];
}

export function mockSourceFetch(routes: MockRoute[]): MockSource {
  const calls: string[] = [];
  const fetchImpl: SourceFetch = async (url) => {
    calls.push(url);
    const route = routes.find((candidate) => candidate.match(url));
    if (!route) return { status: 404, headers: {} as Record<string, string>, body: "" };
    const reply = route.reply(url);
    return {
      status: reply.status ?? 200,
      headers: { "content-type": "application/json" } as Record<string, string>,
      body: typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body ?? null),
    };
  };
  return { fetch: fetchImpl, calls };
}

/** 精确匹配（含 query 顺序，测试里自己拼完整 URL 更不容易错）。 */
export function urlIs(url: string): (candidate: string) => boolean {
  return (candidate) => candidate === url;
}

export function urlStartsWith(prefix: string): (candidate: string) => boolean {
  return (candidate) => candidate.startsWith(prefix);
}
