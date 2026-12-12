import type { DiagramIr } from "@gitatlas/shared";
import { DEFAULT_TOP_K, topK } from "./topk.js";

export interface MermaidExport {
  mermaid: string;
  /** 原始 IR 节点/组 id → Mermaid 安全 id（含被清洗的 `:` 等）。 */
  mapping: Record<string, string>;
}

/** Mermaid 导出通道的节点上限（DIAGRAMS §3/§6：≤60 节点子图）。 */
export const MERMAID_MAX_NODES = 60;
/** 时序类图 Mermaid 通道不支持，返回 null（调用方负责降级）。 */
const SEQUENCE_TYPES = new Set(["seq", "sequence"]);

/** Mermaid 节点 id 的保守白名单（字母/下划线开头，仅字母数字下划线）。 */
const SAFE_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;

function escapeLabel(label: string): string {
  return label
    .replace(/\s+/g, " ")
    .trim()
    .replace(/"/g, "#quot;");
}

/**
 * IR → Mermaid flowchart LR（diagram_type=module_dep/tree/dep 等）。
 * - sequence 类图返回 null，调用方负责降级；
 * - 超过 60 节点自动先 topK 降维；
 * - groups → subgraph（组内成员聚合）；
 * - 含 `:` 等非法字符的 id 自动映射为 m0/m1…，映射表随结果返回。
 */
export function toMermaid(ir: DiagramIr): MermaidExport | null {
  if (SEQUENCE_TYPES.has(ir.diagramType)) return null;
  const sub = topK(ir, MERMAID_MAX_NODES);

  // id 清洗：安全 id 原样保留（并占位防撞），其余分配 m0/m1…
  const mapping = new Map<string, string>();
  const used = new Set<string>();
  let next = 0;
  const assign = (original: string): string => {
    const existing = mapping.get(original);
    if (existing !== undefined) return existing;
    let mid = original;
    if (!SAFE_ID.test(original) || used.has(original)) {
      do {
        mid = `m${next++}`;
      } while (used.has(mid));
    }
    used.add(mid);
    mapping.set(original, mid);
    return mid;
  };

  // 仅当 node.group 指向真实存在的 group 时才归入 subgraph
  const knownGroups = new Set(sub.groups.map((g) => g.id));
  const groupedIds = new Set(
    sub.nodes
      .filter((n) => n.group !== undefined && knownGroups.has(n.group))
      .map((n) => n.id),
  );

  const lines: string[] = ["flowchart LR"];
  for (const n of sub.nodes) {
    if (!groupedIds.has(n.id)) {
      lines.push(`    ${assign(n.id)}["${escapeLabel(n.label)}"]`);
    }
  }
  for (const g of sub.groups) {
    const members = sub.nodes.filter((n) => n.group === g.id);
    if (members.length === 0) continue;
    lines.push(`    subgraph ${assign(g.id)}["${escapeLabel(g.label)}"]`);
    for (const n of members) {
      lines.push(`        ${assign(n.id)}["${escapeLabel(n.label)}"]`);
    }
    lines.push("    end");
  }
  for (const e of sub.edges) {
    const src = mapping.get(e.src);
    const dst = mapping.get(e.dst);
    if (src !== undefined && dst !== undefined) {
      lines.push(`    ${src} --> ${dst}`);
    }
  }

  return { mermaid: lines.join("\n"), mapping: Object.fromEntries(mapping) };
}
