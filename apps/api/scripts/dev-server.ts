/**
 * 演示服务器（PGlite 内存库 + seed，无 Docker / 无 DATABASE_URL 依赖）：
 *   pnpm --filter @gitatlas/api dev:demo
 * 监听 :4000。ask 使用注入的本地演示网关客户端（确定性、无网络），
 * ops/usage 无网关时自动降级（degraded:true）。
 */
import { createTestDb } from "@gitatlas/db";
import type { GatewayClient } from "@gitatlas/rag-worker";
import { buildServer } from "../src/server.js";
import { seed } from "../src/seed.js";
import { seedNotifications } from "../src/seed-notify.js";
import { DEMO_FILES } from "../src/demo-files.js";

/** 演示网关客户端：从检索片段确定性生成可通过引用校验的回答（离线 Mock） */
function demoGatewayClient(): GatewayClient {
  return async (req) => {
    // 从提示中抓取第一个片段路径与行号，生成引用合规的回答
    const m = /\[片段1\] (.+?):(\d+)-(\d+)/.exec(req.messages[0]?.content ?? "");
    const path = m?.[1] ?? Object.keys(DEMO_FILES)[0]!;
    const start = Number(m?.[2] ?? 1);
    const end = Number(m?.[3] ?? 20);
    const question = /问题：(.+)/.exec(req.messages[0]?.content ?? "")?.[1] ?? "该仓库";
    return {
      content: JSON.stringify({
        answer: `关于「${question}」：可证实的实现位于 ${path}（演示模式，基于内置文件集的检索结果）。`,
        citations: [{ path, lines: [Math.min(start, end), Math.max(start, end)] }],
        confidence: 0.55,
      }),
      model: "demo-mock",
      usage: { costUsd: 0 },
    };
  };
}

const { db } = await createTestDb();
const idBySlug = await seed(db);
// seed() 已包含通知种子；这里再跑一次只用于证明幂等（第二次写入 0 条通知）
const notifyStats = await seedNotifications(db, idBySlug);

const app = await buildServer({ db, gatewayClient: demoGatewayClient() });
const port = Number(process.env.PORT ?? 4000);
await app.listen({ port, host: "127.0.0.1" });

console.log(`dev demo api on http://127.0.0.1:${port} (PGlite in-memory, ${idBySlug.size} repos seeded)`);
console.log(`notifications: +${notifyStats.notifications} on second pass (idempotent)`);
console.log("try: curl \"http://127.0.0.1:4000/v1/search?q=agent\"");
