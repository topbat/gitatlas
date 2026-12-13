import assert from "node:assert/strict";
import { test } from "node:test";

import type { DocsData } from "@gitatlas/shared";

import {
  docsModeAvailability,
  eventSummary,
  fmtMaybe,
  fmtMaybeConfidence,
  fmtMaybeInt,
  fmtMaybePct,
  fmtMaybeTime,
  normalizeEnvelope,
  normalizeRepoHeader,
  parseDiagramIr,
  parseTab,
  shortSha,
  splitDocSegments,
  tabHref,
} from "./dossier";

/* ------------------------------ parseTab ------------------------------ */

test("parseTab：合法值原样返回", () => {
  assert.equal(parseTab("overview"), "overview");
  assert.equal(parseTab("arch"), "arch");
  assert.equal(parseTab("learn"), "learn");
});

test("parseTab：非法值 / 缺失 / 数组首项非法都回落 overview", () => {
  assert.equal(parseTab("nope"), "overview");
  assert.equal(parseTab(""), "overview");
  assert.equal(parseTab(undefined), "overview");
  assert.equal(parseTab(["run", "arch"]), "run");
  assert.equal(parseTab(["bad", "run"]), "overview");
  assert.equal(parseTab("ARCH"), "overview");
});

test("tabHref：owner/repo 编码，tab 写进 query", () => {
  assert.equal(tabHref("vercel", "next.js", "arch"), "/repo/vercel/next.js?tab=arch");
  assert.equal(tabHref("a b", "c/d", "overview"), "/repo/a%20b/c%2Fd?tab=overview");
});

/* ------------------------------ normalizeEnvelope ------------------------------ */

test("normalizeEnvelope：null / 非对象 → empty + 空 notes + asOf 空串", () => {
  const env = normalizeEnvelope(null, "arch");
  assert.equal(env.tab, "arch");
  assert.equal(env.state, "empty");
  assert.equal(env.data, null);
  assert.deepEqual(env.notes, []);
  assert.equal(env.asOf, "");
});

test("normalizeEnvelope：缺 data / notes 容错", () => {
  const env = normalizeEnvelope({ tab: "run", asOf: "2026-12-13T10:00:00.000Z" }, "run");
  assert.equal(env.state, "empty");
  assert.deepEqual(env.notes, []);
  assert.equal(env.data, null);
  assert.equal(env.asOf, "2026-12-13T10:00:00.000Z");
});

test("normalizeEnvelope：未知 state 按是否有 data 降级", () => {
  const withData = normalizeEnvelope({ state: "weird", data: { x: 1 } }, "eco");
  assert.equal(withData.state, "partial");
  const noData = normalizeEnvelope({ state: "weird", data: null }, "eco");
  assert.equal(noData.state, "empty");
});

test("normalizeEnvelope：ready 却没有 data 视为 empty", () => {
  const env = normalizeEnvelope({ state: "ready", data: null, notes: ["生成中断"] }, "docs");
  assert.equal(env.state, "empty");
  assert.deepEqual(env.notes, ["生成中断"]);
});

test("normalizeEnvelope：notes 过滤非字符串与空串；tab 以请求为准", () => {
  const env = normalizeEnvelope(
    { tab: "docs", state: "partial", notes: ["缺译文", "", 3, null, "  "], data: { a: 1 } },
    "learn",
  );
  assert.equal(env.tab, "learn");
  assert.deepEqual(env.notes, ["缺译文"]);
  assert.equal(env.state, "partial");
});

/* ------------------------------ 格式化 ------------------------------ */

test("格式化：null / 空串 →「—」，不补 0", () => {
  assert.equal(fmtMaybe(null), "—");
  assert.equal(fmtMaybe(undefined), "—");
  assert.equal(fmtMaybe(""), "—");
  assert.equal(fmtMaybeInt(null), "—");
  assert.equal(fmtMaybePct(null), "—");
  assert.equal(fmtMaybeTime(null), "—");
  assert.equal(fmtMaybeConfidence(null), "—");
  assert.equal(shortSha(null), "—");
});

test("格式化：数值保留真实 0 与单位", () => {
  assert.equal(fmtMaybe(0), "0");
  assert.equal(fmtMaybeInt(0), "0");
  assert.equal(fmtMaybeInt(1234), "1,234");
  assert.equal(fmtMaybePct(93.42), "93.4%");
  assert.equal(fmtMaybePct(87.44, 0), "87%");
  assert.equal(fmtMaybeConfidence(0.934), "0.93");
  assert.equal(shortSha("abcdef1234567"), "abcdef1");
});

test("格式化：时间按 UTC 切片到分钟", () => {
  assert.equal(fmtMaybeTime("2026-12-13T10:05:50.000Z"), "2026-12-13 10:05");
});

/* ------------------------------ 文档三态 ------------------------------ */

function docsWith(blocks: DocsData["blocks"], ratio: number | null = null): DocsData {
  return { path: "README.md", commitSha: "abc1234", blocks, translatedRatio: ratio, note: "" };
}

test("docsModeAvailability：无译文时禁用译文/双语并给出 M3 说明", () => {
  const avail = docsModeAvailability(
    docsWith([{ index: 0, heading: null, sourceText: "hello", translated: null, translationStatus: "none" }]),
  );
  assert.equal(avail.source, true);
  assert.equal(avail.translated, false);
  assert.equal(avail.bilingual, false);
  assert.equal(avail.reason, "该仓库暂无中文译文（翻译任务尚未运行）");
});

test("docsModeAvailability：任意块有非空译文即启用；null 文档保持原文可用", () => {
  const avail = docsModeAvailability(
    docsWith([
      { index: 0, heading: null, sourceText: "a", translated: null, translationStatus: "none" },
      { index: 1, heading: null, sourceText: "b", translated: "乙", translationStatus: "ok" },
    ]),
  );
  assert.equal(avail.translated, true);
  assert.equal(avail.bilingual, true);
  assert.equal(avail.reason, null);

  const empty = docsModeAvailability(null);
  assert.equal(empty.source, true);
  assert.equal(empty.translated, false);
  assert.equal(empty.reason, "该仓库暂无中文译文（翻译任务尚未运行）");
});

test("docsModeAvailability：空白译文不算翻译", () => {
  const avail = docsModeAvailability(
    docsWith([{ index: 0, heading: null, sourceText: "a", translated: "   ", translationStatus: "partial" }]),
  );
  assert.equal(avail.translated, false);
});

/* ------------------------------ 文档分段 ------------------------------ */

test("splitDocSegments：代码围栏原样切出，不丢内容", () => {
  const segs = splitDocSegments("# 标题\n说明\n```bash\nnpm i\n```\n结尾");
  assert.deepEqual(
    segs.map((s) => [s.kind, s.text]),
    [
      ["text", "# 标题\n说明"],
      ["code", "npm i"],
      ["text", "结尾"],
    ],
  );
  assert.equal(segs[1].lang, "bash");
});

test("splitDocSegments：未闭合围栏按代码段处理", () => {
  const segs = splitDocSegments("前\n```ts\nconst a = 1;");
  assert.equal(segs.length, 2);
  assert.equal(segs[1].kind, "code");
  assert.equal(segs[1].text, "const a = 1;");
});

/* ------------------------------ 仓库页头 ------------------------------ */

test("normalizeRepoHeader：缺 contributorsCount 时是 null 而不是 0", () => {
  const header = normalizeRepoHeader({ fullName: "o/r", stars: 0, forks: 3, openIssues: 1 }, "o", "r");
  assert.ok(header);
  assert.equal(header.stars, 0);
  assert.equal(header.contributorsCount, null);
  assert.equal(header.runbookRating, null);
  assert.equal(header.language, null);
  assert.deepEqual(header.topics, []);
});

test("normalizeRepoHeader：读取嵌套 scores / 1 起评分 / tier 大小写", () => {
  const header = normalizeRepoHeader(
    {
      fullName: "o/r",
      stars: 12,
      tier: "b",
      primaryLanguage: "TypeScript",
      topics: ["cli", 4, ""],
      scores: { health: { overall: 91 }, learn: 78 },
      confidence: 87,
      runbookRating: "d",
    },
    "o",
    "r",
  );
  assert.ok(header);
  assert.equal(header.tier, "B");
  assert.equal(header.health, 91);
  assert.equal(header.learn, 78);
  assert.equal(header.confidence, 0.87);
  assert.equal(header.runbookRating, "D");
  assert.deepEqual(header.topics, ["cli"]);
});

test("normalizeRepoHeader：缺 asOf 时回落到日指标序列最后一天，而不是当前时间", () => {
  const withSeries = normalizeRepoHeader(
    {
      fullName: "o/r",
      series: [
        { dt: "2026-12-01", stars: 10 },
        { dt: "2026-12-13", stars: 20 },
      ],
    },
    "o",
    "r",
  );
  assert.equal(withSeries?.asOf, "2026-12-13");

  const explicit = normalizeRepoHeader(
    { fullName: "o/r", asOf: "2026-12-12T08:00:00Z", series: [{ dt: "2026-12-13" }] },
    "o",
    "r",
  );
  assert.equal(explicit?.asOf, "2026-12-12T08:00:00Z");

  const none = normalizeRepoHeader({ fullName: "o/r", series: [{ stars: 1 }] }, "o", "r");
  assert.equal(none?.asOf, null);
});

test("normalizeRepoHeader：非法 tier / 形状不对 → null 或空字段", () => {
  const header = normalizeRepoHeader({ fullName: "o/r", tier: "Z" }, "o", "r");
  assert.ok(header);
  assert.equal(header.tier, null);
  assert.equal(normalizeRepoHeader(null, "o", "r"), null);
  assert.equal(normalizeRepoHeader({}, "o", "r"), null);
  assert.equal(normalizeRepoHeader("oops", "o", "r"), null);
});

test("normalizeRepoHeader：fullName 缺失时用 URL 参数还原", () => {
  const header = normalizeRepoHeader({ id: 1 }, "owner", "repo");
  assert.ok(header);
  assert.equal(header.fullName, "owner/repo");
  assert.equal(header.owner, "owner");
  assert.equal(header.name, "repo");
});

/* ------------------------------ 图 IR ------------------------------ */

test("parseDiagramIr：未知形状 → null；端点缺失的连线被丢弃", () => {
  assert.equal(parseDiagramIr(null), null);
  assert.equal(parseDiagramIr({ nodes: [] }), null);
  assert.equal(parseDiagramIr({ nodes: "x" }), null);

  const ir = parseDiagramIr({
    nodes: [
      { id: "a", label: "A", layer: "entry" },
      { id: "b", label: "B" },
    ],
    edges: [
      { src: "a", dst: "b", type: "import", evidence: { file: "src/a.ts", line: 12 } },
      { src: "a", dst: "ghost", type: "call" },
    ],
  });
  assert.ok(ir);
  assert.equal(ir.nodes.length, 2);
  assert.equal(ir.nodes[1].layer, "other");
  assert.deepEqual(ir.edges, [
    { src: "a", dst: "b", type: "import", evidence: "src/a.ts:12" },
  ]);
});

/* ------------------------------ 事件摘要 ------------------------------ */

test("eventSummary：常见键回退，缺失 → null", () => {
  assert.equal(eventSummary({ title: "v1.2.0" }), "v1.2.0");
  assert.equal(eventSummary({ message: "fix bug" }), "fix bug");
  assert.equal(eventSummary({}), null);
  assert.equal(eventSummary(null), null);
});
