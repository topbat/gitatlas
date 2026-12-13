import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boardHref,
  facetValues,
  filterRankingItems,
  isRankingBoard,
  normalizeRankingResponse,
  parseBoardFilters,
  sortByRankScore,
  toggleConfHref,
  toggleFilterHref,
  type RankingItem,
} from "./ranking";

function item(over: Partial<RankingItem> & { fullName: string }): RankingItem {
  return {
    repoId: 1,
    description: null,
    primaryLanguage: "Python",
    archived: false,
    tier: "A",
    stars: 1000,
    forks: 100,
    openIssues: 10,
    starsDelta7d: 100,
    starsDelta30d: 300,
    growth7d: 0.1,
    shrunk7d: 1,
    confidence: 0.9,
    rankScore: 1,
    healthScore: 80,
    learnScore: 80,
    runGrade: "B",
    categories: ["agent"],
    series: [],
    why: [],
    ...over,
  };
}

test("isRankingBoard：只接受六个契约榜单", () => {
  assert.equal(isRankingBoard("trending_d7"), true);
  assert.equal(isRankingBoard("most_used"), true);
  assert.equal(isRankingBoard("trending_d8"), false);
  assert.equal(isRankingBoard(undefined), false);
});

test("parseBoardFilters：lang / category / conf，兼容旧 cat", () => {
  assert.deepEqual(parseBoardFilters({}), { lang: null, category: null, conf: false });
  assert.deepEqual(parseBoardFilters({ lang: " Go ", category: "agent", conf: "1" }), {
    lang: "Go",
    category: "agent",
    conf: true,
  });
  assert.deepEqual(parseBoardFilters({ cat: "llm", conf: "0" }), {
    lang: null,
    category: "llm",
    conf: false,
  });
  assert.equal(parseBoardFilters({ conf: "true" }).conf, true);
  assert.equal(parseBoardFilters({ lang: "  " }).lang, null);
  assert.equal(parseBoardFilters({ lang: ["Rust", "Go"] }).lang, "Rust");
});

test("filterRankingItems：语言/分类大小写不敏感，conf 只保留 C≥0.8", () => {
  const items = [
    item({ fullName: "a/one", primaryLanguage: "Python", categories: ["agent"], confidence: 0.9 }),
    item({ fullName: "b/two", primaryLanguage: "Go", categories: ["llm"], confidence: 0.5 }),
    item({ fullName: "c/three", primaryLanguage: "Python", categories: ["agent", "llm"], confidence: null }),
  ];
  const names = (xs: RankingItem[]) => xs.map((x) => x.fullName);

  assert.deepEqual(names(filterRankingItems(items, { lang: null, category: null, conf: false })), [
    "a/one",
    "b/two",
    "c/three",
  ]);
  assert.deepEqual(names(filterRankingItems(items, { lang: "python", category: null, conf: false })), [
    "a/one",
    "c/three",
  ]);
  assert.deepEqual(names(filterRankingItems(items, { lang: null, category: "AGENT", conf: false })), [
    "a/one",
    "c/three",
  ]);
  assert.deepEqual(names(filterRankingItems(items, { lang: null, category: null, conf: true })), ["a/one"]);
  assert.deepEqual(names(filterRankingItems(items, { lang: "python", category: null, conf: true })), ["a/one"]);
});

test("boardHref / toggle：只保留非默认参数，顺序稳定", () => {
  assert.equal(boardHref("new"), "/trending/new");
  assert.equal(
    boardHref("trending_d7", { lang: "Go", category: "agent", conf: true }),
    "/trending/trending_d7?lang=Go&category=agent&conf=1",
  );
  const filters = { lang: "Go", category: null, conf: false };
  assert.equal(toggleFilterHref("trending_d7", filters, "lang", "Go"), "/trending/trending_d7");
  assert.equal(toggleFilterHref("trending_d7", filters, "lang", "Rust"), "/trending/trending_d7?lang=Rust");
  assert.equal(toggleConfHref("trending_d7", filters), "/trending/trending_d7?lang=Go&conf=1");
});

test("normalizeRankingResponse：兼容 legacy 形状 + snake_case", () => {
  const raw = {
    board: "trending_d7",
    as_of: "2026-12-13T14:00:00.000Z",
    items: [
      {
        id: 7,
        full_name: "vllm-project/vllm",
        description: "推理引擎",
        primary_language: "Python",
        stars: 98700,
        forks: 13200,
        open_issues: 1280,
        stars_delta_7d: 6900,
        growth_7d: 0.075,
        confidence: 0.93,
        rank_score: 12.3,
        health_score: 95,
        learn_score: 87,
        run: "A",
        cats: ["llm"],
        spark: [
          { dt: "2026-12-06", stars: 97000 },
          { dt: "2026-12-13", stars: 98700 },
        ],
        why: [{ k: "7 日增长", v: "+6.9k（+7.5%）", pct: 98 }],
      },
    ],
  };
  const parsed = normalizeRankingResponse(raw, "trending_d7");
  assert.ok(parsed);
  assert.equal(parsed.asOf, "2026-12-13T14:00:00.000Z");
  assert.equal(parsed.items.length, 1);
  const it = parsed.items[0];
  assert.equal(it.fullName, "vllm-project/vllm");
  assert.equal(it.starsDelta7d, 6900);
  assert.equal(it.growth7d, 0.075);
  assert.equal(it.confidence, 0.93);
  assert.equal(it.runGrade, "A");
  assert.deepEqual(it.categories, ["llm"]);
  assert.equal(it.series.length, 2);
  assert.equal(it.why[0].label, "7 日增长");
  assert.equal(it.why[0].percentile, 98);
});

test("normalizeRankingResponse：不可用形状返回 null，缺失字段保持 null", () => {
  assert.equal(normalizeRankingResponse(null, "new"), null);
  // 200 + 空数组是「该榜没有合格项目」的合法结果，不是接口故障
  const empty = normalizeRankingResponse({ items: [] }, "new");
  assert.ok(empty);
  assert.deepEqual(empty!.items, []);
  assert.equal(normalizeRankingResponse({ items: [{ stars: 1 }] }, "new"), null);

  // 旧版 /v1/rankings 只有仓库行（无 series / why / 增量 / 可信度）→ 视为接口未就绪
  assert.equal(
    normalizeRankingResponse({ items: [{ fullName: "x/y", stars: 10 }] }, "new"),
    null,
  );

  // 只要有一个 M1 指标就正常解析，其余缺失字段仍保持 null
  const parsed = normalizeRankingResponse(
    { items: [{ fullName: "x/y", stars: 10, confidence: 0.5 }] },
    "new",
  );
  assert.ok(parsed);
  assert.equal(parsed.items[0].starsDelta7d, null);
  assert.equal(parsed.items[0].confidence, 0.5);
  assert.equal(parsed.items[0].runGrade, null);
  assert.deepEqual(parsed.items[0].series, []);
});

test("sortByRankScore：缺失排序分排最后，不参与假排序", () => {
  const items = [
    item({ fullName: "a", rankScore: 1 }),
    item({ fullName: "b", rankScore: null }),
    item({ fullName: "c", rankScore: 3 }),
  ];
  assert.deepEqual(sortByRankScore(items).map((x) => x.fullName), ["c", "a", "b"]);
});

test("facetValues：语言/分类按出现次数降序", () => {
  const items = [
    item({ fullName: "a", primaryLanguage: "Python", categories: ["agent", "llm"] }),
    item({ fullName: "b", primaryLanguage: "Python", categories: ["agent"] }),
    item({ fullName: "c", primaryLanguage: "Go", categories: ["infra"] }),
  ];
  assert.deepEqual(facetValues(items), {
    languages: ["Python", "Go"],
    categories: ["agent", "infra", "llm"],
  });
});

test("normalizeRankingResponse��200 + ��������Ч��live ���������䵽��ʾ����", () => {
  /*
   * most_used ���ڲ��� dependents/��������ʱ���кϷ��� 0 ��������ʱ����������ʾģʽ��
   * ���ûῴ����ٵ� huggingface/transformers ���а��ϡ�
   */
  const parsed = normalizeRankingResponse(
    { board: "most_used", asOf: "2026-12-13T00:00:00.000Z", source: "live", items: [] },
    "most_used",
  );
  assert.ok(parsed);
  assert.equal(parsed!.source, "live");
  assert.deepEqual(parsed!.items, []);
});

test("normalizeRankingResponse����� scoring ͸����ֻ�ڱ�ʧȥʱ�Ż���", () => {
  const fresh = normalizeRankingResponse(
    {
      board: "trending_d7",
      asOf: "2026-12-13T00:00:00.000Z",
      source: "live",
      scoring: { version: "rank/v1", k: 500, alpha: 0.6, formula: "custom-formula" },
      items: [item({ fullName: "a" })],
    },
    "trending_d7",
  );
  assert.ok(fresh);
  assert.equal(fresh!.scoring?.formula, "custom-formula");

  const legacy = normalizeRankingResponse(
    { board: "trending_d7", items: [item({ fullName: "a" })] },
    "trending_d7",
  );
  assert.ok(legacy);
  assert.ok((legacy!.scoring?.formula ?? "").length > 0);
});
