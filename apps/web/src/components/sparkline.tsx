/**
 * Sparkline：手写 SVG（与原型同一算法），无图表库依赖。
 * 纯展示组件，服务端/客户端都能渲染。
 */
import { normalizeSeries, toAreaPolygon, toPolyline } from "@/lib/sparkline";
import { fmtInt } from "@/lib/format";

export function Sparkline({
  values,
  width = 92,
  height = 24,
  label,
}: {
  values: number[];
  width?: number;
  height?: number;
  label?: string;
}) {
  const points = normalizeSeries(values, width, height);
  if (points.length < 2) {
    return (
      <span className="spark-empty" title="该仓库暂无 star 时间序列">
        —
      </span>
    );
  }
  const last = points[points.length - 1];
  return (
    <svg
      className="spark"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label ?? `近 ${values.length} 个采样点的 star 走势（末点 ${fmtInt(values[values.length - 1])}）`}
    >
      <polygon points={toAreaPolygon(points, height)} />
      <polyline points={toPolyline(points)} />
      <circle cx={last.x} cy={last.y} r={2} />
    </svg>
  );
}
