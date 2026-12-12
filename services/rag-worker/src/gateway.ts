export type GatewayClient = (req: {
  task: string;
  requirePro?: boolean;
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  jsonMode?: boolean;
  mockResponse?: string;
}) => Promise<{ content: string; model: string; usage: { costUsd: number } }>;
