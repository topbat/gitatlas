import { describe, it, expect } from "vitest";
import { createTestDb } from "./index.js";
import { repos, terms, deepDiveReports, deepDiveChapters, diagramIr } from "./schema.js";

describe("schema", () => {
  it("creates tables and inserts round-trip", async () => {
    const { db } = await createTestDb();
    const [repo] = await db
      .insert(repos)
      .values({
        githubId: 1,
        fullName: "vllm-project/vllm",
        primaryLanguage: "Python",
        stars: 98700,
        tier: "A",
        headSha: "abc1234def5678",
      })
      .returning();
    expect(repo.fullName).toBe("vllm-project/vllm");

    const [report] = await db
      .insert(deepDiveReports)
      .values({ repoId: repo.id, sourceCommit: "abc1234def5678", tier: "A" })
      .returning();
    await db.insert(deepDiveChapters).values({
      reportId: report.id,
      chapterId: "A4_abstractions",
      contentHash: "h1",
      confidence: 0.9,
      doc: { title: "核心抽象" },
    });

    const [ir] = await db
      .insert(diagramIr)
      .values({
        repoId: repo.id,
        commitSha: "abc1234def5678",
        diagramType: "module_dep",
        ir: { version: "ir/v1", nodes: [], edges: [], groups: [] },
      })
      .returning();
    expect(ir.diagramType).toBe("module_dep");

    const [term] = await db
      .insert(terms)
      .values({ termEn: "plugin registry", termZh: "插件注册表", status: "locked" })
      .returning();
    expect(term.status).toBe("locked");
  });
});
