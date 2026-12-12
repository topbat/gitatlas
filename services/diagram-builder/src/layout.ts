import elkjsModule from "elkjs";
import type { DiagramIr, IrEdge } from "@gitatlas/shared";

/**
 * elkjs 的最小结构类型。elkjs 自带 d.ts 在 NodeNext 下 default 导出
 * 建模不理想（default 被视为整个模块命名空间），这里收敛类型边界。
 */
interface ElkLayoutResult {
  children?: Array<{ id: string; x?: number; y?: number; width?: number; height?: number }>;
  edges?: Array<{
    id: string;
    sections?: Array<{
      id: string;
      startPoint: { x: number; y: number };
      endPoint: { x: number; y: number };
      bendPoints?: { x: number; y: number }[];
    }>;
  }>;
}
interface ElkLayoutEngine {
  layout(graph: unknown): Promise<ElkLayoutResult>;
}
interface ElkConstructor {
  new (args?: Record<string, unknown>): ElkLayoutEngine;
}
const ELK = ((elkjsModule as unknown as { default?: ElkConstructor }).default ??
  (elkjsModule as unknown as ElkConstructor)) as ElkConstructor;

/** 布局后的节点：顶层绝对坐标（扁平图，不做 ELK 容器嵌套）。 */
export interface LayoutNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 正交路由的一条边段（含拐点）。 */
export interface LayoutSection {
  id: string;
  startPoint: { x: number; y: number };
  endPoint: { x: number; y: number };
  bendPoints?: { x: number; y: number }[];
}

export interface LayoutEdge {
  id: string;
  sections: LayoutSection[];
}

export interface DiagramLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
}

/** 单行文本节点的固定高度。 */
export const NODE_HEIGHT = 40;
/** 节点最小宽度。 */
export const MIN_NODE_WIDTH = 80;

/**
 * 按 label 长度估算节点尺寸：宽 = 12 + 8×字符数（下限 80），高固定 40。
 */
export function estimateNodeSize(label: string): { width: number; height: number } {
  const chars = [...label].length;
  return {
    width: Math.max(MIN_NODE_WIDTH, 12 + 8 * chars),
    height: NODE_HEIGHT,
  };
}

/** 边 id 取 `src->dst`，同方向多条边追加序号去重。 */
function uniqueEdgeIds(edges: IrEdge[]): string[] {
  const seen = new Map<string, number>();
  return edges.map((e) => {
    const base = `${e.src}->${e.dst}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}#${count + 1}`;
  });
}

/**
 * IR → ELK 布局（docs/DIAGRAMS.md §3：ELK.js 是唯一布局器，确定性算法）。
 * 采用 layered 分层算法 + ORTHOGONAL 正交连线；groups 不做容器嵌套，
 * 输出即顶层绝对坐标，前端可直接消费。
 */
export async function layoutDiagram(ir: DiagramIr): Promise<DiagramLayout> {
  const nodeIds = new Set(ir.nodes.map((n) => n.id));
  // 悬空边（端点不在节点集）会让 ELK 抛错，防御性过滤
  const edges = ir.edges.filter((e) => nodeIds.has(e.src) && nodeIds.has(e.dst));
  if (ir.nodes.length === 0) return { nodes: [], edges: [] };

  const edgeIds = uniqueEdgeIds(edges);
  const elk = new ELK();
  const result = await elk.layout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.spacing.nodeNodeBetweenLayers": "60",
    },
    children: ir.nodes.map((n) => {
      const { width, height } = estimateNodeSize(n.label);
      return { id: n.id, width, height };
    }),
    edges: edges.map((e, i) => ({
      id: edgeIds[i],
      sources: [e.src],
      targets: [e.dst],
    })),
  });

  const nodes: LayoutNode[] = (result.children ?? []).map((c) => ({
    id: c.id,
    x: c.x ?? 0,
    y: c.y ?? 0,
    width: c.width ?? 0,
    height: c.height ?? 0,
  }));
  const laidOutEdges: LayoutEdge[] = (result.edges ?? []).map((e) => ({
    id: e.id,
    sections: (e.sections ?? []).map((s) => ({
      id: s.id,
      startPoint: s.startPoint,
      endPoint: s.endPoint,
      bendPoints: s.bendPoints,
    })),
  }));
  return { nodes, edges: laidOutEdges };
}
