"use client";

/**
 * 图视图：用 @xyflow/react（React Flow）渲染图 IR。
 * - 节点/边来自 API 的 ir；layout 缺失时用确定性网格坐标兜底（避免随机坐标导致 SSR 水合不一致）；
 * - 节点点击 → 侧栏展示 label/path/line/confidence + 「在 GitHub 打开」；
 * - 画布深色 #0B1220，节点青色边框。
 */
import { useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
  type XYPosition,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { DiagramIr, DiagramLayout, IrNode } from "@/lib/types";

type AtlasNodeData = { node: IrNode };
type AtlasFlowNode = Node<AtlasNodeData, "atlas">;

/** layout 缺失时的确定性网格兜底 */
const GRID_COLS = 3;
const CELL_W = 300;
const CELL_H = 180;

function AtlasNode({ data, selected }: NodeProps<AtlasFlowNode>) {
  const n = data.node;
  return (
    <div className={`atlas-node${selected ? " atlas-node-selected" : ""}`}>
      <Handle type="target" position={Position.Top} />
      <div className="atlas-node-label">{n.label}</div>
      <div className="atlas-node-sub">
        {n.kind} · {n.layer} · {(n.confidence * 100).toFixed(0)}%
      </div>
      {n.path ? <div className="atlas-node-path">{n.path}</div> : null}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes: NodeTypes = { atlas: AtlasNode };

export function DiagramFlow({
  ir,
  layout,
  fullName,
  commitSha,
}: {
  ir: DiagramIr;
  layout: DiagramLayout | null;
  fullName: string;
  commitSha: string;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const nodeById = useMemo(() => new Map(ir.nodes.map((n) => [n.id, n])), [ir]);

  const nodes = useMemo<AtlasFlowNode[]>(
    () =>
      ir.nodes.map((n, i) => {
        const lay = layout?.[n.id];
        const position: XYPosition =
          lay && Number.isFinite(lay.x) && Number.isFinite(lay.y)
            ? { x: lay.x, y: lay.y }
            : { x: (i % GRID_COLS) * CELL_W + 40, y: Math.floor(i / GRID_COLS) * CELL_H + 40 };
        return { id: n.id, type: "atlas", position, data: { node: n } };
      }),
    [ir, layout],
  );

  const edges = useMemo<Edge[]>(() => {
    const ids = new Set(ir.nodes.map((n) => n.id));
    return ir.edges
      .filter((e) => ids.has(e.src) && ids.has(e.dst)) // 防御：LLM 贡献不得引入未知 id（IR 硬规则 3）
      .map((e, i) => ({
        id: `e${i}`,
        source: e.src,
        target: e.dst,
        type: "smoothstep",
        animated: e.origin === "derived",
        label: `${e.type} ${(e.confidence * 100).toFixed(0)}%`,
        style: {
          stroke: e.origin === "derived" ? "rgba(251,191,36,0.6)" : "rgba(34,211,238,0.55)",
          strokeWidth: 1.5,
        },
        labelStyle: { fill: "#94a3b8", fontSize: 11 },
        labelBgStyle: { fill: "#0b1220", fillOpacity: 0.85 },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 4,
      }));
  }, [ir]);

  const selected = selectedId ? (nodeById.get(selectedId) ?? null) : null;
  const ghUrl =
    selected?.path
      ? `https://github.com/${fullName}/blob/${commitSha}/${selected.path}${selected.line ? `#L${selected.line}` : ""}`
      : null;

  return (
    <div className="diagram-wrap">
      <div className="diagram-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          forceColorMode="dark"
          fitView
          minZoom={0.35}
          onNodeClick={(_, node) => setSelectedId(node.id)}
          onPaneClick={() => setSelectedId(null)}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#1e2c46" />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable bgColor="#0b1220" nodeColor="#155e75" maskColor="rgba(2,6,17,0.7)" />
        </ReactFlow>
      </div>

      <aside className="diagram-side">
        <h3>节点详情</h3>
        {selected ? (
          <>
            <div className="atlas-node-label" style={{ fontSize: 16 }}>
              {selected.label}
            </div>
            <dl className="kv">
              <dt>label</dt>
              <dd>{selected.label}</dd>
              <dt>kind</dt>
              <dd>{selected.kind}</dd>
              <dt>layer</dt>
              <dd>{selected.layer}</dd>
              <dt>path</dt>
              <dd className="mono">{selected.path ?? "—"}</dd>
              <dt>line</dt>
              <dd>{selected.line ?? "—"}</dd>
              <dt>confidence</dt>
              <dd>{(selected.confidence * 100).toFixed(0)}%</dd>
            </dl>
            {ghUrl && (
              <a className="btn gh-btn" href={ghUrl} target="_blank" rel="noreferrer">
                在 GitHub 打开 ↗
              </a>
            )}
          </>
        ) : (
          <p className="meta">
            点击画布中的节点，查看 label / path / line / 置信度，并可跳转 GitHub 源码。拖拽/滚轮可平移缩放。
          </p>
        )}
      </aside>
    </div>
  );
}
