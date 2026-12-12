/** diagram-builder：IR → ELK 布局 → Mermaid 降维导出（docs/DIAGRAMS.md §2–6）。 */
export {
  layoutDiagram,
  estimateNodeSize,
  NODE_HEIGHT,
  MIN_NODE_WIDTH,
  type DiagramLayout,
  type LayoutNode,
  type LayoutEdge,
  type LayoutSection,
} from "./layout.js";
export { topK, DEFAULT_TOP_K } from "./topk.js";
export { toMermaid, MERMAID_MAX_NODES, type MermaidExport } from "./mermaid.js";
export { buildServer } from "./server.js";
