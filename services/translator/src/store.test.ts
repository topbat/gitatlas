/**
 * 翻译持久化测试（M3）：分块、增量、代码红线、术语违规与幂等。
 * 全部使用 PGlite + 注入的 translate 替身，不发网络请求。
 */

import { describe, expect, it } from "vitest";
import { createTestDb, docBlocks, repos, terms, translations } from "@gitatlas/db";
import type { Term } from "@gitatlas/shared";
import { extractCodeBlocks, metaOf } from "./parse.js";
import { segmentsOf } from "./testing.js";
import type { TranslateFn } from "./pipeline.js";
import {
  blockHashOf,
  collectDocBlocks,
  loadTerms,
  normalizeBlockSource,
  translateRepo,
  upsertTerms,
} from "./store.js";

const COMMIT = "abcdef1234567890";
const REPO_ID = 101;

async function seedRepo(db: Awaited<ReturnType<typeof createTestDb>>["db"]) {
  const [row] = await db
    .insert(repos)
    .values({ githubId: 9_101, fullName: "acme/translator-fixture", stars: 10 })
    .returning();
  return row;
}

/** 把每个可译段包一层【zh】；标题保留 # 标记，避免标题结构校验失败。 */
function wrapZh(segment: string): string {
  const heading = /^(#{1,6}\s+)([\s\S]*)$/.exec(segment);
  if (heading) return `${heading[1]}【zh】${heading[2]}`;
  return `【zh】${segment}`;
}

function makeZhFn(): { fn: TranslateFn; calls: () => number } {
  let calls = 0;
  return {
    calls: () => calls,
    fn: async (req) => {
      calls += 1;
      return {
        content: JSON.stringify({ translations: segmentsOf(req).map(wrapZh) }),
        model: "fake-zh",
      };
    },
  };
}

const DOC = [
  "# Atlas Kit",
  "",
  "Atlas Kit is a tool for [plugin registry](https://example.com/docs) integration.",
  "",
  "## Install",
  "",
  "Install with `pnpm add atlas`.",
  "",
  "- First item",
  "- Second item with `code`",
  "",
  "```bash",
  "npm install atlas",
  "```",
  "",
  "| a | b |",
  "| --- | --- |",
  "| 1 | 2 |",
  "",
  "<div>raw html block</div>",
  "",
  "[ref]: https://example.com/ref",
  "",
].join("\n");

describe("collectDocBlocks：分块与跳过规则", () => {
  it("标题/段落/列表项被切成块，代码块/HTML/表格/链接定义被跳过", () => {
    const blocks = collectDocBlocks([{ path: "README.md", content: DOC, commitSha: COMMIT }], REPO_ID);
    // H1 + 段落 + H2 + 段落 + 2 个列表项
    expect(blocks).toHaveLength(6);
    expect(blocks.map((b) => (b.astMeta as { kind: string }).kind)).toEqual([
      "heading",
      "paragraph",
      "heading",
      "paragraph",
      "list-item",
      "list-item",
    ]);
    expect(blocks.map((b) => b.blockIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    const allSource = blocks.map((b) => (b.astMeta as { source: string }).source).join("\n");
    expect(allSource).not.toContain("npm install atlas");
    expect(allSource).not.toContain("| a | b |");
    expect(allSource).not.toContain("<div>raw html");
    expect(allSource).not.toContain("[ref]:");
    const heading = blocks[0]!;
    expect((heading.astMeta as { headingLevel: number }).headingLevel).toBe(1);
    expect(heading.heading).toBe("Atlas Kit");
    expect((blocks[2]!.astMeta as { headingLevel: number }).headingLevel).toBe(2);
  });

  it("blockHash 为规范化后的 sha256，同语义不同换行风格一致", () => {
    const lf = collectDocBlocks([{ path: "a.md", content: "# A\n\nHello.\n", commitSha: COMMIT }], REPO_ID);
    const crlf = collectDocBlocks([{ path: "a.md", content: "# A\r\n\r\nHello.\r\n", commitSha: COMMIT }], REPO_ID);
    expect(lf[0]!.blockHash).toHaveLength(64);
    expect(lf.map((b) => b.blockHash)).toEqual(crlf.map((b) => b.blockHash));
    expect(normalizeBlockSource("# A  \r\n\r\nHello.  \r\n")).toBe("# A\n\nHello.");
    expect(blockHashOf("# A")).toBe(lf[0]!.blockHash);
  });

  it("同一输入两次结果完全一致（确定性）", () => {
    const files = [{ path: "README.md", content: DOC, commitSha: COMMIT }];
    expect(collectDocBlocks(files, REPO_ID)).toEqual(collectDocBlocks(files, REPO_ID));
  });

  it("空 README 不产生块；代码围栏内的 HTML 不被误当可译段", () => {
    expect(collectDocBlocks([{ path: "README.md", content: "", commitSha: COMMIT }], REPO_ID)).toEqual([]);
    expect(
      collectDocBlocks(
        [{ path: "x.md", content: "```html\n<div>x</div>\n```\n", commitSha: COMMIT }],
        REPO_ID,
      ),
    ).toEqual([]);
  });

  it("列表项内的代码块随块保留（不进 segments，但原文保真）", () => {
    const md = ["- item one", "", "  ```sh", "  echo hi", "  ```", ""].join("\n");
    const blocks = collectDocBlocks([{ path: "list.md", content: md, commitSha: COMMIT }], REPO_ID);
    expect(blocks).toHaveLength(1);
    const meta = metaOf(blocks[0]!);
    expect(meta.codeBlocks).toHaveLength(1);
    expect(meta.segments.every((s) => !s.text.includes("echo hi"))).toBe(true);
  });
});

describe("translateRepo：落库、增量与质量门禁", () => {
  it("首次翻译写 doc_blocks + translations，统计指标正确", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const fake = makeZhFn();

    const summary = await translateRepo({
      db,
      repoId: repo.id,
      commitSha: COMMIT,
      files: [{ path: "README.md", content: DOC, commitSha: COMMIT }],
      translate: fake.fn,
      pipelineVersion: "test/v1",
    });

    expect(summary.blocks).toBe(6);
    expect(summary.translated).toBe(6);
    expect(summary.reused).toBe(0);
    expect(summary.calls).toBe(6);
    expect(summary.codeIntactRate).toBe(1);
    expect(summary.termViolationRate).toBe(0);

    expect(await db.select().from(docBlocks)).toHaveLength(6);
    expect(await db.select().from(translations)).toHaveLength(6);
  });

  it("第二次执行 0 次模型调用，行数不变（增量 + 幂等）", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const first = makeZhFn();
    const second = makeZhFn();
    const files = [{ path: "README.md", content: DOC, commitSha: COMMIT }];

    await translateRepo({ db, repoId: repo.id, commitSha: COMMIT, files, translate: first.fn });
    const summary = await translateRepo({ db, repoId: repo.id, commitSha: COMMIT, files, translate: second.fn });

    expect(summary.calls).toBe(0);
    expect(summary.reused).toBe(6);
    expect(summary.translated).toBe(0);
    expect(second.calls()).toBe(0);
    expect(await db.select().from(docBlocks)).toHaveLength(6);
    expect(await db.select().from(translations)).toHaveLength(6);
  });

  it("只改一段 → 只重译该块，其余复用", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const v1 = ["# Inc Doc", "", "Alpha content one.", "", "## Beta", "", "Beta content two.", ""].join("\n");
    const v2 = v1.replace("Alpha content one.", "Alpha content edited.");
    const first = makeZhFn();
    const second = makeZhFn();

    const s1 = await translateRepo({
      db, repoId: repo.id, commitSha: COMMIT,
      files: [{ path: "inc.md", content: v1, commitSha: COMMIT }], translate: first.fn,
    });
    const s2 = await translateRepo({
      db, repoId: repo.id, commitSha: COMMIT,
      files: [{ path: "inc.md", content: v2, commitSha: COMMIT }], translate: second.fn,
    });

    expect(s1.calls).toBe(4);
    expect(s2.calls).toBe(1);
    expect(s2.reused).toBe(3);
    expect(s2.translated).toBe(1);
    expect(await db.select().from(docBlocks)).toHaveLength(4);
    // translations 是全局块缓存：旧 hash 保留，新 hash 新增
    expect(await db.select().from(translations)).toHaveLength(5);
  });

  it("代码块原文零改动：译文中的代码块与块元数据逐字节一致", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const md = ["- item one", "", "  ```ts", "  const x = 1;", "  ```", ""].join("\n");
    const files = [{ path: "code.md", content: md, commitSha: COMMIT }];

    await translateRepo({
      db, repoId: repo.id, commitSha: COMMIT, files,
      translate: makeZhFn().fn,
    });

    const rows = await db.select().from(docBlocks);
    const translationRows = await db.select().from(translations);
    expect(rows).toHaveLength(1);
    const meta = rows[0]!.astMeta as unknown as { codeBlocks: string[] };
    const text = translationRows[0]!.text;
    expect(meta.codeBlocks).toHaveLength(1);
    expect(text).toContain("【zh】item one");
    expect(extractCodeBlocks(text)).toEqual(meta.codeBlocks);
    expect(text).toContain("const x = 1;");
  });

  it("占位符丢失 → codeIntact=false → 该块 status=partial，通过率下降", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const md = "A tool for [plugin registry](https://example.com/docs).\n";
    let calls = 0;
    const broken: TranslateFn = async (req) => {
      calls += 1;
      const segments = segmentsOf(req);
      // 吞掉 «T0»：链接 URL 无法回填，代码完整性红线必须失败
      return { content: JSON.stringify({ translations: segments.map((s) => s.replace(/«T\d+»/g, "")) }), model: "broken" };
    };

    const summary = await translateRepo({
      db, repoId: repo.id, commitSha: COMMIT,
      files: [{ path: "broken.md", content: md, commitSha: COMMIT }], translate: broken,
    });

    const rows = await db.select().from(translations);
    expect(summary.codeIntactRate).toBe(0);
    expect(rows[0]!.status).toBe("partial");
    expect((rows[0]!.quality as { codeIntact: boolean }).codeIntact).toBe(false);
    expect(calls).toBe(2); // 首次 + 重试 1 次
  });

  it("locked 术语错译 → termViolations 计入、块标 partial", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const md = "Atlas Kit uses [plugin registry](https://example.com) heavily.\n";
    const locked: Term[] = [{ termEn: "plugin registry", termZh: "插件注册表", domain: "general", status: "locked", aliases: [], doNotTranslate: false }];
    const bad: TranslateFn = async (req) => ({
      content: JSON.stringify({
        translations: segmentsOf(req).map((s) => s.replace("plugin registry", "插件中心")),
      }),
      model: "bad-terms",
    });

    const summary = await translateRepo({
      db, repoId: repo.id, commitSha: COMMIT,
      files: [{ path: "term.md", content: md, commitSha: COMMIT }],
      translate: bad,
      terms: locked,
    });

    const rows = await db.select().from(translations);
    expect(summary.termViolationRate).toBe(1);
    expect(rows[0]!.status).toBe("partial");
    expect((rows[0]!.quality as { termViolations: number }).termViolations).toBeGreaterThan(0);
  });

  it("空 README 不写库", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const summary = await translateRepo({
      db, repoId: repo.id, commitSha: COMMIT,
      files: [{ path: "README.md", content: "", commitSha: COMMIT }],
      translate: makeZhFn().fn,
    });
    expect(summary.blocks).toBe(0);
    expect(summary.calls).toBe(0);
    expect(await db.select().from(docBlocks)).toHaveLength(0);
    expect(await db.select().from(translations)).toHaveLength(0);
  });
});

describe("术语库读写", () => {
  it("upsertTerms 幂等：同 term_en+domain 只有一行，状态可升级", async () => {
    const { db } = await createTestDb();
    const term: Term = {
      termEn: "plugin registry", termZh: "插件注册表", domain: "docs",
      status: "machine", aliases: ["registry"], doNotTranslate: false,
    };
    expect(await upsertTerms(db, [term])).toBe(1);
    expect(await upsertTerms(db, [{ ...term, status: "locked", termZh: "插件登记表" }])).toBe(1);

    const rows = await db.select().from(terms);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("locked");
    expect(rows[0]!.termZh).toBe("插件登记表");
    expect(rows[0]!.aliases).toEqual(["registry"]);

    const loaded = await loadTerms(db);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.status).toBe("locked");
  });
});
