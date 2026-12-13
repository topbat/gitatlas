import { test } from "node:test";
import assert from "node:assert/strict";
import { derive7d, normalizeRepoDetail, normalizeSeries, type SeriesPoint } from "./watch-metrics";

/** 造一段从 2026-12-01 开始、每天 +10 star 的序列 */
function risingSeries(days: number): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  const base = Date.parse("2026-12-01T00:00:00.000Z");
  for (let i = 0; i < days; i += 1) {
    out.push({
      dt: new Date(base + i * 86_400_000).toISOString().slice(0, 10),
      stars: 10_000 + i * 10,
    });
  }
  return out;
}

test("normalizeSeries：丢弃缺字段 / 非法日期，并按 dt 升序", () => {
  const series = normalizeSeries([
    { dt: "2026-12-03", stars: 300 },
    { dt: "bad-date", stars: 1 },
    { dt: "2026-12-02" },
    { stars: 5 },
    { dt: "2026-12-01", stars: 100 },
  ]);
  assert.deepEqual(series, [
    { dt: "2026-12-01", stars: 100 },
    { dt: "2026-12-03", stars: 300 },
  ]);
  assert.deepEqual(normalizeSeries(undefined), []);
});

test("derive7d：30 日序列 → 最近 7 天 +70", () => {
  const out = derive7d(risingSeries(30));
  assert.equal(out.delta7d, 70);
  assert.ok(out.growth7d !== null);
  assert.equal(out.growth7d, 70 / 10_220); // 基准点是 2026-12-23（索引 22）的 10220
});

test("derive7d：序列跨不满 7 天 → null（显示「—」，不补 0）", () => {
  assert.deepEqual(derive7d(risingSeries(4)), { delta7d: null, growth7d: null });
  assert.deepEqual(derive7d([]), { delta7d: null, growth7d: null });
  assert.deepEqual(derive7d([{ dt: "2026-12-01", stars: 100 }]), { delta7d: null, growth7d: null });
});

test("derive7d：stars 为 0 时增长率留 null，但增量照样给出", () => {
  const out = derive7d([
    { dt: "2026-12-01", stars: 0 },
    { dt: "2026-12-09", stars: 7 },
  ]);
  assert.equal(out.delta7d, 7);
  assert.equal(out.growth7d, null);
});

test("normalizeRepoDetail：从 scores 读健康 / 可学，序列推算 7 日并标记 derived", () => {
  const view = normalizeRepoDetail({
    id: 1,
    fullName: "vllm-project/vllm",
    description: "high-throughput LLM serving",
    primaryLanguage: "Python",
    stars: 10_290,
    archived: false,
    series: risingSeries(30),
    scores: {
      health: { overall: 92.4, dims: {} },
      learn: { overall: 78.1, dims: {} },
    },
    releases: [],
    why: null,
  });
  assert.ok(view);
  assert.equal(view.fullName, "vllm-project/vllm");
  assert.equal(view.primaryLanguage, "Python");
  assert.equal(view.stars, 10_290);
  assert.equal(view.health, 92.4);
  assert.equal(view.learn, 78.1);
  assert.equal(view.delta7d, 70);
  assert.equal(view.derived, true);
  assert.equal(view.seriesEnd, "2026-12-30");
  assert.equal(view.confidence, null); // 详情端点暂不返回可信度
});

test("normalizeRepoDetail：显式字段优先，不再标记 derived", () => {
  const view = normalizeRepoDetail({
    full_name: "openai/codex",
    stars: 1000,
    starsDelta7d: 120,
    growth7d: 0.12,
    confidence: 0.86,
    scores: { health: { overall: null }, learn: null },
  });
  assert.ok(view);
  assert.equal(view.fullName, "openai/codex");
  assert.equal(view.delta7d, 120);
  assert.equal(view.growth7d, 0.12);
  assert.equal(view.confidence, 0.86);
  assert.equal(view.derived, false);
  assert.equal(view.health, null);
  assert.equal(view.learn, null);
  assert.equal(view.seriesEnd, null);
});

test("normalizeRepoDetail：形状不可用 → null（页面按取数失败处理）", () => {
  assert.equal(normalizeRepoDetail(null), null);
  assert.equal(normalizeRepoDetail("nope"), null);
  assert.equal(normalizeRepoDetail({ stars: 1 }), null);
  assert.equal(normalizeRepoDetail({ fullName: "" }), null);
});
