import type { FastifyInstance } from "fastify";
import type { PluginOptions } from "./types.js";

/**
 * 采集可观测端点（M1）。
 *
 * 由 collector 可靠性工作流实现：
 * - GET /v1/ops/tasks            14 个任务的调度/成功率/积压/下次运行
 * - GET /v1/ops/tasks/:name/runs 最近运行记录
 * - GET /v1/ops/dlq              死信队列
 * - POST /v1/ops/dlq/:id/replay  重放（幂等，写 replayed_run_id）
 * - GET /v1/ops/freshness        端到端新鲜度 P50/P95
 * - GET /v1/ops/quota            配额水位
 *
 * 约定：未接入 DB 时返回 503 + { error, hint }，前端显示降级态而不是伪造数字。
 */
export async function collectRoute(app: FastifyInstance, _opts: PluginOptions) {
  app.get("/ops/ready", async () => ({ ready: false, hint: "collect endpoints not implemented yet" }));
}
