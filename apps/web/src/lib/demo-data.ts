/**
 * 内置演示数据：与 apps/api/src/seed.ts 同形状（vllm 深读两章 + module_dep IR 四节点）。
 * 后端不在时，页面用这份数据照常渲染（配合「演示数据」徽章提示）。
 */
import type {
  AskResponse,
  CompareResponse,
  DeepDiveResponse,
  DiagramIr,
  DiagramRow,
  DiagramsListResponse,
  DocBlock,
  OpsStats,
  OpsUsage,
  PathStep,
  RankingsResponse,
  RepoRow,
  SearchResponse,
  SkillItem,
} from "./types";

const VLLM_SHA = "a1b2c3d4e5f60718";
const DEMO_AS_OF = "2026-12-13T00:00:00.000Z";

export const DEMO_REPOS: RepoRow[] = [
  {
    id: 1,
    githubId: 1,
    fullName: "vllm-project/vllm",
    description: "High-throughput and memory-efficient inference and serving engine for LLMs",
    primaryLanguage: "Python",
    stars: 98700,
    forks: 13000,
    openIssues: 1280,
    archived: false,
    licenseSpdx: "Apache-2.0",
    topics: ["llm", "inference"],
    tier: "A",
    defaultBranch: "main",
    headSha: VLLM_SHA,
    pushedAt: DEMO_AS_OF,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: 2,
    githubId: 2,
    fullName: "openai/codex",
    description: "Lightweight coding agent that runs in your terminal",
    primaryLanguage: "Rust",
    stars: 138000,
    forks: 15000,
    openIssues: 940,
    archived: false,
    licenseSpdx: "Apache-2.0",
    topics: ["agent", "cli"],
    tier: "A",
    defaultBranch: "main",
    headSha: "b2c3d4e5f6071829",
    pushedAt: DEMO_AS_OF,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: 3,
    githubId: 3,
    fullName: "deepseek-ai/deepseek-harness",
    description: "Agent harness with a pluggable plugin registry",
    primaryLanguage: "TypeScript",
    stars: 294000,
    forks: 21000,
    openIssues: 2100,
    archived: false,
    licenseSpdx: "MIT",
    topics: ["agent", "plugin"],
    tier: "A",
    defaultBranch: "main",
    headSha: "c3d4e5f60718293a",
    pushedAt: DEMO_AS_OF,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: 4,
    githubId: 4,
    fullName: "modelcontextprotocol/python-sdk",
    description: "The official Python SDK for Model Context Protocol",
    primaryLanguage: "Python",
    stars: 25100,
    forks: 3200,
    openIssues: 320,
    archived: false,
    licenseSpdx: "MIT",
    topics: ["mcp", "sdk"],
    tier: "B",
    defaultBranch: "main",
    headSha: "d4e5f60718293a4b",
    pushedAt: DEMO_AS_OF,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

export const DEMO_RANKINGS: RankingsResponse = {
  board: "fastest_7d",
  asOf: DEMO_AS_OF,
  items: DEMO_REPOS,
};

/** 未收录仓库的兜底：用 slug 合成一行，保证详情页不报错 */
export function demoRepoBySlug(fullName: string): RepoRow {
  const hit = DEMO_REPOS.find((r) => r.fullName === fullName);
  if (hit) return hit;
  return {
    id: 0,
    githubId: 0,
    fullName,
    description: null,
    primaryLanguage: null,
    stars: 0,
    forks: 0,
    openIssues: 0,
    archived: false,
    licenseSpdx: null,
    topics: [],
    tier: "C",
    defaultBranch: "main",
    headSha: null,
    pushedAt: null,
    createdAt: DEMO_AS_OF,
  };
}

/* ---------- vllm 深读（seed.ts：报告 1 份 + 章节 A3/A4） ---------- */

export const DEMO_DEEPDIVE: DeepDiveResponse = {
  report: {
    id: 1,
    repoId: 1,
    sourceCommit: VLLM_SHA,
    tier: "A",
    coverageTotal: 24,
    coverageCovered: 21,
    status: "partial",
    createdAt: DEMO_AS_OF,
  },
  chapters: [
    {
      id: 1,
      reportId: 1,
      chapterId: "A3_modules",
      contentHash: "h-a3",
      confidence: 0.86,
      status: "final",
      model: "deepseek-flash",
      costUsd: 0.012,
      createdAt: DEMO_AS_OF,
      doc: {
        id: "A3_modules",
        title: "模块划分与边界",
        status: "final",
        confidence: 0.86,
        claims: [
          {
            kind: "boundary",
            statement: "vllm/core 与 vllm/engine 通过 EngineCore 消息边界隔离",
            evidence: [{ path: "vllm/v1/engine/core.py", lines: [10, 60], commitSha: VLLM_SHA }],
            factOrInference: "fact",
            confidence: 0.9,
          },
        ],
        figures: [],
        quiz: [],
        modelUsage: { model: "deepseek-flash", costUsd: 0.012 },
      },
    },
    {
      id: 2,
      reportId: 1,
      chapterId: "A4_abstractions",
      contentHash: "h-a4",
      confidence: 0.82,
      status: "final",
      model: "deepseek-flash",
      costUsd: 0.011,
      createdAt: DEMO_AS_OF,
      doc: {
        id: "A4_abstractions",
        title: "核心抽象与设计模式",
        status: "final",
        confidence: 0.82,
        claims: [
          {
            kind: "pattern",
            statement: "AttentionBackend 采用注册表模式按平台选择实现",
            evidence: [{ path: "vllm/attention/registry.py", lines: [1, 40], commitSha: VLLM_SHA }],
            factOrInference: "fact",
            confidence: 0.88,
          },
        ],
        figures: [],
        quiz: [],
        modelUsage: { model: "deepseek-flash", costUsd: 0.011 },
      },
    },
  ],
};

/* ---------- vllm module_dep 图 IR（seed.ts：四节点三边，无 layout） ---------- */

export const DEMO_MODULE_DEP_IR: DiagramIr = {
  version: "ir/v1",
  repoId: 1,
  commitSha: VLLM_SHA,
  diagramType: "module_dep",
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
};

export const DEMO_DIAGRAM_ROW: DiagramRow = {
  id: 1,
  repoId: 1,
  commitSha: VLLM_SHA,
  diagramType: "module_dep",
  ir: DEMO_MODULE_DEP_IR,
  layout: null,
  svgKey: null,
  createdAt: DEMO_AS_OF,
};

/** 兜底：任意 diagramType 都回退到 module_dep 演示 IR（仅替换类型名） */
export function demoDiagramRow(diagramType: string): DiagramRow {
  return { ...DEMO_DIAGRAM_ROW, diagramType };
}

export const DEMO_DIAGRAMS_LIST: DiagramsListResponse = {
  items: [{ diagramType: "module_dep", commitSha: VLLM_SHA, hasLayout: false }],
};

/* ---------- 文档翻译占位（真实流水线 V1 W14 接入） ---------- */

export const DEMO_DOC_BLOCKS: DocBlock[] = [
  {
    heading: "Installation",
    sourceText:
      "Install vLLM with pip: `pip install vllm`. It requires CUDA 12.1 or later and a NVIDIA GPU with compute capability 7.0+.",
    translatedText:
      "使用 pip 安装 vLLM：`pip install vllm`。需要 CUDA 12.1 或更高版本，以及计算能力 7.0+ 的 NVIDIA GPU。",
  },
  {
    heading: "Quickstart",
    sourceText:
      "Launch an OpenAI-compatible API server with a single command, then send chat completions requests to it.",
    translatedText: "一条命令即可启动兼容 OpenAI 协议的 API 服务，随后即可向其发送 chat completions 请求。",
  },
];

/* ---------- 全局搜索演示（GET /v1/search?q= 后端不在时本地过滤兜底） ---------- */

export function demoSearch(q: string): SearchResponse {
  const kw = q.trim().toLowerCase();
  const items = kw
    ? DEMO_REPOS.filter(
        (r) =>
          r.fullName.toLowerCase().includes(kw) ||
          (r.description ?? "").toLowerCase().includes(kw) ||
          r.topics.some((t) => t.toLowerCase().includes(kw)),
      )
    : [];
  return { q, items };
}

/* ---------- 仓库问答演示（POST /v1/repos/:id/ask 降级兜底） ---------- */

export function demoAsk(question: string, fullName: string): AskResponse {
  if (fullName === "vllm-project/vllm") {
    return {
      answer:
        "vllm 的请求入口在 vllm/entrypoints（OpenAI 兼容 API 服务），核心调度在 vllm/v1/engine/core.py：请求经 EngineCore 消息边界进入执行核心，KV cache 由分页注意力按 block 管理。以下引用可在 GitHub 源码中逐条核对。",
      citations: [
        { path: "vllm/entrypoints/openai/api_server.py", lines: [1, 80] },
        { path: "vllm/v1/engine/core.py", lines: [10, 60] },
      ],
      confidence: 0.86,
    };
  }
  return {
    answer: `关于「${question}」：当前为演示环境，未接入真实问答服务。接入后，这里会给出带 ${fullName} 源码引用（file:line）与置信度的回答。`,
    citations: [{ path: "README.md", lines: [1, 40] }],
    confidence: 0.2,
  };
}

/* ---------- 学习路径演示（GET /v1/repos/:id/path；未收录仓库返回空数组 → EmptyState） ---------- */

export function demoPathSteps(fullName: string): PathStep[] {
  if (fullName !== "vllm-project/vllm") return [];
  return [
    {
      order: 1,
      title: "读入口：OpenAI 兼容 API 服务",
      path: "vllm/entrypoints/openai/api_server.py",
      why: "FastAPI 路由与协议兼容层都在这里，先看请求怎么进来，再往下追调度。",
    },
    {
      order: 2,
      title: "引擎消息边界：EngineCore",
      path: "vllm/v1/engine/core.py",
      why: "前端进程与执行核心通过消息边界隔离，理解这条边界就理解了它的并发模型。",
    },
    {
      order: 3,
      title: "分页注意力与 KV cache 管理",
      path: "vllm/v1/attention",
      why: "KV cache 按 block 分页管理，是吞吐优势的来源；也是显存占用的主要变量。",
    },
    {
      order: 4,
      title: "Worker 与张量并行",
      path: "vllm/v1/worker",
      why: "看模型如何切分到多卡，判断你的机器配置能不能跑、要跑多久。",
    },
  ];
}

/* ---------- 仓库对比演示（GET /v1/compare 降级：用榜单数据本地拼装） ---------- */

export function demoCompare(a: string, b: string, pool: RepoRow[]): CompareResponse {
  const pick = (fullName: string) => pool.find((r) => r.fullName === fullName);
  const toSide = (r: RepoRow | undefined, fullName: string) => ({
    full_name: r?.fullName ?? fullName,
    stars: r?.stars ?? 0,
    forks: r?.forks ?? 0,
    open_issues: r?.openIssues ?? 0,
    primary_language: r?.primaryLanguage ?? null,
    topics: r?.topics ?? [],
    description: r?.description ?? null,
    tier: r?.tier,
  });
  const ra = pick(a);
  const rb = pick(b);
  const topicsA = new Set(ra?.topics ?? []);
  return {
    a: toSide(ra, a),
    b: toSide(rb, b),
    shared_topics: (rb?.topics ?? []).filter((t) => topicsA.has(t)),
  };
}

/* ---------- 技能目录演示（GET /v1/skills?kind=skill|mcp） ---------- */

export const DEMO_SKILLS: SkillItem[] = [
  {
    slug: "repo-deep-dive",
    name: "Repo Deep Dive",
    source_repo: "gitatlas/skills",
    install_cmd: "npx gitatlas skills add repo-deep-dive",
    security_rating: "high",
    stars: 1840,
  },
  {
    slug: "gh-trend-scan",
    name: "GitHub Trend Scan",
    source_repo: "gitatlas/skills",
    install_cmd: "npx gitatlas skills add gh-trend-scan",
    security_rating: "medium",
    stars: 920,
  },
  {
    slug: "readme-zh",
    name: "README 中文化",
    source_repo: "gitatlas/skills",
    install_cmd: "npx gitatlas skills add readme-zh",
    security_rating: "high",
    stars: 611,
  },
  {
    slug: "dep-risk-check",
    name: "依赖风险检查",
    source_repo: "gitatlas/skills",
    install_cmd: "npx gitatlas skills add dep-risk-check",
    security_rating: "caution",
    stars: 309,
  },
];

export const DEMO_MCPS: SkillItem[] = [
  {
    slug: "github-mcp",
    name: "GitHub Official MCP",
    source_repo: "github/github-mcp-server",
    install_cmd: "npx @github/mcp-server --stdio",
    security_rating: "high",
    stars: 14200,
  },
  {
    slug: "sqlite-mcp",
    name: "SQLite MCP",
    source_repo: "modelcontextprotocol/servers",
    install_cmd: "uvx mcp-server-sqlite --db ./atlas.db",
    security_rating: "medium",
    stars: 8300,
  },
  {
    slug: "fetch-mcp",
    name: "Fetch MCP",
    source_repo: "modelcontextprotocol/servers",
    install_cmd: "uvx mcp-server-fetch",
    security_rating: "caution",
    stars: 5210,
  },
];

/* ---------- 运维看板演示（GET /v1/ops/usage + /v1/ops/stats） ---------- */

export const DEMO_OPS_USAGE: OpsUsage = {
  degraded: false,
  byTask: [
    { task: "repo.ingest（仓库采集）", calls: 1284, costUsd: 0.84, cacheHits: 1102 },
    { task: "deepdive.chapter（深读章节）", calls: 312, costUsd: 3.42, cacheHits: 141 },
    { task: "diagram.ir（图 IR 生成）", calls: 208, costUsd: 1.13, cacheHits: 96 },
    { task: "doc.translate（文档翻译）", calls: 96, costUsd: 0.38, cacheHits: 71 },
    { task: "repo.ask（仓库问答）", calls: 64, costUsd: 0.21, cacheHits: 0 },
  ],
};

export const DEMO_OPS_STATS: OpsStats = {
  totalCalls: 1964,
  totalCostUsd: 5.98,
  cacheHitRate: 0.72,
  reposTracked: 4,
};
