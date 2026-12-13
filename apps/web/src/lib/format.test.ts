import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtAsOf, fmtCompact, fmtConfidence, fmtInt, fmtPercent, fmtRatio, fmtSigned } from "./format";
import { normalizeSeries, toAreaPolygon, toPolyline } from "./sparkline";

test("fmtCompact：98.7k / 6.9k / m 档位", () => {
  assert.equal(fmtCompact(98700), "98.7k");
  assert.equal(fmtCompact(138400), "138.4k");
  assert.equal(fmtCompact(6900), "6.9k");
  assert.equal(fmtCompact(6000), "6k");
  assert.equal(fmtCompact(1284000), "1.28m");
  assert.equal(fmtCompact(999), "999");
  assert.equal(fmtCompact(-6900), "-6.9k");
});

test("fmtCompact：缺失值显示 — 而不是 0", () => {
  assert.equal(fmtCompact(null), "—");
  assert.equal(fmtCompact(undefined), "—");
  assert.equal(fmtCompact(Number.NaN), "—");
});

test("fmtSigned：+6.9k / -1.2k / 0", () => {
  assert.equal(fmtSigned(6900), "+6.9k");
  assert.equal(fmtSigned(-1200), "-1.2k");
  assert.equal(fmtSigned(0), "0");
  assert.equal(fmtSigned(null), "—");
});

test("fmtRatio：0.075 → 7.5%，≥100% 收敛小数位", () => {
  assert.equal(fmtRatio(0.075), "7.5%");
  assert.equal(fmtRatio(0.489), "48.9%");
  assert.equal(fmtRatio(1.234), "123%");
  assert.equal(fmtRatio(null), "—");
});

test("fmtPercent / fmtConfidence / fmtInt", () => {
  assert.equal(fmtPercent(99.4), "99.4%");
  assert.equal(fmtPercent(null), "—");
  assert.equal(fmtConfidence(0.93), "0.93");
  assert.equal(fmtConfidence(null), "—");
  assert.equal(fmtInt(12486), "12,486");
  assert.equal(fmtInt(null), "—");
});

test("fmtAsOf：UTC 切片，避免时区 hydration 差异", () => {
  assert.equal(fmtAsOf("2026-12-13T14:00:00.000Z"), "2026-12-13 14:00");
  assert.equal(fmtAsOf(null), "—");
});

test("normalizeSeries：端点对齐 + 内边距 + 反向 y 轴", () => {
  const pts = normalizeSeries([1, 2, 3], 92, 24, 2);
  assert.equal(pts.length, 3);
  assert.deepEqual(pts[0], { x: 2, y: 22 });
  assert.deepEqual(pts[1], { x: 46, y: 12 });
  assert.deepEqual(pts[2], { x: 90, y: 2 });
});

test("normalizeSeries：单点居中、平线稳定、空数组", () => {
  assert.deepEqual(normalizeSeries([5], 92, 24), [{ x: 46, y: 12 }]);
  const flat = normalizeSeries([100, 100, 100], 92, 24);
  assert.ok(flat.every((p) => p.y === 12));
  assert.deepEqual(normalizeSeries([]), []);
  assert.deepEqual(normalizeSeries([Number.NaN]), []);
});

test("polyline / area 字符串可直接给 SVG", () => {
  const pts = normalizeSeries([10, 20], 40, 20, 2);
  assert.equal(toPolyline(pts), "2,18 38,2");
  assert.equal(toAreaPolygon(pts, 20, 2), "2,18 2,18 38,2 38,18");
});
