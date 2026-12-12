/**
 * 变更摘要流水线（docs/AI.md §7）
 * 输入是结构化变更集（不喂原始 diff）；breaking 检测决定 requirePro。
 */
import {
  ChangeSetSchema,
  DiffSummarySchema,
  hasBreakingChanges,
  isMajorBump,
  type ChangeSet,
  type DiffSummary,
} from "@gitatlas/shared";

export type GatewayClient = (req: {
  task: string;
  requirePro?: boolean;
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  jsonMode?: boolean;
  mockResponse?: string;
}) => Promise<{ content: string; model: string; usage: { costUsd: number } }>;

const SYSTEM = `你是 GitAtlas 的 release 分析器。把结构化变更集提炼为面向开发者的中文升级摘要。
规则：
1. 只依据输入数据；推断处给 confidence ≤0.6。
2. breaking_changes 每条给 migration（升级动作）。
3. learning_impact：指出平台上哪些学习内容因此过期（affected_docs / stale_lessons）。
4. 输出 JSON：{"summary","highlights":[],"breaking_changes":[{"kind","symbol","before","after","migration","confidence"}],"deprecations":[],"security":[],"license_change":null,"upgrade_effort":"low|medium|high","audience":["user"],"learning_impact":{"affected_docs":[],"stale_lessons":[]},"confidence":0.0}`;

/** 输入压缩（AI.md §7.1）：不喂原始 diff，喂结构化变更集 */
export function compressChangeSet(cs: ChangeSet): string {
  const top = [...cs.fileStats]
    .sort((a, b) => b.added + b.removed - (a.added + a.removed))
    .slice(0, 20);
  return [
    `仓库 ${cs.fullName} ${cs.from} → ${cs.to}${cs.releaseTitle ? `（${cs.releaseTitle}）` : ""}`,
    `文件变更 Top20：${top.map((f) => `${f.dir}(+${f.added}/-${f.removed})`).join(", ") || "无"}`,
    `公开 API 变更：${cs.apiDiffs.map((d) => `${d.kind}:${d.symbol}`).join("; ") || "无"}`,
    `依赖变更：${cs.depsChanged.join("; ") || "无"}`,
    `License 变更：${cs.licenseChanged ? "是" : "否"}`,
    `Commit（截断）：${cs.commitMessages.slice(0, 200).join(" | ") || "无"}`,
  ].join("\n");
}

export type DiffResult = {
  summary: DiffSummary | null;
  model: string;
  requirePro: boolean;
  errors: string[];
};

export async function summarizeChangeSet(
  input: unknown,
  callGateway: GatewayClient,
  maxAttempts = 2,
): Promise<DiffResult> {
  const parsed = ChangeSetSchema.safeParse(input);
  if (!parsed.success) {
    return {
      summary: null,
      model: "none",
      requirePro: false,
      errors: [parsed.error.issues.map((i) => i.message).join("; ")],
    };
  }
  const cs = parsed.data;
  const requirePro = hasBreakingChanges(cs) || isMajorBump(cs.from, cs.to);
  const user = `${compressChangeSet(cs)}\n\n输出 JSON（DiffSummary schema）。`;
  const errors: string[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await callGateway({
      task: "diff_summary",
      requirePro,
      system: SYSTEM,
      messages: [{ role: "user", content: user }],
      jsonMode: true,
    });
    try {
      const candidate = JSON.parse(res.content);
      const out = DiffSummarySchema.safeParse(candidate);
      if (out.success) return { summary: out.data, model: res.model, requirePro, errors };
      errors.push(
        `attempt ${attempt}: schema ${out.error.issues.slice(0, 2).map((i) => i.message).join(";")}`,
      );
    } catch {
      errors.push(`attempt ${attempt}: invalid JSON`);
    }
  }
  return { summary: null, model: res_model_placeholder(requirePro), requirePro, errors };
}

function res_model_placeholder(requirePro: boolean): string {
  return requirePro ? "deepseek-v4-pro" : "deepseek-flash";
}
