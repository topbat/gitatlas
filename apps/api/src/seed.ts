/**
 * 演示数据种子：让 Web/API 在没有真实采集数据时也能跑通（E2E/评审用）。
 * 真实数据由 services/collector 入库，本脚本不覆盖已有数据。
 */
import { createTestDb, repos, terms, diagramIr, deepDiveReports, deepDiveChapters } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";

const DEMO_REPOS = [
  { githubId: 1, fullName: "vllm-project/vllm", primaryLanguage: "Python", stars: 98700, forks: 13000, tier: "A" as const, licenseSpdx: "Apache-2.0", topics: ["llm", "inference"], headSha: "a1b2c3d4e5f60718" },
  { githubId: 2, fullName: "openai/codex", primaryLanguage: "Rust", stars: 138000, forks: 15000, tier: "A" as const, licenseSpdx: "Apache-2.0", topics: ["agent", "cli"], headSha: "b2c3d4e5f6071829" },
  { githubId: 3, fullName: "deepseek-ai/deepseek-harness", primaryLanguage: "TypeScript", stars: 294000, forks: 21000, tier: "A" as const, licenseSpdx: "MIT", topics: ["agent", "plugin"], headSha: "c3d4e5f60718293a" },
  { githubId: 4, fullName: "modelcontextprotocol/python-sdk", primaryLanguage: "Python", stars: 25100, forks: 3200, tier: "B" as const, licenseSpdx: "MIT", topics: ["mcp", "sdk"], headSha: "d4e5f60718293a4b" },
];

export async function seed(db: Db) {
  const idBySlug = new Map<string, number>();
  for (const r of DEMO_REPOS) {
    const [row] = await db.insert(repos).values(r).onConflictDoNothing().returning();
    if (row) idBySlug.set(r.fullName, row.id);
  }
  await db
    .insert(terms)
    .values([
      { termEn: "plugin registry", termZh: "插件注册表", domain: "agent", status: "locked" },
      { termEn: "paged attention", termZh: "分页注意力", domain: "inference", status: "locked" },
      { termEn: "stateless", termZh: "无状态", domain: "protocol", status: "reviewed" },
    ])
    .onConflictDoNothing();

  const vllmId = idBySlug.get("vllm-project/vllm");
  if (vllmId) {
    const sha = "a1b2c3d4e5f60718";
    const [report] = await db
      .insert(deepDiveReports)
      .values({ repoId: vllmId, sourceCommit: sha, tier: "A", coverageTotal: 24, coverageCovered: 21, status: "partial" })
      .onConflictDoNothing()
      .returning();
    if (report) {
      await db.insert(deepDiveChapters).values([
        {
          reportId: report.id, chapterId: "A3_modules", contentHash: "h-a3", confidence: 0.86,
          status: "final", model: "deepseek-flash", costUsd: 0.012,
          doc: {
            id: "A3_modules", title: "模块划分与边界", status: "final", confidence: 0.86,
            claims: [{
              kind: "boundary", statement: "vllm/core 与 vllm/engine 通过 EngineCore 消息边界隔离",
              evidence: [{ path: "vllm/v1/engine/core.py", lines: [10, 60], commitSha: sha }],
              factOrInference: "fact", confidence: 0.9,
            }],
            figures: [], quiz: [], modelUsage: { model: "deepseek-flash", costUsd: 0.012 },
          },
        },
        {
          reportId: report.id, chapterId: "A4_abstractions", contentHash: "h-a4", confidence: 0.82,
          status: "final", model: "deepseek-flash", costUsd: 0.011,
          doc: {
            id: "A4_abstractions", title: "核心抽象与设计模式", status: "final", confidence: 0.82,
            claims: [{
              kind: "pattern", statement: "AttentionBackend 采用注册表模式按平台选择实现",
              evidence: [{ path: "vllm/attention/registry.py", lines: [1, 40], commitSha: sha }],
              factOrInference: "fact", confidence: 0.88,
            }],
            figures: [], quiz: [], modelUsage: { model: "deepseek-flash", costUsd: 0.011 },
          },
        },
      ]);
    }
    await db
      .insert(diagramIr)
      .values({
        repoId: vllmId, commitSha: sha, diagramType: "module_dep",
        ir: {
          version: "ir/v1", repoId: vllmId, commitSha: sha, diagramType: "module_dep",
          nodes: [
            { id: "mod:entrypoints", kind: "module", layer: "entry", label: "入口层", path: "vllm/entrypoints", confidence: 0.9 },
            { id: "mod:engine", kind: "module", layer: "svc", label: "引擎", path: "vllm/v1/engine", confidence: 0.9 },
            { id: "mod:core", kind: "module", layer: "domain", label: "执行核心", path: "vllm/v1/core", confidence: 0.9 },
            { id: "mod:worker", kind: "module", layer: "infra", label: "Worker", path: "vllm/v1/worker", confidence: 0.9 },
          ],
          edges: [
            { src: "mod:entrypoints", dst: "mod:engine", type: "import", confidence: 0.9, origin: "static" },
            { src: "mod:engine", dst: "mod:core", type: "call", confidence: 0.85, origin: "static" },
            { src: "mod:core", dst: "mod:worker", type: "call", confidence: 0.85, origin: "static" },
          ],
          groups: [],
        },
      })
      .onConflictDoNothing();
  }
  return idBySlug;
}

// 直接运行：使用 PGlite 内存库演示（生产用 DATABASE_URL）
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop()!);
if (isMain) {
  const { db } = await createTestDb();
  const map = await seed(db);
  console.log(`seeded ${map.size} repos (PGlite in-memory demo)`);
}
