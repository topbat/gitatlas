import { z } from "zod";

/**
 * 统一图 IR（docs/DIAGRAMS.md §2）
 * 铁律：edges.origin 仅允许 static/derived —— LLM 禁止连线，只产 groups 与 label。
 */
export const IrNodeSchema = z.object({
  id: z.string().min(1),
  kind: z.enum([
    "module", "file", "class", "fn", "service", "db", "queue", "external", "tool",
  ]),
  layer: z.enum(["entry", "api", "svc", "domain", "infra", "external"]),
  label: z.string(),
  path: z.string().optional(),
  line: z.number().int().nonnegative().optional(),
  group: z.string().optional(),
  pagerank: z.number().optional(),
  confidence: z.number().min(0).max(1).default(0.8),
  summaryRef: z.string().optional(),
});

export const IrEdgeSchema = z.object({
  src: z.string().min(1),
  dst: z.string().min(1),
  type: z.enum(["import", "call", "inherit", "http", "sql", "mq", "config", "tool_call"]),
  evidence: z
    .object({ file: z.string(), line: z.number().int().nonnegative().optional() })
    .optional(),
  confidence: z.number().min(0).max(1).default(0.8),
  origin: z.enum(["static", "derived"]),
});

export const IrGroupSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  confidence: z.number().min(0).max(1).default(0.7),
  evidence: z.array(z.string()).default([]),
});

export const DiagramIrSchema = z.object({
  version: z.literal("ir/v1"),
  repoId: z.number().int(),
  commitSha: z.string().min(7),
  diagramType: z.string(),
  nodes: z.array(IrNodeSchema),
  edges: z.array(IrEdgeSchema),
  groups: z.array(IrGroupSchema).default([]),
});
export type DiagramIr = z.infer<typeof DiagramIrSchema>;
export type IrNode = z.infer<typeof IrNodeSchema>;
export type IrEdge = z.infer<typeof IrEdgeSchema>;
export type IrGroup = z.infer<typeof IrGroupSchema>;

/** LLM 产物的允许范围：只允许这三类（DIAGRAMS §2 硬规则 2） */
export const LlmDiagramContributionSchema = z.object({
  nodeLabels: z.array(z.object({ id: z.string(), label: z.string() })),
  edgeLabels: z.array(z.object({ src: z.string(), dst: z.string(), label: z.string() })),
  groups: z.array(IrGroupSchema),
});
export type LlmDiagramContribution = z.infer<typeof LlmDiagramContributionSchema>;

/** 渲染前校验：LLM 贡献不得引入 IR 中不存在的 id（DIAGRAMS §2 硬规则 3） */
export function validateDiagramContribution(
  ir: DiagramIr,
  contribution: LlmDiagramContribution,
): { ok: boolean; errors: string[] } {
  const nodeIds = new Set(ir.nodes.map((n) => n.id));
  const pairKeys = new Set(ir.edges.map((e) => `${e.src}->${e.dst}`));
  const errors: string[] = [];
  for (const nl of contribution.nodeLabels) {
    if (!nodeIds.has(nl.id)) errors.push(`nodeLabels: unknown node id ${nl.id}`);
  }
  for (const el of contribution.edgeLabels) {
    if (!pairKeys.has(`${el.src}->${el.dst}`)) {
      errors.push(`edgeLabels: no static edge ${el.src}->${el.dst}`);
    }
  }
  for (const g of contribution.groups) {
    for (const ev of g.evidence) {
      if (!nodeIds.has(ev) && !ev.includes("*")) {
        errors.push(`group ${g.id}: evidence ${ev} is not a node id or glob`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
