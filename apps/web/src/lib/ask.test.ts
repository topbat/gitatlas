import { test } from "node:test";
import assert from "node:assert/strict";
import type { AskCitation } from "@gitatlas/shared";

import {
  citationHref,
  citationLabel,
  describeCitationStats,
  isDegradedCitation,
  normalizeAskResponse,
} from "./ask";

function citation(over: Partial<AskCitation> = {}): AskCitation {
  return { path: "vllm/engine/llm_engine.py", lines: [10, 20], quote: null, verdict: "ok", ...over };
}

test("normalizeAskResponse：完整响应保留后端 citationStats 与 queryId", () => {
  const view = normalizeAskResponse({
    answer: "  调度入口在 llm_engine.py。  ",
    citations: [citation(), citation({ path: "README.md", lines: null, verdict: "degraded" })],
    confidence: 0.82,
    degraded: true,
    attempts: 2,
    citationStats: { total: 2, ok: 1, degraded: 1, invalid: 0 },
    queryId: "q_01HXYZ",
  });
  assert.ok(view);
  assert.equal(view.answer, "调度入口在 llm_engine.py。");
  assert.deepEqual(view.stats, { total: 2, ok: 1, degraded: 1, invalid: 0 });
  assert.equal(view.queryId, "q_01HXYZ");
  assert.equal(view.confidence, 0.82);
  assert.equal(view.degraded, true);
  assert.equal(view.attempts, 2);
});

test("normalizeAskResponse：旧版无 citationStats / attempts / degraded 时按引用重算，不崩", () => {
  const view = normalizeAskResponse({
    answer: "答案",
    citations: [citation(), citation({ verdict: "degraded" }), citation({ verdict: "invalid" })],
    confidence: 0.5,
  });
  assert.ok(view);
  assert.deepEqual(view.stats, { total: 3, ok: 1, degraded: 1, invalid: 1 });
  assert.equal(view.degraded, true); // 有降级 / 丢弃引用，不能装作已证实
  assert.equal(view.attempts, null);
  assert.equal(view.queryId, null); // 旧接口没有 queryId → 可选
});

test("normalizeAskResponse：citationStats 与 citations 对不上时重算，不照抄更大的数字", () => {
  const view = normalizeAskResponse({
    answer: "答案",
    citations: [citation(), citation({ verdict: "degraded" })],
    confidence: 0.9,
    degraded: false,
    attempts: 1,
    citationStats: { total: 9, ok: 8, degraded: 1, invalid: 0 },
    queryId: "q_x",
  });
  assert.ok(view);
  assert.deepEqual(view.stats, { total: 2, ok: 1, degraded: 1, invalid: 0 });
});

test("normalizeAskResponse：过滤非法引用、夹紧置信度；缺 answer 返回 null", () => {
  const view = normalizeAskResponse({
    answer: "答案",
    citations: [
      citation(),
      { path: "", lines: [1, 2], quote: null, verdict: "ok" },
      { path: "a.ts", lines: [1], quote: null, verdict: "ok" },
      { path: "a.ts", lines: [1, 2], quote: null, verdict: "maybe" },
    ],
    confidence: 1.4,
    degraded: false,
    attempts: -1,
  });
  assert.ok(view);
  assert.equal(view.citations.length, 1);
  assert.equal(view.confidence, null);
  assert.equal(view.attempts, null);

  assert.equal(normalizeAskResponse({ citations: [] }), null);
  assert.equal(normalizeAskResponse({ answer: "   " }), null);
  assert.equal(normalizeAskResponse("answer"), null);
});

test("citationHref：行号区间 / 单行 / null 行号降级到文件链接", () => {
  assert.equal(
    citationHref("vllm-project/vllm", citation()),
    "https://github.com/vllm-project/vllm/blob/HEAD/vllm/engine/llm_engine.py#L10-L20",
  );
  assert.equal(
    citationHref("vllm-project/vllm", citation({ lines: [10, 10] })),
    "https://github.com/vllm-project/vllm/blob/HEAD/vllm/engine/llm_engine.py#L10",
  );
  assert.equal(
    citationHref("vllm-project/vllm", citation({ lines: null })),
    "https://github.com/vllm-project/vllm/blob/HEAD/vllm/engine/llm_engine.py",
  );
});

test("citationHref：路径编码与非法仓库名返回 null（不造必然 404 的链接）", () => {
  assert.equal(
    citationHref("openai/codex", citation({ path: "docs/hello world.md", lines: null })),
    "https://github.com/openai/codex/blob/HEAD/docs/hello%20world.md",
  );
  assert.equal(citationHref("not-a-repo", citation()), null);
  assert.equal(citationHref("a/b/c", citation()), null);
  assert.equal(citationHref("a/..", citation()), null);
  assert.equal(citationHref("a/b", citation({ path: "" })), null);
});

test("citationLabel：null 行号显式显示「文件级，未定位到行」", () => {
  assert.equal(citationLabel(citation()), "vllm/engine/llm_engine.py:10-20");
  assert.equal(citationLabel(citation({ lines: [12, 12] })), "vllm/engine/llm_engine.py:12");
  assert.equal(citationLabel(citation({ lines: null })), "vllm/engine/llm_engine.py（文件级，未定位到行）");
});

test("describeCitationStats / isDegradedCitation：统计文案与降级判定", () => {
  assert.equal(
    describeCitationStats({ total: 5, ok: 4, degraded: 1, invalid: 0 }),
    "引用 5 条：4 条核实、1 条降级",
  );
  assert.equal(
    describeCitationStats({ total: 3, ok: 1, degraded: 1, invalid: 1 }),
    "引用 3 条：1 条核实、1 条降级、1 条丢弃",
  );
  assert.equal(describeCitationStats({ total: 0, ok: 0, degraded: 0, invalid: 0 }), "无引用：答案没有给出可核实的代码位置。");

  assert.equal(isDegradedCitation(citation()), false);
  assert.equal(isDegradedCitation(citation({ verdict: "degraded" })), true);
  assert.equal(isDegradedCitation(citation({ verdict: "invalid" })), true);
});
