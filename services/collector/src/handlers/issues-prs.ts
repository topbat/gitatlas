/**
 * issues-prs：拆分 open issue / PR 计数，刷新 repos.open_issues。
 *
 * 为什么只写 reps.open_issues：项目的 issue/PR 生命周期表属于 M2（PRODUCT-PLAN-v2
 * §10.4 只定义了 contributors/contributor_stats，没有 issue 明细表）。在表存在之前，
 * 唯一不撒谎的落点是 repos.open_issues——GitHub 的 `open_issues_count` 本来就
 * 同时包含 issue 与 PR，这里用列表重算它，语义完全一致。
 *
 * 截断保护：open 列表超过 500 条时不写库（只回报 details.truncated），
 * 因为「采样到的条数」不是「真实 open 数」，宁可保留上一版也不能把大仓写成小仓。
 */

import { eq } from "drizzle-orm";
import { repos } from "@gitatlas/db";
import { GITHUB_API_ROOT } from "../client.js";
import type { TaskContext, TaskHandlerResult } from "../task-types.js";
import { paginate } from "./support.js";

interface RawIssue {
  number?: number;
  pull_request?: unknown;
  state?: string;
}

const MAX_PAGES = 5;

export async function issuesPrsHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
  const repo = ctx.repo;
  if (!repo) throw new Error("issues-prs 需要仓库上下文");

  const url =
    `${GITHUB_API_ROOT}/repos/${repo.owner}/${repo.name}/issues` +
    `?state=open&sort=updated&direction=desc&per_page=100`;

  const page = await paginate<RawIssue>(ctx.client, url, { maxPages: MAX_PAGES });
  if (page.notModified) {
    return { skipped: true, reason: "ETag 304：open issue/PR 列表未变化", written: 0 };
  }

  const pullRequests = page.items.filter((item) => item.pull_request !== undefined).length;
  const issues = page.items.length - pullRequests;
  // state=open 的列表也可能混入刚关闭的边界数据，以返回的 state 为准
  const openTotal = page.items.filter((item) => item.state === undefined || item.state === "open").length;

  if (page.truncated) {
    return {
      skipped: true,
      reason: `open issue/PR 超过 ${MAX_PAGES * 100} 条，采样不足，保留上一版计数`,
      written: 0,
      details: { sampled: page.items.length, pages: page.pages, truncated: true },
    };
  }

  await ctx.db
    .update(repos)
    .set({ openIssues: openTotal })
    .where(eq(repos.id, repo.id));

  return {
    written: 1,
    details: {
      issues,
      pullRequests,
      openTotal,
      pages: page.pages,
      /** TODO(M2)：写 issue/PR 生命周期表，支撑首响应中位数与健康度 */
    },
  };
}
