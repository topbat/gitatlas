/**
 * Sparkline 几何：把任意数值序列归一化到 SVG 视口内（纯函数，服务端可调用）。
 * 与原型 app-core.js 的 spark() 同一算法：min/max 自适应、2px 内边距、末点圆点。
 */

export type SparkPoint = { x: number; y: number };

/**
 * @param values 原始序列（空数组 → 空结果，调用方渲染「暂无趋势」）
 * @param width SVG 宽度
 * @param height SVG 高度
 * @param pad 内边距（点不会贴边）
 */
export function normalizeSeries(values: number[], width = 92, height = 24, pad = 2): SparkPoint[] {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length === 0) return [];
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min;
  const innerW = Math.max(0, width - pad * 2);
  const innerH = Math.max(0, height - pad * 2);

  return clean.map((v, i) => {
    // 单点或平线无法体现走势，放在垂直中央，避免贴底/贴顶造成误读
    const x = clean.length === 1 ? width / 2 : pad + (i * innerW) / (clean.length - 1);
    const y = span === 0 ? height / 2 : pad + (1 - (v - min) / span) * innerH;
    return { x: round2(x), y: round2(y) };
  });
}

/** "x1,y1 x2,y2 …"（polyline / polygon 直接可用） */
export function toPolyline(points: SparkPoint[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(" ");
}

/** 折线下方的面积多边形（闭合到底边） */
export function toAreaPolygon(points: SparkPoint[], height = 24, pad = 2): string {
  if (points.length === 0) return "";
  return `${pad},${height - pad} ${toPolyline(points)} ${points[points.length - 1].x},${height - pad}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
