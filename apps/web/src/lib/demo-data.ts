/**
 * 内置演示数据：与 apps/api/src/seed.ts 同形状（vllm 深读两章 + module_dep IR 四节点）。
 * 后端不在时，页面用这份数据照常渲染（配合「演示数据」徽章提示）。
 */
import type {
  DeepDiveResponse,
  DiagramIr,
  DiagramRow,
  DiagramsListResponse,
  DocBlock,
  RankingsResponse,
  RepoRow,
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
