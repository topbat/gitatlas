/** 分块与占位保护的单测（不依赖网络）。 */
import { describe, expect, it } from "vitest";
import { blockHash, countAnchors, extractCodeBlocks, metaOf, splitBlocks } from "./parse.js";

const SECTIONED_DOC = [
  "# Title",
  "",
  "intro paragraph",
  "",
  "## One",
  "",
  "one body",
  "",
  "### One-A",
  "",
  "deep body",
  "",
  "## Two",
  "",
  "two body",
  "",
].join("\n");

describe("splitBlocks 分块策略", () => {
  it("按 H2/H3 切块：H1 与前言不切，块序号连续，heading 正确", () => {
    const { blocks } = splitBlocks(SECTIONED_DOC);
    expect(blocks.map((b) => b.heading)).toEqual(["Title", "One", "One-A", "Two"]);
    expect(blocks.map((b) => b.blockIndex)).toEqual([0, 1, 2, 3]);
    const one = metaOf(blocks[1]!);
    expect(one.segments.map((s) => s.text)).toEqual(["## One", "one body"]);
    expect(one.segments.every((s) => s.start >= 0 && s.end <= one.source.length)).toBe(true);
  });

  it("代码块整块透传：进 codeBlocks，不进可译段", () => {
    const doc = [
      "## Setup",
      "",
      "run this:",
      "",
      "```bash",
      "npm install -g sample",
      "sample init --force",
      "```",
      "",
      "done",
      "",
    ].join("\n");
    const { blocks, codeBlocks, anchors } = splitBlocks(doc);
    expect(codeBlocks).toHaveLength(1);
    expect(codeBlocks[0]).toContain("npm install -g sample\nsample init --force");
    const meta = metaOf(blocks[0]!);
    expect(meta.codeBlocks).toEqual(codeBlocks);
    expect(meta.segments.map((s) => s.text)).toEqual(["## Setup", "run this:", "done"]);
    expect(meta.segments.some((s) => s.text.includes("npm install"))).toBe(false);
    expect(anchors).toBe(0);
  });

  it("无 H2/H3 标题则整文档一块；>2000 tok 再按段落切", () => {
    const small = ["para one", "", "para two", ""].join("\n");
    expect(splitBlocks(small).blocks).toHaveLength(1);

    const para = (s: string) => `para ${s}: ${"x".repeat(1100)}`;
    const big = ["a", "b", "c", "d", "e", "f", "g", "h"].map(para).join("\n\n");
    const oversized = splitBlocks(big);
    expect(oversized.blocks.length).toBeGreaterThan(1);
    // 拼回所有块应覆盖全部段落
    const joined = oversized.blocks.map((b) => metaOf(b).source).join("\n\n");
    expect(joined).toBe(big);
  });

  it("行内 code/链接被占位符替换，token 值保留原文字节", () => {
    const doc = "Use `pnpm test` and see [docs](https://x.dev/guide) now.\n";
    const { blocks, anchors } = splitBlocks(doc);
    const meta = metaOf(blocks[0]!);
    expect(meta.segments).toHaveLength(1);
    expect(meta.segments[0]!.text).toBe("Use «T0» and see [docs](«T1») now.");
    expect(meta.tokens.map((t) => t.value)).toEqual(["`pnpm test`", "https://x.dev/guide"]);
    expect(anchors).toBe(1);
    expect(countAnchors(doc)).toBe(1);
  });

  it("frontmatter 整体透传，键值不进任何块", () => {
    const doc = ["---", "title: Keep Me", "layout: doc", "---", "", "# H", "", "Body", ""].join("\n");
    const { blocks } = splitBlocks(doc);
    expect(blocks.map((b) => b.heading)).toEqual(["H"]);
    const all = blocks.flatMap((b) => metaOf(b).segments.map((s) => s.text));
    expect(all.some((s) => s.includes("title:"))).toBe(false);
    expect(all.some((s) => s.includes("Keep Me"))).toBe(false);
  });

  it("块 hash 稳定且逐块敏感：改一段只影响该块 hash", () => {
    const base = ["# H", "", "alpha para", "", "## S", "", "beta para", ""].join("\n");
    const changed = base.replace("beta para", "beta EDITED");
    const a = splitBlocks(base);
    const b = splitBlocks(changed);
    for (const block of a.blocks) expect(block.blockHash).toBe(blockHash(metaOf(block).source));
    expect(a.blocks).toHaveLength(b.blocks.length);
    const diff = a.blocks.filter((x, i) => x.blockHash !== b.blocks[i]!.blockHash);
    expect(diff).toHaveLength(1);
    expect(diff[0]!.heading).toBe("S");
  });
});
