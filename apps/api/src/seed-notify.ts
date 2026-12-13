/**
 * 通知演示种子（M3）：只写真实事件 + 真实投影，不伪造“已读/未读”数字。
 *
 * - 3–5 条 release / advisory 事件补到 demo 仓（vllm 的事件由 seed-dossier 提供）；
 * - `anonymous` 订阅这些仓库，fanout 出真实通知，让 /watch 打开就有内容；
 * - 事件有 dedupeKey、订阅有 (user,repo) 唯一、通知有 (user,event) 唯一：
 *   重复跑 seed 不会多出第二份通知。
 */
import type { Db } from "@gitatlas/db";
import { repoEvents, subscriptions } from "@gitatlas/db";
import { ANONYMOUS_USER_ID } from "@gitatlas/shared";
import { fanoutNotifications } from "./notify-service.js";

const DAY = 86_400_000;

/** demo 仓的事件（vllm 的 release/advisory/star/commit 已在 seed-dossier.ts） */
function demoEvents(idBySlug: Map<string, number>, now: number) {
  const at = (daysAgo: number, hoursAgo = 0) =>
    new Date(now - daysAgo * DAY - hoursAgo * 3_600_000);
  const rows: Array<typeof repoEvents.$inferInsert> = [];

  const codex = idBySlug.get("openai/codex");
  if (codex) {
    rows.push({
      repoId: codex,
      type: "release",
      payload: {
        tag: "v0.9.0",
        summary: "新增非交互执行与沙箱策略，CLI 可接入 CI。",
        url: "https://github.com/openai/codex/releases/tag/v0.9.0",
      },
      occurredAt: at(3),
      dedupeKey: `${codex}:release:v0.9.0`,
    });
  }

  const deepseek = idBySlug.get("deepseek-ai/deepseek-harness");
  if (deepseek) {
    rows.push(
      {
        repoId: deepseek,
        type: "release",
        payload: {
          tag: "v0.4.0",
          summary: "评测流水线支持自定义 judge，报告新增逐题引用。",
          url: "https://github.com/deepseek-ai/deepseek-harness/releases/tag/v0.4.0",
        },
        occurredAt: at(4),
        dedupeKey: `${deepseek}:release:v0.4.0`,
      },
      {
        repoId: deepseek,
        type: "advisory",
        payload: {
          id: "GHSA-9c2v-4m3p-7q1r",
          severity: "moderate",
          summary: "示例脚本在加载外部数据集时未限制路径，已修复。",
          url: "https://github.com/advisories/GHSA-9c2v-4m3p-7q1r",
        },
        occurredAt: at(7),
        dedupeKey: `${deepseek}:advisory:GHSA-9c2v-4m3p-7q1r`,
      },
    );
  }

  const mcp = idBySlug.get("modelcontextprotocol/python-sdk");
  if (mcp) {
    rows.push({
      repoId: mcp,
      type: "release",
      payload: {
        tag: "v1.2.0",
        summary: "Streamable HTTP 传输稳定化，补充 OAuth 示例。",
        url: "https://github.com/modelcontextprotocol/python-sdk/releases/tag/v1.2.0",
      },
      occurredAt: at(5),
      dedupeKey: `${mcp}:release:v1.2.0`,
    });
  }

  return rows;
}

export async function seedNotifications(db: Db, idBySlug: Map<string, number>) {
  const now = Date.now();
  const events = demoEvents(idBySlug, now);
  if (events.length > 0) {
    await db.insert(repoEvents).values(events).onConflictDoNothing();
  }

  // anonymous 关注 demo 仓（M1 本地关注的服务端投影；重复 seed 不重复订阅）
  const subscribedSlugs = [
    "vllm-project/vllm",
    "openai/codex",
    "deepseek-ai/deepseek-harness",
    "modelcontextprotocol/python-sdk",
  ];
  const subs = subscribedSlugs
    .map((slug) => idBySlug.get(slug))
    .filter((id): id is number => id !== undefined)
    .map((repoId) => ({ userId: ANONYMOUS_USER_ID, repoId, channel: "web" }));
  if (subs.length > 0) {
    await db.insert(subscriptions).values(subs).onConflictDoNothing();
  }

  // 只投递真实事件；第二次调用因 (user,event) 唯一键写入 0 行
  const inserted = await fanoutNotifications(db, { userId: ANONYMOUS_USER_ID });
  return { events: events.length, subscriptions: subs.length, notifications: inserted };
}
