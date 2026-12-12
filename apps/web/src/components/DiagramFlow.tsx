"use client";

/**
 * 图视图：用 @xyflow/react（React Flow）渲染图 IR。
 * - 节点/边来自 API 的 ir；layout 缺失时用确定性网格坐标兜底（避免随机坐标导致 SSR 水合不一致）；
 * - 节点点击 → 侧栏展示 label/path/line/confidence + 「在 GitHub 打开」；
 * - 画布深色 #0B1220，节点青色边框。
 */
import { useEffect, useMemo, useState } from "react";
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
import { DIAGRAM_BASE, exportMermaid, probeService } from "@/lib/services";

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

  /* ---------- Mermaid 导出（services/diagram-builder POST /v1/export/mermaid） ---------- */
  const [svcUp, setSvcUp] = useState<boolean | null>(null); // null = 探活中
  const [exporting, setExporting] = useState(false);
  const [mappingCount, setMappingCount] = useState<number | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  // 剪贴板写入失败（权限/非安全上下文）时的降级：弹层展示文本手动复制
  const [mermaidText, setMermaidText] = useState<string | null>(null);

  // 探活：服务不在时按钮置灰（避免点击才暴露失败）
  useEffect(() => {
    let cancelled = false;
    probeService(DIAGRAM_BASE).then((up) => {
      if (!cancelled) setSvcUp(up);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCopyMermaid() {
    setExporting(true);
    setExportMsg(null);
    try {
      const out = await exportMermaid(ir);
      if (!out.mermaid) {
        setExportMsg("该图类型不支持 Mermaid 导出（sequence 类图返回 null）");
        return;
      }
      setMappingCount(out.mapping ? Object.keys(out.mapping).length : null);
      try {
        await navigator.clipboard.writeText(out.mermaid);
        setExportMsg(`已复制 Mermaid（${out.mermaid.length} 字符）`);
      } catch {
        setMermaidText(out.mermaid);
        setExportMsg("剪贴板不可用，请从弹层手动复制");
      }
    } catch {
      setSvcUp(false); // 导出中途失联：立即置灰按钮
      setExportMsg(`图表服务不可用（${DIAGRAM_BASE}）`);
    } finally {
      setExporting(false);
    }
  }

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

  const exportUnavailable = svcUp === false;

  return (
    <>
      <div className="diagram-toolbar">
        <button
          type="button"
          className="btn"
          disabled={exportUnavailable || exporting}
          title={exportUnavailable ? `图表服务不可用（${DIAGRAM_BASE}）` : "调用 diagram-builder 导出并复制 Mermaid"}
          onClick={handleCopyMermaid}
        >
          {exporting ? "导出中…" : "复制 Mermaid"}
        </button>
        {mappingCount !== null && (
          <span className="badge badge-kind">mapping {mappingCount}</span>
        )}
        {svcUp === false && (
          <span className="meta">图表服务不可用（{DIAGRAM_BASE}），导出已置灰</span>
        )}
        {exportMsg && <span className="meta">{exportMsg}</span>}
      </div>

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

      {mermaidText !== null && (
        <div className="modal-mask" role="dialog" aria-modal="true" onClick={() => setMermaidText(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2 style={{ fontSize: 15 }}>Mermaid 源码（剪贴板不可用，请手动复制）</h2>
              <button type="button" className="btn" onClick={() => setMermaidText(null)}>
                关闭
              </button>
            </div>
            <pre className="modal-pre">{mermaidText}</pre>
          </div>
        </div>
      )}
    </>
  );
}
