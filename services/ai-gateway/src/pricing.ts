/** 价格：USD / 1M tokens，off-peak 口径（docs/AI.md §2.1，2026-12） */
export const PRICING = {
  "deepseek-flash": {
    inputMiss: 0.15, inputHit: 0.003, output: 0.6,
  },
  "deepseek-v4-pro": {
    inputMiss: 0.66, inputHit: 0.022, output: 1.98,
  },
} as const;

export type ModelName = keyof typeof PRICING;

export function estimateCost(
  model: ModelName,
  inputTokens: number,
  cachedTokens: number,
  outputTokens: number,
): number {
  const p = PRICING[model];
  const miss = Math.max(0, inputTokens - cachedTokens);
  const cost =
    (miss / 1e6) * p.inputMiss + (cachedTokens / 1e6) * p.inputHit + (outputTokens / 1e6) * p.output;
  return Math.round(cost * 1e6) / 1e6;
}
