/** 管线测试：红线、术语 lint、重试、增量——全部注入模型替身，不发真实网络请求。 */
import { describe, expect, it } from "vitest";
import { extractCodeBlocks, metaOf, splitBlocks } from "./parse.js";
import {
  GOOD_PAIRS,
  INC_PAIRS,
  README_SAMPLE,
  lockedTerms,
  makeMapFn,
} from "./testing.js";
import { mergeTranslation, translateBlocks, type TranslateFn, type TranslateOptions } from "./pipeline.js";

const identityFn = makeMapFn([]); // 全部透传 = 逐字节还原

function pairsWith(pairs: Array<[string, string]>, from: string, to: string): Array<[string, string]> {
  return pairs.map(([en, zh]) => [en, zh.includes(from) ? zh.replace(from, to) : zh] as [string, string]);
}

describe("translateBlocks 红线（docs/I18N.md §5）", () => {
  it("README 样例：代码块逐字节一致（100% 红线）、行内 code 回填、链接计数不变", async () => {
    const { blocks } = splitBlocks(README_SAMPLE);
    const run = await translateBlocks(blocks, {
      translateFn: makeMapFn(GOOD_PAIRS),
      lockedTerms: lockedTerms(),
    });
    const merged = mergeTranslation(README_SAMPLE, blocks, run.translations);

    // 代码块逐字节一致
    expect(extractCodeBlocks(merged)).toEqual(extractCodeBlocks(README_SAMPLE));
    expect(merged).toContain("npm install -g sample\nsample init --force");
    // 行内 code 逐字节不变（占位回填）
    expect(merged).toContain("`pnpm add sample`");
    expect(merged).toContain("`sample init`");
    // 链接/锚点计数一致 + URL 回填
    expect((merged.match(/\]\(/g) ?? []).length).toBe((README_SAMPLE.match(/\]\(/g) ?? []).length);
    expect(merged).toContain("[插件注册表](https://example.com/docs)");
    expect(merged).toContain("[文档](https://example.com/guide)");
    // 全部 ok 且质量全绿
    expect(run.translations.every((t) => t.status === "ok")).toBe(true);
    expect(
      run.translations.every(
        (t) => t.quality?.codeIntact === true && t.quality.anchorPreserved === true && t.quality.termViolations === 0,
      ),
    ).toBe(true);
  });

  it("identity 译文：占位保护下应逐字节还原原文", async () => {
    const { blocks } = splitBlocks(README_SAMPLE);
    const run = await translateBlocks(blocks, { translateFn: identityFn });
    expect(mergeTranslation(README_SAMPLE, blocks, run.translations)).toBe(README_SAMPLE);
  });

  it("代码块出现于任何位置都不送模型（meta.segments 不含代码字节）", async () => {
    const { blocks } = splitBlocks(README_SAMPLE);
    for (const block of blocks) {
      for (const seg of metaOf(block).segments) {
        expect(seg.text).not.toContain("npm install");
      }
    }
  });
});

describe("术语 lint（docs/I18N.md §5）", () => {
  it("locked 术语按审定译法译出 → violations=0", async () => {
    const { blocks } = splitBlocks(README_SAMPLE);
    const run = await translateBlocks(blocks, {
      translateFn: makeMapFn(GOOD_PAIRS),
      lockedTerms: lockedTerms(),
    });
    expect(run.translations.every((t) => (t.quality?.termViolations ?? 0) === 0)).toBe(true);
  });

  it("locked 术语错译 → 重试 1 次后 partial、violations 进 quality、合并显原文", async () => {
    const { blocks } = splitBlocks(README_SAMPLE);
    const badPairs = pairsWith(GOOD_PAIRS, "插件注册表", "插件中心");
    const run = await translateBlocks(blocks, {
      translateFn: makeMapFn(badPairs),
      lockedTerms: lockedTerms(),
    });
    const failed = run.translations.find((t) => t.status === "partial");
    expect(failed).toBeDefined();
    expect(failed?.quality?.termViolations).toBeGreaterThan(0);
    expect(run.calls).toBe(blocks.length + 1); // 失败块恰好多调 1 次（重试 1 次）

    const merged = mergeTranslation(README_SAMPLE, blocks, run.translations);
    expect(merged).toContain("A tool for [plugin registry](https://example.com/docs) integration."); // partial 显原文
    expect(merged).toContain("## 快速开始"); // 通过块正常写回
  });
});

describe("占位符丢失", () => {
  it("模型吞掉 «Tn» → 代码完整性判 false、重试后 partial、原文兜底", async () => {
    const { blocks } = splitBlocks(README_SAMPLE);
    const pairs = pairsWith(GOOD_PAIRS, "使用 «T0» 安装并运行 «T1»。", "安装并运行。");
    const run = await translateBlocks(blocks, { translateFn: makeMapFn(pairs) });
    const failed = run.translations.find((t) => t.status === "partial");
    expect(failed).toBeDefined();
    expect(failed?.quality?.codeIntact).toBe(false); // I18N §5：行内 code 属于代码完整性红线
    const merged = mergeTranslation(README_SAMPLE, blocks, run.translations);
    expect(merged).toContain("Install with `pnpm add sample` and run `sample init`.");
  });
});

describe("增量重译（docs/I18N.md §4）", () => {
  it("同文档改一段 → 只重译该块（调用次数断言），其余复用", async () => {
    const v1 = ["# Inc Doc", "", "## Alpha", "", "Alpha content one.", "", "## Beta", "", "Beta content two.", ""].join("\n");
    const v2 = v1.replace("Alpha content one.", "Alpha content edited.");

    const first = await translateBlocks(splitBlocks(v1).blocks, { translateFn: makeMapFn(INC_PAIRS) });
    expect(first.calls).toBe(3); // 三个块全部翻译

    let calls = 0;
    const base = makeMapFn(INC_PAIRS);
    const counting: TranslateFn = async (req) => {
      calls += 1;
      return base(req);
    };
    const blocks2 = splitBlocks(v2).blocks;
    const second = await translateBlocks(blocks2, { translateFn: counting, previous: first.translations });
    expect(calls).toBe(1); // 只有变更块重新调模型
    expect(second.translations).toHaveLength(3);

    const merged = mergeTranslation(v2, blocks2, second.translations);
    expect(merged).toContain("# 增量文档"); // 未变更块复用旧译文
    expect(merged).toContain("甲区内容已修改。"); // 变更块新译文
    expect(merged).toContain("乙区内容二。"); // 未变更块复用旧译文
    expect(merged).not.toContain("Alpha content");
  });

  it("incremental 选项缺省时全量重译", async () => {
    const v1 = ["# Inc Doc", "", "## Alpha", "", "Alpha content one.", "", "## Beta", "", "Beta content two.", ""].join("\n");
    const first = await translateBlocks(splitBlocks(v1).blocks, { translateFn: makeMapFn(INC_PAIRS) });
    let calls = 0;
    const base = makeMapFn(INC_PAIRS);
    const counting: TranslateFn = async (req) => {
      calls += 1;
      return base(req);
    };
    const opts: TranslateOptions = { translateFn: counting };
    await translateBlocks(splitBlocks(v1).blocks, opts);
    expect(calls).toBe(first.calls);
  });
});
