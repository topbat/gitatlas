import type { IncomingHttpHeaders } from "node:http";
import type { Db } from "@gitatlas/db";
import type { Embedder, GatewayClient } from "@gitatlas/rag-worker";
import type { Runbook, VerificationResult } from "@gitatlas/runbook-worker/dist/schema.js";

/** runbook 验证结果的内存暂存（MVP 无 runbook_verifications 表，重启即失） */
export type RunbookEntry = {
  files: Record<string, string>;
  runbook: Runbook;
  verification: VerificationResult;
};
export type RunbookStore = Map<number, RunbookEntry>;

/** 路由插件公共选项：db 必带，网关/嵌入器/沙箱结果可注入（测试不依赖真实服务） */
export type PluginOptions = {
  prefix: string;
  db: Db;
  /** 注入嵌入器（默认 rag-worker getEmbedder()：无远程配置时为确定性 Mock） */
  embedder?: Embedder;
  /** 注入 ai-gateway 客户端（默认 HTTP 直连 GATEWAY_URL，默认 http://localhost:4100） */
  gatewayClient?: GatewayClient;
  /** runbook 内存存储（默认每个 server 实例一个新 Map） */
  runbookStore?: RunbookStore;
};

/** 用户身份：MVP 用 header x-user-id，缺省 anonymous */
export function userIdOf(req: { headers: IncomingHttpHeaders }): string {
  const h = req.headers["x-user-id"];
  return typeof h === "string" && h.trim().length > 0 ? h : "anonymous";
}

/** /repos/:id/... 的 id 解析；非法返回 null */
export function repoIdOf(req: { params: unknown }): number | null {
  const raw = (req.params as { id?: string }).id;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}
