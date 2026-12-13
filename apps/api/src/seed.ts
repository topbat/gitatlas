/**
 * 演示数据种子：让 Web/API 在没有真实采集数据时也能跑通（E2E/评审用）。
 * 真实数据由 services/collector 入库，本脚本不覆盖已有数据。
 */
import { createHash } from "node:crypto";
import { createTestDb, repos, terms, diagramIr, deepDiveReports, deepDiveChapters, chunks, skills, collections, notes, metricsDaily, repoScores, releases } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import { and, eq } from "drizzle-orm";
import { buildIndex } from "@gitatlas/rag-worker";
import { DEMO_FILES } from "./demo-files.js";
import { seedDossierDemo } from "./seed-dossier.js";
import { seedNotifications } from "./seed-notify.js";

const DEMO_REPOS = [
  { githubId: 1, fullName: "vllm-project/vllm", description: "高吞吐 LLM 推理与服务引擎：PagedAttention + 连续批处理", openIssues: 1180, primaryLanguage: "Python", stars: 98700, forks: 13000, tier: "A" as const, licenseSpdx: "Apache-2.0", topics: ["llm", "inference"], headSha: "a1b2c3d4e5f60718", confidence: 0.93, healthScore: 95, learnScore: 87, categories: ["llm", "infra"], githubCreatedAt: new Date("2023-02-09T00:00:00Z") },
  { githubId: 2, fullName: "openai/codex", description: "终端里的编码 Agent：本地执行 + 工具审批 + MCP 扩展", openIssues: 640, primaryLanguage: "Rust", stars: 138000, forks: 15000, tier: "A" as const, licenseSpdx: "Apache-2.0", topics: ["agent", "cli"], headSha: "b2c3d4e5f6071829", confidence: 0.90, healthScore: 88, learnScore: 82, categories: ["agent", "tool"], githubCreatedAt: new Date("2025-04-16T00:00:00Z") },
  { githubId: 3, fullName: "deepseek-ai/deepseek-harness", description: "可插拔 Agent Harness：插件注册表、工具总线与会话编排", openIssues: 312, primaryLanguage: "TypeScript", stars: 294000, forks: 21000, tier: "A" as const, licenseSpdx: "MIT", topics: ["agent", "plugin"], headSha: "c3d4e5f60718293a", confidence: 0.82, healthScore: 84, learnScore: 78, categories: ["agent", "llm"], githubCreatedAt: new Date("2026-10-02T00:00:00Z") },
  { githubId: 4, fullName: "modelcontextprotocol/python-sdk", description: "MCP 官方 Python SDK：客户端/服务端与传输层实现", openIssues: 96, primaryLanguage: "Python", stars: 25100, forks: 3200, tier: "B" as const, licenseSpdx: "MIT", topics: ["mcp", "sdk"], headSha: "d4e5f60718293a4b", confidence: 0.88, healthScore: 80, learnScore: 74, categories: ["mcp", "infra"], githubCreatedAt: new Date("2024-11-19T00:00:00Z") },
];

/** 演示用指标画像：让榜单在没有真实采集时也有可复算的 1d/7d/30d 窗口。 */
const DEMO_METRICS: Record<string, { d1: number; d7: number; d30: number; commitsPerDay: number }> = {
  "vllm-project/vllm": { d1: 950, d7: 6900, d30: 21500, commitsPerDay: 120 },
  "openai/codex": { d1: 1100, d7: 8600, d30: 26000, commitsPerDay: 80 },
  "deepseek-ai/deepseek-harness": { d1: 1600, d7: 9400, d30: 18700, commitsPerDay: 200 },
  "modelcontextprotocol/python-sdk": { d1: 120, d7: 900, d30: 3600, commitsPerDay: 6 },
};

const DEMO_RELEASES: Record<string, Array<{ tag: string; daysAgo: number; breaking?: boolean; summary: string }>> = {
  "vllm-project/vllm": [
    { tag: "v0.12.0", daysAgo: 2, breaking: true, summary: "默认启用 V1 引擎；调度器接口变更" },
    { tag: "v0.11.2", daysAgo: 9, summary: "修复 torch.load 权重安全公告" },
    { tag: "v0.11.1", daysAgo: 16, summary: "PagedAttention 显存回收修复" },
    { tag: "v0.11.0", daysAgo: 30, summary: "默认 FP8 KV cache" },
    { tag: "v0.10.0", daysAgo: 60, summary: "连续批处理调度优化" },
  ],
  "deepseek-ai/deepseek-harness": [
    { tag: "v0.9.2", daysAgo: 1, summary: "harness 插件 API 稳定" },
    { tag: "v0.9.1", daysAgo: 8, summary: "MCP tool-calling 支持" },
    { tag: "v0.9.0", daysAgo: 20, breaking: true, summary: "registry 注册方式变更" },
  ],
  "openai/codex": [
    { tag: "v0.42.0", daysAgo: 3, summary: "新增 MCP 工具审批流" },
    { tag: "v0.41.0", daysAgo: 25, summary: "沙箱执行性能提升" },
  ],
  "modelcontextprotocol/python-sdk": [
    { tag: "v1.8.0", daysAgo: 5, summary: "stdio transport 修复" },
  ],
};

const HEALTH_WEIGHTS = { activity: 20, response: 15, merge: 15, release: 10, busFactor: 15, backlog: 10, security: 10, community: 5 };
const LEARN_WEIGHTS = { docs: 22, tests: 18, structure: 18, contrib: 12, churn: 10, agentReady: 10, sizeFit: 10 };

/** 演示指标：90 天日快照 + health/learn 台账 + release，让 6 个榜单离线可算。 */
async function seedRankingFacts(db: Db, idBySlug: Map<string, number>) {
  const now = new Date();
  const day = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const weekdayFactor = [0.55, 1.1, 1.2, 1.15, 1.05, 0.9, 0.6];

  const metricRows: Array<typeof metricsDaily.$inferInsert> = [];
  for (const repo of DEMO_REPOS) {
    const id = idBySlug.get(repo.fullName);
    const profile = DEMO_METRICS[repo.fullName];
    if (!id || !profile) continue;

    const starsAt = (daysAgo: number) => {
      if (daysAgo <= 7) return Math.round(repo.stars - (profile.d7 * daysAgo) / 7);
      if (daysAgo <= 30) {
        return Math.round(repo.stars - profile.d7 - ((profile.d30 - profile.d7) * (daysAgo - 7)) / 23);
      }
      return Math.round(repo.stars - profile.d30);
    };

    for (let i = 0; i < 90; i += 1) {
      const d = new Date(now.getTime() - i * 86_400_000);
      metricRows.push({
        repoId: id,
        dt: day(i),
        stars: starsAt(i),
        starsDelta: i === 89 ? null : starsAt(i) - starsAt(i + 1),
        commits: Math.max(0, Math.round(profile.commitsPerDay * weekdayFactor[d.getUTCDay()])),
        releases: 0,
      });
    }
  }
  if (metricRows.length > 0) {
    await db.insert(metricsDaily).values(metricRows).onConflictDoNothing();
  }

  const scoreRows: Array<typeof repoScores.$inferInsert> = [];
  for (const repo of DEMO_REPOS) {
    const id = idBySlug.get(repo.fullName);
    if (!id) continue;
    const health = repo.healthScore;
    const learn = repo.learnScore;
    scoreRows.push({
      repoId: id,
      commitSha: repo.headSha,
      kind: "health",
      dims: {
        activity: health,
        response: health - 3,
        merge: health - 5,
        release: health - 2,
        busFactor: health - 6,
        backlog: health - 4,
        security: health + 2,
        community: health - 5,
      },
      weights: HEALTH_WEIGHTS,
      overall: health,
      coveredWeight: 100,
      cohort: "all",
      cohortPercentile: Math.round(health),
    });
    scoreRows.push({
      repoId: id,
      commitSha: repo.headSha,
      kind: "learn",
      dims: {
        docs: learn,
        tests: learn - 4,
        structure: learn + 2,
        contrib: learn - 3,
        churn: learn,
        agentReady: learn - 6,
        sizeFit: learn - 2,
      },
      weights: LEARN_WEIGHTS,
      overall: learn,
      coveredWeight: 100,
      cohort: `lang:${repo.primaryLanguage}`,
      cohortPercentile: Math.round(learn),
    });
  }
  if (scoreRows.length > 0) {
    await db.insert(repoScores).values(scoreRows).onConflictDoNothing();
  }

  const releaseRows: Array<typeof releases.$inferInsert> = [];
  for (const repo of DEMO_REPOS) {
    const id = idBySlug.get(repo.fullName);
    if (!id) continue;
    for (const rel of DEMO_RELEASES[repo.fullName] ?? []) {
      releaseRows.push({
        repoId: id,
        tag: rel.tag,
        publishedAt: new Date(now.getTime() - rel.daysAgo * 86_400_000),
        breaking: rel.breaking ?? false,
        summary: rel.summary,
      });
    }
  }
  if (releaseRows.length > 0) {
    await db.insert(releases).values(releaseRows).onConflictDoNothing();
  }
}

export async function seed(db: Db) {
  const idBySlug = new Map<string, number>();
  // 幂等：先插入（已存在则跳过），再统一读回 id——重复 seed 时 returning() 是空的
  await db.insert(repos).values(DEMO_REPOS).onConflictDoNothing();
  for (const r of await db.select({ id: repos.id, fullName: repos.fullName }).from(repos)) {
    idBySlug.set(r.fullName, r.id);
  }
  await seedRankingFacts(db, idBySlug);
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
    await db
      .insert(deepDiveReports)
      .values({ repoId: vllmId, sourceCommit: sha, tier: "A", coverageTotal: 24, coverageCovered: 21, status: "partial" })
      .onConflictDoNothing();
    const [report] = await db
      .select()
      .from(deepDiveReports)
      .where(and(eq(deepDiveReports.repoId, vllmId), eq(deepDiveReports.sourceCommit, sha)))
      .limit(1);
    if (report) {
      const ev = (path: string, lines: [number, number]) => [{ path, lines, commitSha: sha }];
      await db.insert(deepDiveChapters).values([
        {
          reportId: report.id, chapterId: "A1_architecture", contentHash: "h-a1", confidence: 0.90,
          status: "final", model: "deepseek-flash", costUsd: 0.013,
          doc: {
            id: "A1_architecture", title: "整体架构与请求路径", status: "final", confidence: 0.9,
            claims: [
              {
                kind: "boundary", statement: "HTTP 层不直接触达调度器：请求进入 EngineCore 后只通过消息接口跨线程",
                evidence: ev("vllm/v1/engine/core.py", [10, 60]), factOrInference: "fact", confidence: 0.9,
              },
              {
                kind: "pattern", statement: "调度循环以 step() 为单位推进：每步先组批、再执行、最后回传输出",
                evidence: ev("vllm/v1/engine/core.py", [236, 290]), factOrInference: "fact", confidence: 0.88,
              },
              {
                kind: "tradeoff", statement: "批调度集中到单进程串行执行，实现简单但限制了单实例 CPU 侧并行度",
                evidence: ev("vllm/v1/core/scheduler.py", [400, 460]), factOrInference: "inference", confidence: 0.62,
              },
            ],
            figures: [],
            quiz: [
              {
                question: "连续批处理的「批」最终是在哪个文件里组装的？",
                options: ["vllm/entrypoints/openai/serving_chat.py", "vllm/v1/core/scheduler.py", "vllm/envs.py", "vllm/transformers_utils/config.py"],
                answer: 1,
                answerEvidence: ["vllm/v1/core/scheduler.py:412"],
              },
              {
                question: "请求进入 EngineCore 之后，HTTP 层还会直接调用调度器吗？",
                options: ["会，每个 token 都调用一次", "不会，只通过消息接口", "只在流式模式会", "取决于量化后端"],
                answer: 1,
                answerEvidence: ["vllm/v1/engine/core.py:10"],
              },
            ],
            modelUsage: { model: "deepseek-flash", costUsd: 0.013 },
          },
        },
        {
          reportId: report.id, chapterId: "A3_modules", contentHash: "h-a3", confidence: 0.86,
          status: "final", model: "deepseek-flash", costUsd: 0.012,
          doc: {
            id: "A3_modules", title: "模块划分与边界", status: "final", confidence: 0.86,
            claims: [{
              kind: "boundary", statement: "vllm/core 与 vllm/engine 通过 EngineCore 消息边界隔离",
              evidence: ev("vllm/v1/engine/core.py", [10, 60]), factOrInference: "fact", confidence: 0.9,
            }],
            figures: [],
            quiz: [
              {
                question: "PagedAttention 的 block 分配逻辑属于哪个模块？",
                options: ["入口层 vllm/entrypoints", "执行核心 vllm/v1/core", "Worker 池 vllm/v1/worker", "配置 vllm/config.py"],
                answer: 1,
                answerEvidence: ["vllm/v1/core/block_manager.py:96"],
              },
              {
                question: "哪一层负责把 OpenAI 请求转成 EngineCoreRequest？",
                options: ["Worker 池", "调度器", "入口层 vllm/entrypoints", "BlockManager"],
                answer: 2,
                answerEvidence: ["vllm/entrypoints/openai/serving_chat.py:118"],
              },
            ],
            modelUsage: { model: "deepseek-flash", costUsd: 0.012 },
          },
        },
        {
          reportId: report.id, chapterId: "A4_abstractions", contentHash: "h-a4", confidence: 0.82,
          status: "final", model: "deepseek-flash", costUsd: 0.011,
          doc: {
            id: "A4_abstractions", title: "核心抽象与设计模式", status: "final", confidence: 0.82,
            claims: [{
              kind: "pattern", statement: "AttentionBackend 采用注册表模式按平台选择实现",
              evidence: ev("vllm/attention/registry.py", [1, 40]), factOrInference: "fact", confidence: 0.88,
            }],
            figures: [],
            quiz: [
              {
                question: "要新增一个 attention 后端，最少需要动哪里？",
                options: ["修改调度器 step()", "在 AttentionBackend 注册表登记实现", "重写 BlockManager", "改 NPC 环境变量"],
                answer: 1,
                answerEvidence: ["vllm/attention/registry.py:12"],
              },
              {
                question: "KV cache 在抽象上按什么粒度管理？",
                options: ["整段连续显存", "固定大小的 block", "按请求一个 tensor", "按 layer 一整个 buffer"],
                answer: 1,
                answerEvidence: ["vllm/v1/core/block_manager.py:96"],
              },
            ],
            modelUsage: { model: "deepseek-flash", costUsd: 0.011 },
          },
        },
        {
          reportId: report.id, chapterId: "A5_principles", contentHash: "h-a5", confidence: 0.84,
          status: "partial", model: "deepseek-flash", costUsd: 0.014,
          doc: {
            id: "A5_principles", title: "设计原则与违背点", status: "partial", confidence: 0.84,
            claims: [
              {
                kind: "violation", statement: "worker 侧为省一次传参直接读全局 env，同一进程内多实例配置无法隔离",
                evidence: ev("vllm/envs.py", [100, 130]), factOrInference: "fact", confidence: 0.8,
              },
              {
                kind: "violation", statement: "EngineCore 把 OOM 降级为警告后继续调度，显存压力会累积到后续请求",
                evidence: ev("vllm/v1/engine/core.py", [295, 320]), factOrInference: "fact", confidence: 0.72,
              },
              {
                kind: "tradeoff", statement: "为吞吐牺牲请求间公平性：长 prompt 请求会占满一个 batch",
                evidence: ev("vllm/v1/core/scheduler.py", [412, 470]), factOrInference: "inference", confidence: 0.6,
              },
            ],
            figures: [],
            quiz: [
              {
                question: "仓库的全局 env 读取方式带来的主要风险是什么？",
                options: ["启动变慢", "多实例配置无法隔离", "量化精度下降", "无法用 CUDA"],
                answer: 1,
                answerEvidence: ["vllm/envs.py:112"],
              },
              {
                question: "OOM 被降级为警告后会怎样？",
                options: ["立即终止进程", "继续调度，压力累积到后续请求", "自动切换到 CPU", "自动减半 batch"],
                answer: 1,
                answerEvidence: ["vllm/v1/engine/core.py:301"],
              },
            ],
            modelUsage: { model: "deepseek-flash", costUsd: 0.014 },
          },
        },
        {
          reportId: report.id, chapterId: "A6_scenarios", contentHash: "h-a6", confidence: 0.78,
          status: "partial", model: "deepseek-flash", costUsd: 0.01,
          doc: {
            id: "A6_scenarios", title: "典型场景与扩展点", status: "partial", confidence: 0.78,
            claims: [
              {
                kind: "scenario", statement: "多卡部署时每卡一个 worker，调度决策只在 rank 0 上做",
                evidence: ev("vllm/v1/worker/gpu_worker.py", [180, 220]), factOrInference: "fact", confidence: 0.85,
              },
              {
                kind: "scenario", statement: "新增 OpenAI 兼容路由只需在 api_server 注册后转发到 EngineCore",
                evidence: ev("vllm/entrypoints/openai/api_server.py", [200, 240]), factOrInference: "fact", confidence: 0.82,
              },
              {
                kind: "comparison", statement: "与 SGLang 的 radix cache 相比，分页方案对随机前缀更友好，共享前缀命中率略低",
                evidence: ev("vllm/v1/core/block_manager.py", [1, 60]), factOrInference: "inference", confidence: 0.55,
              },
            ],
            figures: [],
            quiz: [
              {
                question: "多卡推理时调度决策发生在几个 rank 上？",
                options: ["每个 rank 各自决策", "只有 rank 0", "奇数 rank", "没有 rank 概念"],
                answer: 1,
                answerEvidence: ["vllm/v1/worker/gpu_worker.py:197"],
              },
              {
                question: "加一个新的兼容路由，最小改动位置在哪？",
                options: ["BlockManager", "api_server 注册并转发到 EngineCore", "CUDA kernel", "pyproject.toml"],
                answer: 1,
                answerEvidence: ["vllm/entrypoints/openai/api_server.py:214"],
              },
            ],
            modelUsage: { model: "deepseek-flash", costUsd: 0.01 },
          },
        },
      ]).onConflictDoNothing();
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
            { src: "mod:entrypoints", dst: "mod:engine", type: "import", evidence: { file: "vllm/entrypoints/openai/api_server.py", line: 214 }, confidence: 0.9, origin: "static" },
            { src: "mod:engine", dst: "mod:core", type: "call", evidence: { file: "vllm/v1/engine/core.py", line: 236 }, confidence: 0.85, origin: "static" },
            { src: "mod:core", dst: "mod:worker", type: "call", evidence: { file: "vllm/v1/core/scheduler.py", line: 412 }, confidence: 0.85, origin: "static" },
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
  // ---- M2.1 深读页演示数据（7 Tab 的真实表） ----
  await seedDossierDemo(db, idBySlug);

  // ---- M3 站内通知：真实事件 + anonymous 投影（幂等） ----
  await seedNotifications(db, idBySlug);

  return idBySlug;
}

// 直接运行：使用 PGlite 内存库演示（生产用 DATABASE_URL）
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop()!);
if (isMain) {
  const { db } = await createTestDb();
  const map = await seed(db);
  console.log(`seeded ${map.size} repos (PGlite in-memory demo)`);
}
