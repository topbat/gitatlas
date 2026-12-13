/**
 * 数值格式化：全站唯一实现（首页统计、榜单增量、百分比、时间）。
 *
 * 规则（与 prototype/app-core.js 的 fmt 一致，但补上缺失值语义）：
 * - 1e6 以上 → 2 位小数 + m（1.28m）
 * - 1e5 以上 → 1 位小数 + k（138.4k）
 * - 1e3 以上 → 1 位小数 + k，去掉多余的 .0（98.7k / 6k）
 * - 缺失 / 非有限数 → "—"（绝不显示 0 冒充缺失）
 */

export function fmtCompact(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}m`;
  if (abs >= 1e5) return `${sign}${(abs / 1e3).toFixed(1)}k`;
  if (abs >= 1e3) {
    const v = (abs / 1e3).toFixed(1);
    return `${sign}${v.endsWith(".0") ? v.slice(0, -2) : v}k`;
  }
  return `${sign}${Math.round(abs)}`;
}

/** 带符号增量：+6.9k / -1.2k / 0 / — */
export function fmtSigned(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n === 0) return "0";
  return `${n > 0 ? "+" : ""}${fmtCompact(n)}`;
}

/**
 * 相对增长率（0.075 → "7.5%"）。
 * 绝对值 ≥ 100% 时保留 0 位小数，避免「1234.5%」这种噪声。
 */
export function fmtRatio(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "—";
  const pct = ratio * 100;
  if (Math.abs(pct) >= 100) return `${pct.toFixed(0)}%`;
  return `${pct.toFixed(1)}%`;
}

/** 已经是百分数（7.5 → "7.5%"；99.4 → "99.4%"） */
export function fmtPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

/** ISO 时间 → "2026-12-13 14:00"（UTC 切片，避免服务端/客户端时区不一致造成 hydration 差异） */
export function fmtAsOf(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = iso.replace("T", " ");
  return t.length >= 16 ? t.slice(0, 16) : t;
}

/** 0-1 的小数比例（可信度）→ "0.93" */
export function fmtConfidence(c: number | null | undefined): string {
  if (c === null || c === undefined || !Number.isFinite(c)) return "—";
  return c.toFixed(2);
}

/** 整数千分位（表格里的 stars 精确值时用） */
export function fmtInt(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US");
}
