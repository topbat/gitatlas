/**
 * 深读页（M2.1）演示数据：analysis_artifacts / diagram_ir / runbooks /
 * runbook_verifications / repo_deps / dependents_count / package_metrics /
 * advisories / contributors / release_summaries / doc_blocks / repo_events。
 *
 * 约定：内容自洽（模块、调用链、关键文件、运行方案互相能对上），
 * 且**幂等**——全部 onConflictDoNothing，重复 seed 不炸、不改旧行。
 * 没有真实数据的位置一律留空（不插占位行），读取层会返回 null。
 */
import type { Db } from "@gitatlas/db";
import {
  analysisArtifacts,
  diagramIr,
  runbooks,
  runbookVerifications,
  repoDeps,
  dependentsCount,
  packageMetrics,
  advisories,
  repoAdvisories,
  contributors,
  contributorStats,
  releases,
  releaseSummaries,
  repoEvents,
  docBlocks,
} from "@gitatlas/db";
import { and, asc, eq, inArray } from "drizzle-orm";

const DAY = 86_400_000;

type Artifacts = {
  summary: { text: string; model: string };
  positioning: { what: string; fit: string[]; notFit: string[] };
  techStack: Array<{ name: string; kind: "language" | "framework" | "build" | "runtime" | "other"; confidence: number }>;
  modules: Array<{
    name: string;
    path: string;
    responsibility: string;
    files: number;
    loc: number | null;
    deps: string[];
    entry: boolean;
  }>;
  flow: Array<{ order: number; from: string; to: string; label: string; evidence: string | null }>;
  keyFiles: Array<{
    path: string;
    role: "entry" | "core" | "config" | "test" | "doc";
    reason: string | null;
    pagerank: number | null;
    order: number;
  }>;
};

const DOSSIER: Record<string, Artifacts> = {
  "vllm-project/vllm": {
    summary: {
      text:
        "vLLM 是把 PagedAttention 与连续批处理做成「可服务化」的推理引擎：entrypoints 提供 OpenAI 兼容接口，" +
        "v1/engine 负责请求生命周期，真正省显存的是 v1/core 里的 block manager 按块分配 KV cache。" +
        "读它的最短路径是 scheduler → block_manager → worker/model_runner。",
      model: "deepseek-chat",
    },
    positioning: {
      what: "高吞吐 LLM 推理与服务引擎（PagedAttention 分页注意力 + 连续批处理）",
      fit: [
        "要在自建 GPU 上跑在线推理并保持高吞吐",
        "需要一个 OpenAI 兼容的自托管 API",
        "想研究 KV cache 显存管理与批调度",
      ],
      notFit: [
        "只想在笔记本上跑一个 7B 模型的桌面场景",
        "完全没有 GPU 的环境（CPU 后端仅用于验证）",
        "不愿承担运维成本：直接用厂商托管 API 更省",
      ],
    },
    techStack: [
      { name: "Python", kind: "language", confidence: 0.99 },
      { name: "PyTorch", kind: "framework", confidence: 0.98 },
      { name: "CUDA", kind: "runtime", confidence: 0.95 },
      { name: "Triton", kind: "framework", confidence: 0.8 },
      { name: "CMake", kind: "build", confidence: 0.9 },
      { name: "FastAPI", kind: "framework", confidence: 0.85 },
    ],
    modules: [
      {
        name: "入口层",
        path: "vllm/entrypoints",
        responsibility: "OpenAI 兼容 HTTP 接口与协议转换：把 chat/completions 请求折成 EngineCoreRequest",
        files: 42,
        loc: 12400,
        deps: ["引擎层", "执行核心"],
        entry: true,
      },
      {
        name: "引擎层",
        path: "vllm/v1/engine",
        responsibility: "调度循环与输出流：add_request → step → detokenize，负责一个请求从进入到返回的全生命周期",
        files: 26,
        loc: 8600,
        deps: ["执行核心"],
        entry: false,
      },
      {
        name: "执行核心",
        path: "vllm/v1/core",
        responsibility: "Scheduler + BlockManager：连续批处理与 PagedAttention 的显存分块分配",
        files: 34,
        loc: 15200,
        deps: ["Worker 池"],
        entry: false,
      },
      {
        name: "Worker 池",
        path: "vllm/v1/worker",
        responsibility: "每卡一个 worker，持有 model_runner 与 KV cache，执行 forward",
        files: 22,
        loc: 9800,
        deps: [],
        entry: false,
      },
    ],
    flow: [
      {
        order: 1,
        from: "API Server",
        to: "EngineCore",
        label: "解析 OpenAI 请求并转成 EngineCoreRequest",
        evidence: "vllm/entrypoints/openai/serving_chat.py:118",
      },
      {
        order: 2,
        from: "EngineCore",
        to: "Scheduler",
        label: "step() 取本轮可运行请求",
        evidence: "vllm/v1/engine/core.py:236",
      },
      {
        order: 3,
        from: "Scheduler",
        to: "BlockManager",
        label: "为新 token 分配 / 回收 KV block",
        evidence: "vllm/v1/core/scheduler.py:412",
      },
      {
        order: 4,
        from: "Scheduler",
        to: "GPU Worker",
        label: "execute_model 下发批次",
        evidence: "vllm/v1/worker/gpu_worker.py:197",
      },
      {
        order: 5,
        from: "GPU Worker",
        to: "API Server",
        label: "输出 token 回传并流式返回",
        evidence: "vllm/v1/engine/output_processor.py:88",
      },
    ],
    keyFiles: [
      { path: "vllm/v1/core/scheduler.py", role: "core", reason: "连续批处理的核心循环，先读它才能看懂全局", pagerank: 0.081, order: 1 },
      { path: "vllm/v1/core/block_manager.py", role: "core", reason: "PagedAttention 显存分块的分配与释放", pagerank: 0.074, order: 2 },
      { path: "vllm/v1/engine/core.py", role: "core", reason: "引擎主循环：请求排队、step、输出", pagerank: 0.069, order: 3 },
      { path: "vllm/entrypoints/openai/api_server.py", role: "entry", reason: "服务入口：路由注册与启动参数", pagerank: 0.052, order: 4 },
      { path: "vllm/v1/worker/gpu_worker.py", role: "core", reason: "单卡执行体：看模型如何真正 forward", pagerank: 0.048, order: 5 },
      { path: "vllm/config.py", role: "config", reason: "所有开关的集中地，读代码时当字典查", pagerank: 0.041, order: 6 },
      { path: "tests/v1/core/test_scheduler.py", role: "test", reason: "调度行为的最小可证伪样例", pagerank: 0.033, order: 7 },
      { path: "docs/README.md", role: "doc", reason: "官方架构说明与设计取舍", pagerank: 0.029, order: 8 },
    ],
  },
  "openai/codex": {
    summary: {
      text:
        "Codex 是跑在终端里的编码 Agent：CLI 负责交互与审批，core 里是「模型 → 工具调用 → 结果回填」的循环，" +
        "exec 负责把命令放进沙箱执行。读它的入口是 cli 的 main，然后直接跳到 core 的会话循环。",
      model: "deepseek-chat",
    },
    positioning: {
      what: "终端原生编码 Agent（本地执行 + 工具审批 + MCP 扩展）",
      fit: ["习惯在终端里改代码、要 Agent 直接跑命令", "需要可审批的工具执行边界", "想接 MCP 工具生态"],
      notFit: ["需要图形化 IDE 内联补全", "企业要求所有命令走集中审计网关"],
    },
    techStack: [
      { name: "Rust", kind: "language", confidence: 0.99 },
      { name: "Tokio", kind: "runtime", confidence: 0.95 },
      { name: "ratatui", kind: "framework", confidence: 0.72 },
      { name: "Cargo", kind: "build", confidence: 0.9 },
    ],
    modules: [
      {
        name: "入口层",
        path: "codex-cli/src",
        responsibility: "参数解析、TUI 交互与审批面板",
        files: 18,
        loc: 6400,
        deps: ["Agent 循环"],
        entry: true,
      },
      {
        name: "Agent 循环",
        path: "core/src",
        responsibility: "会话状态机：模型响应、工具调用、上下文裁剪",
        files: 31,
        loc: 11800,
        deps: ["沙箱执行"],
        entry: false,
      },
      {
        name: "沙箱执行",
        path: "exec/src",
        responsibility: "跨平台命令执行与沙箱策略（seccomp / seatbelt）",
        files: 14,
        loc: 4200,
        deps: [],
        entry: false,
      },
    ],
    flow: [
      { order: 1, from: "CLI", to: "Agent 循环", label: "提交用户输入并建立会话", evidence: "codex-cli/src/main.rs:42" },
      { order: 2, from: "Agent 循环", to: "模型 API", label: "带上工具定义发起请求", evidence: "core/src/client.rs:88" },
      { order: 3, from: "Agent 循环", to: "沙箱执行", label: "审批通过后执行命令", evidence: "core/src/tools/shell.rs:64" },
      { order: 4, from: "沙箱执行", to: "Agent 循环", label: "回填 stdout/stderr 与退出码", evidence: "exec/src/lib.rs:120" },
    ],
    keyFiles: [
      { path: "codex-cli/src/main.rs", role: "entry", reason: "进程入口与子命令分发", pagerank: 0.062, order: 1 },
      { path: "core/src/session.rs", role: "core", reason: "一次会话的状态机", pagerank: 0.058, order: 2 },
      { path: "core/src/client.rs", role: "core", reason: "模型调用与工具 schema 组装", pagerank: 0.051, order: 3 },
      { path: "core/src/tools/shell.rs", role: "core", reason: "工具调用 → 沙箱执行的边界", pagerank: 0.044, order: 4 },
      { path: "core/src/config.rs", role: "config", reason: "审批策略与模型配置", pagerank: 0.031, order: 5 },
      { path: "core/tests/session_test.rs", role: "test", reason: "会话循环的可证伪用例", pagerank: 0.024, order: 6 },
    ],
  },
  "deepseek-ai/deepseek-harness": {
    summary: {
      text:
        "DeepSeek Harness 是一层「可插拔」的 Agent 运行时：入口层只做装配，runtime 负责会话编排，" +
        "core 是工具总线与插件注册表，exec 把工具调用落到沙箱。想扩展能力直接看 plugins 目录的注册协议。",
      model: "deepseek-chat",
    },
    positioning: {
      what: "可插拔 Agent Harness：插件注册表、工具总线与会话编排",
      fit: ["要自建 Agent 运行时并替换模型/工具", "需要插件化扩展与权限边界", "想把 MCP 与自有工具挂在同一总线"],
      notFit: ["只要一个开箱可用的编码 CLI", "团队不打算维护运行时，倾向买托管 Agent 平台"],
    },
    techStack: [
      { name: "TypeScript", kind: "language", confidence: 0.98 },
      { name: "Node.js", kind: "runtime", confidence: 0.94 },
      { name: "pnpm", kind: "build", confidence: 0.86 },
      { name: "Vitest", kind: "framework", confidence: 0.8 },
    ],
    modules: [
      {
        name: "入口层",
        path: "src/entrypoints",
        responsibility: "CLI / HTTP 两种入口，只做装配与参数解析",
        files: 12,
        loc: 3100,
        deps: ["引擎"],
        entry: true,
      },
      {
        name: "引擎",
        path: "src/runtime",
        responsibility: "会话编排：一次 turn 的工具选择、重试与上下文预算",
        files: 24,
        loc: 7600,
        deps: ["执行核心"],
        entry: false,
      },
      {
        name: "执行核心",
        path: "src/core",
        responsibility: "工具总线与插件注册表：schema 校验、权限声明、调用分发",
        files: 29,
        loc: 9200,
        deps: ["插件层"],
        entry: false,
      },
      {
        name: "插件层",
        path: "src/plugins",
        responsibility: "内置插件与外部 MCP server 的适配层",
        files: 17,
        loc: 5400,
        deps: [],
        entry: false,
      },
    ],
    flow: [
      { order: 1, from: "CLI", to: "引擎", label: "建立会话并注入插件清单", evidence: "src/entrypoints/cli.ts:38" },
      { order: 2, from: "引擎", to: "执行核心", label: "按模型输出选择工具并校验参数", evidence: "src/runtime/session.ts:142" },
      { order: 3, from: "执行核心", to: "插件层", label: "经注册表分发到具体插件", evidence: "src/core/registry.ts:77" },
      { order: 4, from: "插件层", to: "引擎", label: "回填工具结果并继续下一 turn", evidence: "src/runtime/turn.ts:96" },
    ],
    keyFiles: [
      { path: "src/entrypoints/cli.ts", role: "entry", reason: "CLI 装配顺序", pagerank: 0.055, order: 1 },
      { path: "src/runtime/session.ts", role: "core", reason: "一次会话的编排核心", pagerank: 0.061, order: 2 },
      { path: "src/core/registry.ts", role: "core", reason: "插件注册表：扩展点就在这里", pagerank: 0.066, order: 3 },
      { path: "src/core/bus.ts", role: "core", reason: "工具总线与权限检查", pagerank: 0.047, order: 4 },
      { path: "src/config.ts", role: "config", reason: "模型与沙箱配置", pagerank: 0.028, order: 5 },
      { path: "test/registry.test.ts", role: "test", reason: "注册表契约的可证伪用例", pagerank: 0.021, order: 6 },
    ],
  },
  "modelcontextprotocol/python-sdk": {
    summary: {
      text:
        "MCP 官方 Python SDK 很小：src/mcp/server 定义服务端能力（tools/resources/prompts）与消息循环，" +
        "src/mcp/client 实现客户端与传输层（stdio / SSE / streamable HTTP）。读它先看协议消息类型，再看传输。",
      model: "deepseek-chat",
    },
    positioning: {
      what: "MCP 官方 Python SDK：客户端/服务端与传输层实现",
      fit: ["要写一个 MCP server 暴露内部工具", "要把 MCP client 嵌进自己的 Agent", "想对照协议规范读参考实现"],
      notFit: ["需要开箱可用的工具集合（应看参考 server 仓库）", "非 Python 技术栈"],
    },
    techStack: [
      { name: "Python", kind: "language", confidence: 0.99 },
      { name: "anyio", kind: "runtime", confidence: 0.9 },
      { name: "pydantic", kind: "framework", confidence: 0.88 },
      { name: "hatch", kind: "build", confidence: 0.7 },
    ],
    modules: [
      {
        name: "协议层",
        path: "src/mcp/server",
        responsibility: "JSON-RPC 消息类型、能力协商与 server 生命周期",
        files: 21,
        loc: 5800,
        deps: ["传输层"],
        entry: false,
      },
      {
        name: "传输层",
        path: "src/mcp/client",
        responsibility: "stdio / SSE / streamable HTTP 三种传输与连接管理",
        files: 16,
        loc: 4300,
        deps: [],
        entry: false,
      },
    ],
    flow: [
      { order: 1, from: "Client", to: "传输层", label: "initialize 握手", evidence: "src/mcp/client/session.py:64" },
      { order: 2, from: "传输层", to: "协议层", label: "能力协商并注册 handler", evidence: "src/mcp/server/session.py:88" },
      { order: 3, from: "协议层", to: "工具实现", label: "tools/call 分发", evidence: "src/mcp/server/lowlevel/server.py:210" },
      { order: 4, from: "工具实现", to: "Client", label: "返回 CallToolResult", evidence: "src/mcp/server/lowlevel/server.py:268" },
    ],
    keyFiles: [
      { path: "src/mcp/types.py", role: "core", reason: "协议消息类型的唯一事实源", pagerank: 0.058, order: 1 },
      { path: "src/mcp/server/lowlevel/server.py", role: "core", reason: "server 端消息循环", pagerank: 0.052, order: 2 },
      { path: "src/mcp/client/session.py", role: "core", reason: "client 端会话与请求关联", pagerank: 0.049, order: 3 },
      { path: "src/mcp/client/stdio.py", role: "core", reason: "最常见的传输实现，先看它", pagerank: 0.041, order: 4 },
      { path: "pyproject.toml", role: "config", reason: "Python 版本与依赖下限", pagerank: 0.022, order: 5 },
      { path: "tests/server/test_lowlevel.py", role: "test", reason: "协议行为的可证伪用例", pagerank: 0.019, order: 6 },
    ],
  },
};

/** vllm 的依赖清单：6 个 pypi + 2 个 npm，2 个 outdated=true */
const VLLM_DEPS: Array<{
  ecosystem: string;
  name: string;
  versionReq: string | null;
  depKind: "prod" | "dev" | "optional";
  resolvedVersion: string | null;
  outdated: boolean | null;
}> = [
  { ecosystem: "pypi", name: "torch", versionReq: ">=2.4.0", depKind: "prod", resolvedVersion: "2.4.0", outdated: false },
  { ecosystem: "pypi", name: "transformers", versionReq: ">=4.45.0", depKind: "prod", resolvedVersion: "4.45.2", outdated: false },
  { ecosystem: "pypi", name: "fastapi", versionReq: ">=0.115.0", depKind: "prod", resolvedVersion: "0.115.3", outdated: false },
  { ecosystem: "pypi", name: "uvicorn", versionReq: ">=0.30.0", depKind: "prod", resolvedVersion: "0.30.6", outdated: false },
  { ecosystem: "pypi", name: "pydantic", versionReq: ">=2.8.0", depKind: "prod", resolvedVersion: "2.8.2", outdated: false },
  { ecosystem: "pypi", name: "ray", versionReq: ">=2.40.0", depKind: "dev", resolvedVersion: "2.40.0", outdated: false },
  { ecosystem: "pypi", name: "xformers", versionReq: ">=0.0.28", depKind: "optional", resolvedVersion: "0.0.27.post2", outdated: true },
  { ecosystem: "npm", name: "vite", versionReq: "^5.4.0", depKind: "dev", resolvedVersion: "5.4.8", outdated: true },
];

const ADV_TORCH = {
  id: "GHSA-8p5q-3h4w-9c6m",
  ecosystem: "pypi",
  packageName: "torch",
  severity: "high" as const,
  affectedRanges: ["<2.5.0"],
  fixedVersions: ["2.5.0"],
  summary: "torch.jit.load 在加载特殊构造的权重文件时可触发任意代码执行",
  url: "https://github.com/advisories/GHSA-8p5q-3h4w-9c6m",
};

const ADV_TRANSFORMERS = {
  id: "GHSA-4h9x-2m7v-8p3r",
  ecosystem: "pypi",
  packageName: "transformers",
  severity: "moderate" as const,
  affectedRanges: [">=4.40.0, <4.46.0"],
  fixedVersions: ["4.46.0"],
  summary: "部分 AutoModel 在 trust_remote_code=True 下未校验远程代码来源",
  url: "https://github.com/advisories/GHSA-4h9x-2m7v-8p3r",
};

export async function seedDossierDemo(db: Db, idBySlug: Map<string, number>) {
  const now = Date.now();
  const at = (daysAgo: number, hoursAgo = 0) => new Date(now - daysAgo * DAY - hoursAgo * 3_600_000);
  const day = (daysAgo: number) => new Date(now - daysAgo * DAY).toISOString().slice(0, 10);
  const shaOf = (slug: string) => {
    const sha = {
      "vllm-project/vllm": "a1b2c3d4e5f60718",
      "openai/codex": "b2c3d4e5f6071829",
      "deepseek-ai/deepseek-harness": "c3d4e5f60718293a",
      "modelcontextprotocol/python-sdk": "d4e5f60718293a4b",
    }[slug];
    return sha ?? null;
  };

  /* ---- analysis_artifacts：每仓 6 类产物（summary/positioning/tech_stack/modules/flow/key_files） ---- */
  const artifactRows: Array<typeof analysisArtifacts.$inferInsert> = [];
  for (const [slug, data] of Object.entries(DOSSIER)) {
    const repoId = idBySlug.get(slug);
    const sha = shaOf(slug);
    if (!repoId || !sha) continue;
    const base = { repoId, commitSha: sha, version: 1 };
    artifactRows.push(
      { ...base, kind: "summary", payload: { text: data.summary.text, model: data.summary.model }, createdAt: at(2) },
      { ...base, kind: "positioning", payload: data.positioning, createdAt: at(2) },
      { ...base, kind: "tech_stack", payload: { items: data.techStack, version: "stack/v1" }, createdAt: at(3) },
      { ...base, kind: "modules", payload: { modules: data.modules, version: "modules/v1" }, createdAt: at(3) },
      { ...base, kind: "flow", payload: { steps: data.flow, version: "flow/v1" }, createdAt: at(3) },
      { ...base, kind: "key_files", payload: { keyFiles: data.keyFiles, version: "files/v1" }, createdAt: at(3) },
    );
  }
  if (artifactRows.length > 0) {
    await db.insert(analysisArtifacts).values(artifactRows).onConflictDoNothing();
  }

  /* ---- diagram_ir：vllm c4_component + sequence（module_dep 由 seed.ts 写入）；其余仓 module_dep ---- */
  const vllmId = idBySlug.get("vllm-project/vllm");
  const vllmSha = shaOf("vllm-project/vllm");
  if (vllmId && vllmSha) {
    await db
      .insert(diagramIr)
      .values([
        {
          repoId: vllmId,
          commitSha: vllmSha,
          diagramType: "c4_component",
          ir: {
            version: "ir/v1",
            repoId: vllmId,
            commitSha: vllmSha,
            diagramType: "c4_component",
            nodes: [
              { id: "cmp:api", kind: "service", layer: "entry", label: "OpenAI API Server", path: "vllm/entrypoints/openai/api_server.py", confidence: 0.95 },
              { id: "cmp:core", kind: "service", layer: "svc", label: "EngineCore", path: "vllm/v1/engine/core.py", confidence: 0.92 },
              { id: "cmp:sched", kind: "service", layer: "domain", label: "Scheduler", path: "vllm/v1/core/scheduler.py", confidence: 0.92 },
              { id: "cmp:block", kind: "service", layer: "domain", label: "BlockManager", path: "vllm/v1/core/block_manager.py", confidence: 0.9 },
              { id: "cmp:runner", kind: "service", layer: "infra", label: "ModelRunner", path: "vllm/v1/worker/gpu_model_runner.py", confidence: 0.88 },
            ],
            edges: [
              { src: "cmp:api", dst: "cmp:core", type: "call", evidence: { file: "vllm/entrypoints/openai/serving_chat.py", line: 118 }, confidence: 0.9, origin: "static" },
              { src: "cmp:core", dst: "cmp:sched", type: "call", evidence: { file: "vllm/v1/engine/core.py", line: 236 }, confidence: 0.88, origin: "static" },
              { src: "cmp:sched", dst: "cmp:block", type: "call", evidence: { file: "vllm/v1/core/scheduler.py", line: 412 }, confidence: 0.86, origin: "static" },
              { src: "cmp:sched", dst: "cmp:runner", type: "call", evidence: { file: "vllm/v1/worker/gpu_worker.py", line: 197 }, confidence: 0.82, origin: "static" },
            ],
            groups: [
              { id: "g1", label: "请求接入", confidence: 0.8, evidence: ["vllm/entrypoints/*"] },
              { id: "g2", label: "调度与显存", confidence: 0.85, evidence: ["vllm/v1/core/*"] },
            ],
          },
        },
        {
          repoId: vllmId,
          commitSha: vllmSha,
          diagramType: "sequence",
          ir: {
            version: "ir/v1",
            repoId: vllmId,
            commitSha: vllmSha,
            diagramType: "sequence",
            nodes: [
              { id: "seq:user", kind: "external", layer: "external", label: "客户端" },
              { id: "seq:api", kind: "service", layer: "entry", label: "API Server", path: "vllm/entrypoints/openai/api_server.py" },
              { id: "seq:core", kind: "service", layer: "svc", label: "EngineCore", path: "vllm/v1/engine/core.py" },
              { id: "seq:sched", kind: "class", layer: "domain", label: "Scheduler", path: "vllm/v1/core/scheduler.py" },
              { id: "seq:worker", kind: "service", layer: "infra", label: "GPU Worker", path: "vllm/v1/worker/gpu_worker.py" },
            ],
            edges: [
              { src: "seq:user", dst: "seq:api", type: "http", evidence: { file: "vllm/entrypoints/openai/api_server.py", line: 214 }, confidence: 0.95, origin: "static" },
              { src: "seq:api", dst: "seq:core", type: "call", evidence: { file: "vllm/entrypoints/openai/serving_chat.py", line: 118 }, confidence: 0.9, origin: "static" },
              { src: "seq:core", dst: "seq:sched", type: "call", evidence: { file: "vllm/v1/engine/core.py", line: 236 }, confidence: 0.88, origin: "static" },
              { src: "seq:sched", dst: "seq:worker", type: "call", evidence: { file: "vllm/v1/worker/gpu_worker.py", line: 197 }, confidence: 0.84, origin: "static" },
            ],
            groups: [],
          },
          steps: [
            { order: 1, from: "seq:user", to: "seq:api", label: "POST /v1/chat/completions", evidence: "vllm/entrypoints/openai/serving_chat.py:118" },
            { order: 2, from: "seq:api", to: "seq:core", label: "add_request(EngineCoreRequest)", evidence: "vllm/v1/engine/core.py:204" },
            { order: 3, from: "seq:core", to: "seq:sched", label: "step() 取可运行队列", evidence: "vllm/v1/engine/core.py:236" },
            { order: 4, from: "seq:sched", to: "seq:worker", label: "execute_model(scheduler_output)", evidence: "vllm/v1/worker/gpu_worker.py:197" },
            { order: 5, from: "seq:worker", to: "seq:api", label: "token 流式回包", evidence: "vllm/v1/engine/output_processor.py:88" },
          ],
          layout: { direction: "LR", algorithm: "sequence", layerOrder: ["external", "entry", "svc", "domain", "infra"] },
        },
      ])
      .onConflictDoNothing();
  }

  const extraDiagrams: Array<typeof diagramIr.$inferInsert> = [];
  const harnessId = idBySlug.get("deepseek-ai/deepseek-harness");
  const harnessSha = shaOf("deepseek-ai/deepseek-harness");
  if (harnessId && harnessSha) {
    extraDiagrams.push({
      repoId: harnessId,
      commitSha: harnessSha,
      diagramType: "module_dep",
      ir: {
        version: "ir/v1",
        repoId: harnessId,
        commitSha: harnessSha,
        diagramType: "module_dep",
        nodes: [
          { id: "mod:entrypoints", kind: "module", layer: "entry", label: "入口层", path: "src/entrypoints", confidence: 0.9 },
          { id: "mod:runtime", kind: "module", layer: "svc", label: "引擎", path: "src/runtime", confidence: 0.9 },
          { id: "mod:core", kind: "module", layer: "domain", label: "执行核心", path: "src/core", confidence: 0.88 },
          { id: "mod:plugins", kind: "module", layer: "infra", label: "插件层", path: "src/plugins", confidence: 0.86 },
        ],
        edges: [
          { src: "mod:entrypoints", dst: "mod:runtime", type: "import", evidence: { file: "src/entrypoints/cli.ts", line: 38 }, confidence: 0.92, origin: "static" },
          { src: "mod:runtime", dst: "mod:core", type: "call", evidence: { file: "src/runtime/session.ts", line: 142 }, confidence: 0.88, origin: "static" },
          { src: "mod:core", dst: "mod:plugins", type: "call", evidence: { file: "src/core/registry.ts", line: 77 }, confidence: 0.86, origin: "static" },
        ],
        groups: [],
      },
    });
  }

  const sdkId = idBySlug.get("modelcontextprotocol/python-sdk");
  const sdkSha = shaOf("modelcontextprotocol/python-sdk");
  if (sdkId && sdkSha) {
    extraDiagrams.push({
      repoId: sdkId,
      commitSha: sdkSha,
      diagramType: "module_dep",
      ir: {
        version: "ir/v1",
        repoId: sdkId,
        commitSha: sdkSha,
        diagramType: "module_dep",
        nodes: [
          { id: "mod:types", kind: "module", layer: "domain", label: "协议类型", path: "src/mcp/types.py", confidence: 0.9 },
          { id: "mod:transport", kind: "module", layer: "infra", label: "传输层", path: "src/mcp/client", confidence: 0.88 },
        ],
        edges: [
          { src: "mod:types", dst: "mod:transport", type: "import", evidence: { file: "src/mcp/client/session.py", line: 64 }, confidence: 0.85, origin: "static" },
        ],
        groups: [],
      },
    });
  }
  if (extraDiagrams.length > 0) {
    await db.insert(diagramIr).values(extraDiagrams).onConflictDoNothing();
  }

  /* ---- runbooks：vllm A 级（沙箱验证过），harness / python-sdk C 级（静态识别） ---- */
  const runbookRows: Array<typeof runbooks.$inferInsert> = [];
  if (vllmId && vllmSha) {
    runbookRows.push({
      repoId: vllmId,
      commitSha: vllmSha,
      rating: "A",
      failReasons: [],
      steps: [
        {
          order: 1,
          title: "创建 Python 3.11 环境并安装依赖",
          cmd: "uv venv --python 3.11 && uv pip install -e .",
          note: "CUDA 12.4 环境下 torch 走官方 wheel，无需自行编译",
          evidence: "pyproject.toml:1",
        },
        {
          order: 2,
          title: "启动 OpenAI 兼容服务",
          cmd: "vllm serve Qwen/Qwen2.5-7B-Instruct --max-model-len 8192",
          note: "首次启动会下载权重（约 15GB），建议先确认磁盘与 HF_TOKEN",
          evidence: "vllm/entrypoints/cli/serve.py:56",
        },
        {
          order: 3,
          title: "检查 /health 与模型列表",
          cmd: "curl -sf http://127.0.0.1:8000/health && curl -s http://127.0.0.1:8000/v1/models",
          note: null,
          evidence: "vllm/entrypoints/openai/api_server.py:214",
        },
        {
          order: 4,
          title: "发一次 chat 请求",
          cmd: "curl -s http://127.0.0.1:8000/v1/chat/completions -H 'Content-Type: application/json' -d '{\"model\":\"Qwen/Qwen2.5-7B-Instruct\",\"messages\":[{\"role\":\"user\",\"content\":\"hi\"}]}'",
          note: "要流式返回就加 \"stream\": true",
          evidence: "vllm/entrypoints/openai/serving_chat.py:118",
        },
        {
          order: 5,
          title: "确认 KV cache 真的吃到了显存",
          cmd: "nvidia-smi --query-gpu=memory.used --format=csv",
          note: "占用 ≈ 权重 + gpu_memory_utilization × 剩余；数字对不上说明走了 CPU 后端",
          evidence: "vllm/v1/core/block_manager.py:96",
        },
      ],
      env: [
        { key: "VLLM_USE_V1", example: "1", required: false, evidence: "vllm/envs.py:112" },
        { key: "HF_TOKEN", example: "hf_xxx", required: false, evidence: "vllm/transformers_utils/config.py:44" },
        { key: "CUDA_VISIBLE_DEVICES", example: "0,1", required: false, evidence: "vllm/platforms/cuda.py:31" },
      ],
      externalServices: [
        { name: "OpenAI 兼容 API", image: null, port: "8000", required: true },
        { name: "Prometheus 指标（可选）", image: null, port: "8001", required: false },
      ],
      verifyCmd: "curl -sf http://127.0.0.1:8000/health | grep -q ok",
      evidence: [
        { path: "pyproject.toml", line: 1, note: "依赖与 Python 版本下限" },
        { path: "vllm/entrypoints/cli/serve.py", line: 56, note: "serve 子命令参数" },
        { path: "vllm/entrypoints/openai/api_server.py", line: 214, note: "/health 路由" },
      ],
      confidence: 0.93,
      createdAt: at(1),
    });
  }

  const cGrade: Array<{ slug: string; steps: Array<{ order: number; title: string; cmd: string; note: string | null; evidence: string }>; env: Array<{ key: string; example: string; required: boolean; evidence: string }>; failReasons: string[]; confidence: number }> = [
    {
      slug: "openai/codex",
      steps: [
        { order: 1, title: "编译工作区", cmd: "cargo build --release", note: "需要 Rust 1.80+ 与平台 C 工具链", evidence: "Cargo.toml:1" },
        { order: 2, title: "跑测试", cmd: "cargo test --workspace", note: null, evidence: "Cargo.toml:18" },
        { order: 3, title: "启动交互 CLI", cmd: "./target/release/codex --help", note: "静态识别出的入口，未经沙箱验证", evidence: "codex-cli/src/main.rs:42" },
      ],
      env: [{ key: "OPENAI_API_KEY", example: "sk-xxx", required: true, evidence: "core/src/config.rs:31" }],
      failReasons: ["仅静态识别：release 构建耗时与平台差异未验证", "未在沙箱中跑通 CLI 交互，评级上限 C"],
      confidence: 0.46,
    },
    {
      slug: "deepseek-ai/deepseek-harness",
      steps: [
        { order: 1, title: "安装依赖", cmd: "corepack enable && pnpm install", note: "需要 Node 22+，lockfile 与 pnpm 版本绑定", evidence: "package.json:1" },
        { order: 2, title: "跑测试确认基线", cmd: "pnpm test", note: null, evidence: "package.json:14" },
        { order: 3, title: "起本地 CLI", cmd: "pnpm --filter @deepseek/harness dev -- --help", note: "静态识别出的入口，未经沙箱验证", evidence: "src/entrypoints/cli.ts:38" },
      ],
      env: [{ key: "DEEPSEEK_API_KEY", example: "sk-xxx", required: true, evidence: "src/config.ts:22" }],
      failReasons: ["仅静态识别：需要 Node 22 与私有 registry 凭据", "未在沙箱中跑通 dev server，评级上限 C"],
      confidence: 0.42,
    },
    {
      slug: "modelcontextprotocol/python-sdk",
      steps: [
        { order: 1, title: "安装开发依赖", cmd: "uv pip install -e \".[dev]\"", note: "需要 Python 3.10+", evidence: "pyproject.toml:1" },
        { order: 2, title: "跑单元测试", cmd: "pytest -q", note: null, evidence: "pyproject.toml:32" },
        { order: 3, title: "用 inspector 连一个最小 server", cmd: "npx @modelcontextprotocol/inspector python examples/servers/simple-tool/mcp_simple_tool/server.py", note: "静态识别出的示例入口，未验证", evidence: "src/mcp/server/lowlevel/server.py:210" },
      ],
      env: [{ key: "MCP_LOG_LEVEL", example: "debug", required: false, evidence: "src/mcp/shared/session.py:18" }],
      failReasons: ["仅静态识别：examples 目录未随包发布，路径可能变化", "未在沙箱中验证，评级上限 C"],
      confidence: 0.51,
    },
  ];
  for (const item of cGrade) {
    const repoId = idBySlug.get(item.slug);
    const sha = shaOf(item.slug);
    if (!repoId || !sha) continue;
    runbookRows.push({
      repoId,
      commitSha: sha,
      rating: "C",
      failReasons: item.failReasons,
      steps: item.steps,
      env: item.env,
      externalServices: [],
      verifyCmd: null,
      evidence: item.steps.map((s) => ({ path: s.evidence.split(":")[0], line: Number(s.evidence.split(":")[1] ?? 1), note: s.title })),
      confidence: item.confidence,
      createdAt: at(4),
    });
  }
  if (runbookRows.length > 0) {
    await db.insert(runbooks).values(runbookRows).onConflictDoNothing();
  }

  if (vllmId && vllmSha) {
    await db
      .insert(runbookVerifications)
      .values({
        repoId: vllmId,
        commitSha: vllmSha,
        grade: "A",
        sandbox: "e2b",
        result: "HTTP 200 · /health ok，/v1/models 返回 1 个模型，chat 请求 1.8s 内返回",
        steps: [
          { order: 1, title: "安装依赖", status: "pass", durationMs: 412000, output: "installed vllm 0.12.0" },
          { order: 2, title: "启动服务", status: "pass", durationMs: 96000, output: "Uvicorn running on http://127.0.0.1:8000" },
          { order: 3, title: "检查 /health", status: "pass", durationMs: 1200, output: "200 ok" },
          { order: 4, title: "chat 请求", status: "pass", durationMs: 1800, output: "choices[0].message.content non-empty" },
        ],
        verifiedAt: at(1),
      })
      .onConflictDoNothing();
  }

  /* ---- 生态：依赖 / 被依赖数 / 下载量 / 公告 ---- */
  if (vllmId) {
    await db
      .insert(repoDeps)
      .values(VLLM_DEPS.map((d) => ({ repoId: vllmId, parsedAt: at(2), ...d })))
      .onConflictDoNothing();

    await db
      .insert(dependentsCount)
      .values({
        repoId: vllmId,
        source: "ecosyste.ms",
        count: 1842,
        licenseNote: "数据来自 ecosyste.ms（CC BY-SA 4.0）",
        fetchedAt: at(2),
      })
      .onConflictDoNothing();

    await db
      .insert(packageMetrics)
      .values({
        repoId: vllmId,
        ecosystem: "pypi",
        packageName: "vllm",
        downloads30d: 4_820_000,
        source: "pypistats",
        fetchedAt: at(2),
        raw: { lastMonth: 4_820_000, lastWeek: 1_180_000 },
      })
      .onConflictDoNothing();

    await db
      .insert(advisories)
      .values([
        { ...ADV_TORCH, publishedAt: at(20), fetchedAt: at(2) },
        { ...ADV_TRANSFORMERS, publishedAt: at(6), fetchedAt: at(2) },
      ])
      .onConflictDoNothing();

    await db
      .insert(repoAdvisories)
      .values([
        // torch 已在 resolvedVersion 2.4.0 修掉 → patched
        { repoId: vllmId, advisoryId: ADV_TORCH.id, affected: false, patchedIn: "2.4.0", status: "patched", checkedAt: at(2) },
        // transformers 4.45.2 仍落在受影响区间 → affected
        { repoId: vllmId, advisoryId: ADV_TRANSFORMERS.id, affected: true, patchedIn: null, status: "affected", checkedAt: at(2) },
      ])
      .onConflictDoNothing();
  }

  /* ---- 贡献者与 90 天聚合 ---- */
  if (vllmId) {
    const people: Array<{ login: string; commits: number; first: number; last: number }> = [
      { login: "WoosukKwon", commits: 3120, first: 1100, last: 2 },
      { login: "zhuohan123", commits: 2140, first: 1080, last: 3 },
      { login: "youkaichao", commits: 1860, first: 900, last: 1 },
      { login: "comaniac", commits: 940, first: 820, last: 5 },
      { login: "simon-mo", commits: 610, first: 760, last: 9 },
    ];
    await db
      .insert(contributors)
      .values(
        people.map((p) => ({
          repoId: vllmId,
          login: p.login,
          avatarUrl: `https://avatars.githubusercontent.com/${p.login}`,
          commits: p.commits,
          firstCommitAt: at(p.first),
          lastCommitAt: at(p.last),
        })),
      )
      .onConflictDoNothing();

    await db
      .insert(contributorStats)
      .values({
        repoId: vllmId,
        windowStart: day(90),
        totalContributors: 1240,
        commits90d: 11280,
        active90d: 96,
        busFactor: 2.4,
        top1Share: 0.18,
        prMergeMedianH: 26.5,
        firstResponseMedianH: 4.2,
        computedAt: at(1),
      })
      .onConflictDoNothing();
  }

  /* ---- release 人话摘要（vllm 最近 2 个） ---- */
  if (vllmId) {
    const relRows = await db
      .select({ id: releases.id, tag: releases.tag })
      .from(releases)
      .where(and(eq(releases.repoId, vllmId), inArray(releases.tag, ["v0.12.0", "v0.11.2"])))
      .orderBy(asc(releases.publishedAt));
    const idByTag = new Map(relRows.map((r) => [r.tag, r.id]));

    const summaryRows: Array<typeof releaseSummaries.$inferInsert> = [];
    const major = idByTag.get("v0.12.0");
    if (major) {
      summaryRows.push({
        releaseId: major,
        summary1l: "默认启用 V1 引擎，调度器接口改名；升级前必须同步改调度扩展点",
        highlights: [
          "默认 V1 引擎（新一代调度与 KV cache 管理层）",
          "Scheduler 接口由 schedule() 改为 step()，自定义调度器需迁移",
          "PagedAttention 显存回收修复，长上下文场景碎片显著下降",
        ],
        breakingDetails: {
          migrationNote: "自定义调度器/Worker 扩展需要把 schedule() 换成 step()，并按 SchedulerOutput 组装批次；旧接口保留一个版本后移除。",
          points: ["调度接口改名", "EngineCore 启动参数新增 v1 默认值"],
        },
        perfNumbers: [
          { area: "吞吐（Qwen2.5-7B, 128 并发）", before: "2850 tok/s", after: "3120 tok/s" },
          { area: "首 token 延迟 P50", before: "82ms", after: "74ms" },
        ],
        model: "deepseek-chat",
        costUsd: 0.004,
        status: "final",
        createdAt: at(2),
      });
    }
    const patch = idByTag.get("v0.11.2");
    if (patch) {
      summaryRows.push({
        releaseId: patch,
        summary1l: "修掉 torch.load 权重加载的安全公告（GHSA-8p5q-3h4w-9c6m），无 API 变化",
        highlights: ["权重加载改走安全反序列化路径", "无对外 API 变更，可直接替换升级"],
        breakingDetails: null,
        perfNumbers: [],
        model: "deepseek-chat",
        costUsd: 0.002,
        status: "final",
        createdAt: at(9),
      });
    }
    if (summaryRows.length > 0) {
      await db.insert(releaseSummaries).values(summaryRows).onConflictDoNothing();
    }

    /* ---- 事件流：release / advisory / star / commit ---- */
    await db
      .insert(repoEvents)
      .values([
        { repoId: vllmId, type: "release", payload: { tag: "v0.12.0", breaking: true }, occurredAt: at(2), dedupeKey: `${vllmId}:release:v0.12.0` },
        { repoId: vllmId, type: "release", payload: { tag: "v0.11.2" }, occurredAt: at(9), dedupeKey: `${vllmId}:release:v0.11.2` },
        { repoId: vllmId, type: "advisory", payload: { id: ADV_TORCH.id, severity: "high", status: "patched" }, occurredAt: at(6), dedupeKey: `${vllmId}:advisory:${ADV_TORCH.id}` },
        { repoId: vllmId, type: "advisory", payload: { id: ADV_TRANSFORMERS.id, severity: "moderate", status: "affected" }, occurredAt: at(6), dedupeKey: `${vllmId}:advisory:${ADV_TRANSFORMERS.id}` },
        { repoId: vllmId, type: "star", payload: { stars: 98_000, milestone: "98k" }, occurredAt: at(5), dedupeKey: `${vllmId}:star:98000` },
        { repoId: vllmId, type: "commit", payload: { count: 120, window: "1d" }, occurredAt: at(1), dedupeKey: `${vllmId}:commit:${day(1)}` },
      ])
      .onConflictDoNothing();
  }

  /* ---- README 文档块（5–6 块；译文由翻译任务生成，种子只写原文） ---- */
  if (vllmId && vllmSha) {
    const blocks: Array<{ heading: string; sourceText: string }> = [
      {
        heading: "vLLM: Easy, Fast, and Cheap LLM Serving",
        sourceText:
          "vLLM is a fast and easy-to-use library for LLM inference and serving.\n\nOriginally developed in the Sky Computing Lab at UC Berkeley, vLLM has grown into a community-driven project with contributions from many institutions and companies. 中文一句话：它把「显存浪费」当成第一性问题来解决。",
      },
      {
        heading: "Key features / 核心特性",
        sourceText:
          "- PagedAttention: KV cache 按块管理，显存浪费从 60%+ 降到个位数百分比。\n- Continuous batching: 请求级动态批处理，吞吐随并发线性上升。\n- OpenAI-compatible API server: 换掉 base_url 即可迁移。\n- Quantization & LoRA support: AWQ / GPTQ / FP8 / LoRA adapter 均已内置。",
      },
      {
        heading: "Getting started / 快速开始",
        sourceText:
          "Install with pip:\n\n    pip install vllm\n\nStart an OpenAI-compatible server:\n\n    vllm serve Qwen/Qwen2.5-7B-Instruct\n\nThe server listens on http://localhost:8000 by default; check /health before sending traffic. 首次启动会下载权重，注意设置 HF_TOKEN。",
      },
      {
        heading: "Architecture overview / 架构",
        sourceText:
          "Client → entrypoints (OpenAI protocol) → EngineCore → Scheduler/BlockManager → GPU Worker → token stream back to client.\n\n请求路径上只有一次显式序列化，其余都是消息传递；所以改调度策略时不需要动 HTTP 层。",
      },
      {
        heading: "Hardware requirements / 硬件要求",
        sourceText:
          "GPU: compute capability 7.0 or higher (Volta+, T4, A100, H100, MI200+).\nPython: 3.9–3.12. OS: Linux (recommended); macOS/Windows 仅支持 CPU 后端演示。\n\n显存估算：参数显存 ≈ 2 bytes/param（FP16），KV cache 另计，可用 --gpu-memory-utilization 控制上限。",
      },
      {
        heading: "Contributing / 参与贡献",
        sourceText:
          "We welcome contributions! Please open an issue first for large changes, then follow docs/contributing/README.md for the dev environment and lint/test commands.\n\n提交前务必跑 pytest tests/v1/core 覆盖调度相关改动。",
      },
    ];
    await db
      .insert(docBlocks)
      .values(
        blocks.map((b, i) => ({
          repoId: vllmId,
          path: "README.md",
          commitSha: vllmSha,
          blockIndex: i,
          heading: b.heading,
          blockHash: `vllm-readme-${vllmSha.slice(0, 8)}-${i}`,
          sourceText: b.sourceText,
          astMeta: { lang: /[\u4e00-\u9fa5]/.test(b.sourceText) ? "mixed" : "en", words: b.sourceText.split(/\s+/).length },
        })),
      )
      .onConflictDoNothing();
  }
}
