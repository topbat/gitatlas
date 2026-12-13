/**
 * 架构图：把 diagram_ir 的 IR 渲染成**分层 SVG**（无第三方依赖）。
 *
 * 原则：
 * - 节点/连线只来自 IR：parseDiagramIr 会丢弃端点不存在的边，绝不新增 LLM 连线；
 * - 布局确定性（按 layer 分列、层内按 label 排序），SSR 输出稳定；
 * - 节点过多 / IR 不可解析时退回分层清单，并明确说明「为什么不是图」。
 */
import type { DiagramView } from "@gitatlas/shared";

import { asArray, parseDiagramIr, shortSha, type DiagramEdge, type DiagramNode } from "@/lib/dossier";

const LAYER_ORDER = ["entry", "api", "svc", "domain", "infra", "external", "other"];

const LAYER_LABEL: Record<string, string> = {
  entry: "入口",
  api: "API",
  svc: "服务",
  domain: "领域",
  infra: "基础设施",
  external: "外部依赖",
  other: "其他",
};

const LAYER_STROKE: Record<string, string> = {
  entry: "var(--signal)",
  api: "var(--blue)",
  svc: "var(--ok)",
  domain: "var(--purple)",
  infra: "var(--amber)",
  external: "var(--muted)",
  other: "var(--faint)",
};

const NODE_W = 150;
const NODE_H = 42;
const COL_GAP = 58;
const ROW_GAP = 14;
const PAD = 18;
const MAX_NODES = 42;

type Placed = DiagramNode & { x: number; y: number; w: number; h: number };

function clip(label: string, max = 19): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

function groupByLayer(nodes: DiagramNode[]): Array<{ layer: string; nodes: DiagramNode[] }> {
  const buckets = new Map<string, DiagramNode[]>();
  for (const node of nodes) {
    const layer = LAYER_STROKE[node.layer] ? node.layer : "other";
    const list = buckets.get(layer) ?? [];
    list.push(node);
    buckets.set(layer, list);
  }
  const layers = [
    ...LAYER_ORDER.filter((layer) => buckets.has(layer)),
    ...[...buckets.keys()].filter((layer) => !LAYER_ORDER.includes(layer)).sort(),
  ];
  return layers.map((layer) => ({
    layer,
    nodes: [...(buckets.get(layer) ?? [])].sort((a, b) => a.label.localeCompare(b.label)),
  }));
}

function layout(nodes: DiagramNode[]): { placed: Placed[]; width: number; height: number } {
  const groups = groupByLayer(nodes);
  const placed: Placed[] = [];
  let rowCount = 0;
  groups.forEach((group, col) => {
    rowCount = Math.max(rowCount, group.nodes.length);
    group.nodes.forEach((node, row) => {
      placed.push({
        ...node,
        x: PAD + col * (NODE_W + COL_GAP),
        y: PAD + row * (NODE_H + ROW_GAP),
        w: NODE_W,
        h: NODE_H,
      });
    });
  });
  return {
    placed,
    width: PAD * 2 + groups.length * NODE_W + Math.max(0, groups.length - 1) * COL_GAP,
    height: PAD * 2 + Math.max(rowCount, 1) * NODE_H + Math.max(0, rowCount - 1) * ROW_GAP,
  };
}

function edgePath(a: Placed, b: Placed): string {
  const ax = a.x + a.w;
  const ay = a.y + a.h / 2;
  const bx = b.x;
  const by = b.y + b.h / 2;
  if (bx > ax + 4) {
    return `M${ax},${ay} C${ax + 34},${ay} ${bx - 34},${by} ${bx},${by}`;
  }
  // 反向 / 同列：绕到右侧再折回，避免完全重叠
  const right = Math.max(a.x, b.x) + a.w + 26;
  return `M${ax},${ay} C${right},${ay} ${right},${by} ${b.x + b.w},${by}`;
}

function EdgeList({ edges }: { edges: DiagramEdge[] }) {
  if (edges.length === 0) {
    return <p className="faint small">IR 中没有连线。</p>;
  }
  return (
    <ul className="diagram-list">
      {edges.map((edge, i) => (
        <li key={`${edge.src}-${edge.dst}-${i}`}>
          <span className="mono small">
            {edge.src} → {edge.dst}
          </span>
          {edge.type && <span className="badge badge-plain tiny">{edge.type}</span>}
          {edge.evidence && <span className="mono tiny faint">{edge.evidence}</span>}
        </li>
      ))}
    </ul>
  );
}

function LayerList({ nodes, edges }: { nodes: DiagramNode[]; edges: DiagramEdge[] }) {
  return (
    <>
      <p className="faint small" style={{ marginTop: 0 }}>
        节点过多或缺少可用布局，已退回分层清单：
        <b>节点与连线仍是 IR 原样</b>，没有补任何 LLM 连线。
      </p>
      <div style={{ display: "grid", gap: 12 }}>
        {groupByLayer(nodes).map((group) => (
          <div key={group.layer}>
            <h3 style={{ margin: "0 0 4px" }}>
              {LAYER_LABEL[group.layer] ?? group.layer}
              <span className="faint tiny"> · {group.nodes.length} 个</span>
            </h3>
            <ul className="diagram-list">
              {group.nodes.map((node) => (
                <li key={node.id}>
                  <span style={{ fontWeight: 600 }}>{node.label}</span>
                  {node.path && <span className="mono tiny faint">{node.path}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <h3>连线（IR 原样）</h3>
      <EdgeList edges={edges} />
    </>
  );
}

export function DiagramPreview({ diagrams }: { diagrams: DiagramView[] }) {
  const list = asArray<DiagramView>(diagrams);
  if (list.length === 0) {
    return (
      <section className="card">
        <div className="card-head">
          <h2>架构图</h2>
          <div className="card-extra">
            <span className="badge badge-plain">未生成</span>
          </div>
        </div>
        <p className="faint small" style={{ margin: 0 }}>
          该仓库还没有 diagram_ir 记录。图不会由前端推测生成，等生成器产出后自动展示。
        </p>
      </section>
    );
  }

  const diagram = list[0];
  const parsed = parseDiagramIr(diagram.ir);

  if (!parsed) {
    return (
      <section className="card">
        <div className="card-head">
          <h2>架构图</h2>
          <div className="card-extra">
            <span className="badge badge-warn">IR 无法解析</span>
            <span className="mono tiny">commit {shortSha(diagram.commitSha)}</span>
          </div>
        </div>
        <p className="faint small" style={{ margin: 0 }}>
          图的 IR 结构不可用（{String(diagram.type || "unknown")}）。已保留记录但不渲染节点，
          避免用错误结构误导。
        </p>
      </section>
    );
  }

  const { placed, width, height } = layout(parsed.nodes);
  const positions = new Map(placed.map((node) => [node.id, node]));
  const drawable = placed.length <= MAX_NODES;

  return (
    <section className="card">
      <div className="card-head">
        <h2>架构图</h2>
        <div className="card-extra">
          <span className="badge badge-plain">{diagram.type || "ir"}</span>
          <span className="mono tiny">commit {shortSha(diagram.commitSha)}</span>
          <span className="tiny faint">
            {parsed.nodes.length} 节点 · {parsed.edges.length} 连线
          </span>
        </div>
      </div>

      {drawable ? (
        <div className="table-scroll" style={{ border: "1px solid var(--line)", borderRadius: "var(--r14)" }}>
          <svg
            role="img"
            aria-label={`架构图：${parsed.nodes.length} 个节点、${parsed.edges.length} 条连线`}
            viewBox={`0 0 ${width} ${height}`}
            width={width}
            height={height}
            style={{ display: "block", maxWidth: "none" }}
          >
            <defs>
              <marker
                id="dossier-arrow"
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M0,0 L8,4 L0,8 z" style={{ fill: "var(--line2)" }} />
              </marker>
            </defs>

            {parsed.edges.map((edge, i) => {
              const from = positions.get(edge.src);
              const to = positions.get(edge.dst);
              if (!from || !to) return null;
              return (
                <path
                  key={`${edge.src}-${edge.dst}-${i}`}
                  d={edgePath(from, to)}
                  fill="none"
                  style={{ stroke: "var(--line2)" }}
                  strokeWidth={1.2}
                  markerEnd="url(#dossier-arrow)"
                >
                  {/* 用 <desc> 而不是 <title>：React 19 会把 <title> 当作文档元数据提升到
                      <head>，服务端不在原位输出，导致 SVG 水合不一致（React #418）。 */}
                  <desc>
                    {edge.src} → {edge.dst}
                    {edge.type ? ` (${edge.type})` : ""}
                    {edge.evidence ? ` · ${edge.evidence}` : ""}
                  </desc>
                </path>
              );
            })}

            {placed.map((node) => (
              <g key={node.id}>
                <desc>
                  {node.label}
                  {node.path ? ` · ${node.path}` : ""}
                </desc>
                <rect
                  x={node.x}
                  y={node.y}
                  width={node.w}
                  height={node.h}
                  rx={8}
                  style={{
                    fill: "var(--surface)",
                    stroke: LAYER_STROKE[node.layer] ?? LAYER_STROKE.other,
                  }}
                  strokeWidth={1.4}
                />
                <text
                  x={node.x + 10}
                  y={node.y + 17}
                  style={{ fill: "var(--text)", fontSize: 11.5, fontWeight: 600 }}
                >
                  {clip(node.label)}
                </text>
                <text
                  x={node.x + 10}
                  y={node.y + 32}
                  style={{ fill: "var(--faint)", fontSize: 9.5 }}
                >
                  {LAYER_LABEL[node.layer] ?? node.layer}
                  {node.path ? ` · ${clip(node.path, 16)}` : ""}
                </text>
              </g>
            ))}
          </svg>
        </div>
      ) : (
        <LayerList nodes={parsed.nodes} edges={parsed.edges} />
      )}

      <div className="data-note">
        <span>按 layer 分列（入口 → 外部），层内按名称排序</span>
        <span>· 连线全部来自 IR{parsed.edges.length === 0 ? "（该图没有连线）" : ""}</span>
        {!drawable && <span>· 超过 {MAX_NODES} 个节点，改用清单</span>}
      </div>

      {drawable && parsed.edges.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary className="small faint" style={{ cursor: "pointer" }}>
            连线清单（IR 原样，含证据）
          </summary>
          <EdgeList edges={parsed.edges} />
        </details>
      )}
    </section>
  );
}
