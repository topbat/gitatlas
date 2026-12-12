/**
 * 演示数据种子：让 Web/API 在没有真实采集数据时也能跑通（E2E/评审用）。
 * 真实数据由 services/collector 入库，本脚本不覆盖已有数据。
 */
import { createHash } from "node:crypto";
import { createTestDb, repos, terms, diagramIr, deepDiveReports, deepDiveChapters, chunks, skills, collections, notes } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import { buildIndex } from "@gitatlas/rag-worker";
import { DEMO_FILES } from "./demo-files.js";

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

  // ---- Skill / MCP 目录（PRD D8，10 条真实条目，install_cmd 为真实安装方式） ----
  const DEMO_SKILLS: Array<typeof skills.$inferInsert> = [
    { slug: "anthropics-skills", name: "Anthropic Skills", kind: "skill", sourceRepo: "anthropics/skills", installCmd: "git clone https://github.com/anthropics/skills ~/.claude/skills/anthropics", summary: "Anthropic 官方技能库：docx/pptx/pdf/xlsx 文档处理与 artifacts 构建等", securityRating: "reviewed", stars: 32000 },
    { slug: "mcp-reference-servers", name: "MCP Reference Servers", kind: "mcp", sourceRepo: "modelcontextprotocol/servers", installCmd: "npx -y @modelcontextprotocol/server-filesystem ~/data", summary: "MCP 官方参考服务端集合（filesystem/git/fetch 等），协议实现范本", securityRating: "verified", stars: 45000 },
    { slug: "awesome-mcp-servers", name: "Awesome MCP Servers", kind: "mcp", sourceRepo: "punkpeye/awesome-mcp-servers", installCmd: null, summary: "社区 MCP 服务端目录（收录 2000+），安装前请自行安全评级", securityRating: "unrated", stars: 35000 },
    { slug: "openai-plugins", name: "OpenAI Plugins（历史存档）", kind: "skill", sourceRepo: "openai/plugins", installCmd: null, summary: "ChatGPT 插件清单存档：插件协议已退役，仅供协议研究", securityRating: "unrated", stars: 12000 },
    { slug: "github-mcp-server", name: "GitHub MCP Server", kind: "mcp", sourceRepo: "github/github-mcp-server", installCmd: "docker run -e GITHUB_PERSONAL_ACCESS_TOKEN ghcr.io/github/github-mcp-server", summary: "GitHub 官方 MCP：issues/PR/仓库读写与 CI 状态查询", securityRating: "reviewed", stars: 16000 },
    { slug: "playwright-mcp", name: "Playwright MCP", kind: "mcp", sourceRepo: "microsoft/playwright-mcp", installCmd: "npx @playwright/mcp@latest", summary: "微软官方：用 Playwright 可访问性快照驱动浏览器自动化", securityRating: "verified", stars: 13000 },
    { slug: "nvidia-skillspector", name: "NVIDIA SkillSpector", kind: "skill", sourceRepo: "NVIDIA/SkillSpector", installCmd: "pip install skillspector && skillspector scan ./skills", summary: "NVIDIA 技能安全扫描器：静态分析 SKILL.md 与工具权限，输出风险评级", securityRating: "verified", stars: 2400 },
    { slug: "huggingface-skills", name: "Hugging Face Skills", kind: "skill", sourceRepo: "huggingface/skills", installCmd: "npx skills add huggingface/skills", summary: "HF 官方技能：datasets/transformers/gradio 用法与模型卡撰写", securityRating: "reviewed", stars: 1200 },
    { slug: "minimax-skills", name: "MiniMax Skills", kind: "skill", sourceRepo: "MiniMax-AI/skills", installCmd: "npx skills add MiniMax-AI/skills", summary: "MiniMax 开源技能集：长文档处理、视频理解与多模态工作流", securityRating: "reviewed", stars: 900 },
    { slug: "mcp-inspector", name: "MCP Inspector", kind: "mcp", sourceRepo: "modelcontextprotocol/inspector", installCmd: "npx @modelcontextprotocol/inspector", summary: "MCP 官方调试器：可视化检查 server 的 tools/resources/prompts", securityRating: "verified", stars: 2800 },
  ];
  await db.insert(skills).values(DEMO_SKILLS).onConflictDoNothing();

  // ---- demo repo 的 RAG 索引：vllm 三行 chunks（含 PagedAttention 内容，供 ask 演示） ----
  const codexId = idBySlug.get("openai/codex");
  if (vllmId) {
    const sha = "a1b2c3d4e5f60718";
    const indexed = await buildIndex(DEMO_FILES);
    await db
      .insert(chunks)
      .values(
        indexed.map((c) => ({
          repoId: vllmId,
          commitSha: sha,
          path: c.path,
          lang: c.lang,
          symbolPath: null,
          startLine: c.startLine,
          endLine: c.endLine,
          content: c.content,
          vec: c.vec,
          contentHash: createHash("md5").update(c.content).digest("hex"),
        })),
      )
      .onConflictDoNothing();
  }

  // ---- 第二个用户（demo-user）的收藏 / 笔记样例 ----
  if (vllmId && codexId) {
    await db
      .insert(collections)
      .values([
        { userId: "demo-user", repoId: vllmId, status: "learning" },
        { userId: "demo-user", repoId: codexId, status: "wish" },
      ])
      .onConflictDoNothing();
    const existingNotes = await db.select({ id: notes.id }).from(notes).limit(1);
    if (existingNotes.length === 0) {
      await db.insert(notes).values([
        {
          userId: "demo-user",
          repoId: vllmId,
          path: "vllm/v1/core/scheduler.py",
          body: "PagedAttention 的 block 分配入口在 Scheduler.schedule，抢占逻辑在其后；先读这里。",
        },
        { userId: "demo-user", repoId: vllmId, body: "对比 SGLang 的 radix cache：分页 vs 前缀树。" },
      ]);
    }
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
