import type { GatewayClient } from "@gitatlas/rag-worker";

export const DEFAULT_GATEWAY_URL = "http://localhost:4100";

export function gatewayUrl(): string {
  return process.env.GATEWAY_URL ?? DEFAULT_GATEWAY_URL;
}

/** 默认网关客户端：HTTP 直连 ai-gateway /v1/complete（docs/AI.md §2） */
export function httpGatewayClient(baseUrl = gatewayUrl()): GatewayClient {
  return async (req) => {
    const res = await fetch(`${baseUrl}/v1/complete`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        task: req.task,
        requirePro: req.requirePro ?? false,
        system: req.system,
        messages: req.messages,
        jsonMode: req.jsonMode ?? false,
        mockResponse: req.mockResponse,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      throw new Error(`gateway ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    const data = (await res.json()) as { content: string; model: string; usage: { costUsd: number } };
    return { content: data.content, model: data.model, usage: { costUsd: data.usage.costUsd } };
  };
}
