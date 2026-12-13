/**
 * M1 榜单演示数据：与 packages/shared/src/ranking.ts 契约同形。
 * 只在后端不可达 / 响应形状不可用时使用，页面必须同时显示「演示数据」徽标。
 * 数字取自 prototype/data-repos.js（同一套演示口径），便于与原型对照。
 */
import type { RankingBoard, RankingItem, RankingResponse, SeriesPoint, ScoringMeta } from "./ranking";
import { BOARD_META, SCORING_META } from "./ranking";

export const DEMO_AS_OF = "2026-12-13T14:00:00.000Z";

/** 原型 spark 序列是「千 star」单位，这里转成绝对 star 数并生成每周日期 */
function weeklySeries(thousands: number[]): SeriesPoint[] {
  const end = Date.UTC(2026, 11, 13);
  return thousands.map((v, i) => {
    const daysAgo = (thousands.length - 1 - i) * 7;
    return {
      dt: new Date(end - daysAgo * 86_400_000).toISOString().slice(0, 10),
      stars: Math.round(v * 1000),
    };
  });
}

/** 排序分（与契约同一公式，仅用于演示数据自洽；展示用 growth7d 另行给出） */
function shrunk(delta: number, base: number, confidence: number): number {
  return (delta / Math.pow(Math.max(base, 0) + 500, 0.6)) * confidence;
}

type Seed = {
  slug: string;
  desc: string;
  lang: string;
  stars: number;
  forks: number;
  issues: number;
  d7: number;
  d30: number;
  health: number;
  learn: number;
  run: "A" | "B" | "C" | "D";
  conf: number;
  cats: string[];
  why: { k: string; v: string; pct: number }[];
  spark: number[];
  archived?: boolean;
  repoId: number;
};

const SEEDS: Seed[] = [
  {
    slug: "vllm-project/vllm",
    desc: "高吞吐 LLM 推理引擎：PagedAttention 分页 KV cache + 连续批处理",
    lang: "Python",
    stars: 98700,
    forks: 13200,
    issues: 1280,
    d7: 6900,
    d30: 21500,
    health: 95,
    learn: 87,
    run: "A",
    conf: 0.93,
    cats: ["llm", "infra"],
    why: [
      { k: "7 日增长", v: "+6.9k（+7.5%）", pct: 98 },
      { k: "发布节奏", v: "近 12 月 14 个 release", pct: 96 },
    ],
    spark: [88.4, 89.2, 89.9, 90.6, 91.4, 92.0, 92.9, 94.1, 95.3, 96.4, 97.5, 98.7],
    repoId: 1,
  },
  {
    slug: "openai/codex",
    desc: "在终端运行的轻量编码 Agent（Rust 实现，沙箱执行）",
    lang: "Rust",
    stars: 138400,
    forks: 15300,
    issues: 940,
    d7: 8600,
    d30: 26000,
    health: 88,
    learn: 82,
    run: "B",
    conf: 0.9,
    cats: ["agent", "tool"],
    why: [
      { k: "7 日增长", v: "+8.6k（+6.6%）", pct: 98 },
      { k: "commit 活跃", v: "90 天 42 周活跃", pct: 94 },
    ],
    spark: [121, 123.5, 125.8, 127.6, 129.2, 130.9, 132.4, 134.0, 135.2, 136.5, 137.5, 138.4],
    repoId: 2,
  },
  {
    slug: "deepseek-ai/deepseek-harness",
    desc: "插件化 Agent harness：核心极简，能力全部经 registry 扩展",
    lang: "TypeScript",
    stars: 28600,
    forks: 3100,
    issues: 210,
    d7: 9400,
    d30: 18700,
    health: 84,
    learn: 78,
    run: "B",
    conf: 0.82,
    cats: ["agent", "llm"],
    why: [
      { k: "7 日增长", v: "+9.4k（+48.9%）", pct: 99 },
      { k: "release 频率", v: "两周 6 个版本", pct: 98 },
    ],
    spark: [8.9, 10.2, 11.8, 13.5, 15.1, 16.8, 18.4, 20.1, 22.3, 24.0, 26.1, 28.6],
    repoId: 3,
  },
  {
    slug: "langchain-ai/langgraph",
    desc: "Pregel/BSP 图执行 + checkpoint 持久化的 Agent 运行时",
    lang: "Python",
    stars: 46200,
    forks: 5200,
    issues: 260,
    d7: 3100,
    d30: 9800,
    health: 90,
    learn: 84,
    run: "A",
    conf: 0.91,
    cats: ["agent", "infra"],
    why: [
      { k: "7 日增长", v: "+3.1k（+7.2%）", pct: 93 },
      { k: "社区活跃", v: "参与人数 P88", pct: 88 },
    ],
    spark: [35.1, 35.8, 36.4, 37.2, 37.9, 38.7, 39.6, 40.5, 41.6, 42.9, 44.5, 46.2],
    repoId: 4,
  },
  {
    slug: "openclaw/openclaw",
    desc: "自托管个人 Agent 网关：channels × plugins × skills",
    lang: "TypeScript",
    stars: 68900,
    forks: 5400,
    issues: 890,
    d7: 11200,
    d30: 34000,
    health: 76,
    learn: 72,
    run: "B",
    conf: 0.78,
    cats: ["agent", "tool"],
    why: [
      { k: "7 日增长", v: "+11.2k（+19.4%）", pct: 99 },
      { k: "issue 首响应", v: "中位 4h", pct: 97 },
    ],
    spark: [21.5, 24.1, 27.3, 30.4, 33.9, 37.5, 41.8, 46.6, 51.7, 57.4, 63.2, 68.9],
    repoId: 5,
  },
  {
    slug: "browser-use/browser-use",
    desc: "让 Agent 操作浏览器的最短路径",
    lang: "Python",
    stars: 72400,
    forks: 6100,
    issues: 410,
    d7: 5300,
    d30: 15600,
    health: 83,
    learn: 80,
    run: "B",
    conf: 0.88,
    cats: ["agent", "tool"],
    why: [
      { k: "7 日增长", v: "+5.3k（+7.9%）", pct: 96 },
      { k: "社区活跃", v: "Discussions P90", pct: 90 },
    ],
    spark: [52.3, 53.6, 54.9, 56.2, 57.8, 59.3, 61.0, 62.9, 64.7, 66.5, 68.9, 72.4],
    repoId: 6,
  },
  {
    slug: "modelcontextprotocol/servers",
    desc: "MCP 官方参考服务器集合（文件 / Git / DB / 搜索…）",
    lang: "TypeScript",
    stars: 92400,
    forks: 9800,
    issues: 520,
    d7: 2800,
    d30: 8100,
    health: 91,
    learn: 79,
    run: "A",
    conf: 0.94,
    cats: ["mcp", "infra"],
    why: [
      { k: "使用度", v: "生态引用 P96", pct: 96 },
      { k: "社区活跃", v: "参与人数 P95", pct: 95 },
    ],
    spark: [78.2, 78.9, 79.7, 80.4, 81.2, 82.1, 83.0, 84.2, 85.6, 87.0, 89.1, 92.4],
    repoId: 7,
  },
  {
    slug: "ollama/ollama",
    desc: "本地运行大模型：一条命令拉取 / 运行 / 服务化",
    lang: "Go",
    stars: 152300,
    forks: 12600,
    issues: 1600,
    d7: 4200,
    d30: 12300,
    health: 94,
    learn: 85,
    run: "A",
    conf: 0.95,
    cats: ["llm", "tool"],
    why: [
      { k: "使用度", v: "生态引用 P99", pct: 99 },
      { k: "发布节奏", v: "近 12 月 11 个 release", pct: 94 },
    ],
    spark: [128.5, 129.8, 131.4, 133.0, 134.9, 136.8, 138.9, 141.2, 143.6, 146.1, 149.0, 152.3],
    repoId: 8,
  },
  {
    slug: "n8n-io/n8n",
    desc: "可视化工作流自动化：400+ 节点，可自托管",
    lang: "TypeScript",
    stars: 136800,
    forks: 38900,
    issues: 2100,
    d7: 3900,
    d30: 11200,
    health: 89,
    learn: 80,
    run: "A",
    conf: 0.92,
    cats: ["automation", "tool"],
    why: [
      { k: "使用度", v: "生态引用 P95", pct: 95 },
      { k: "commit 活跃", v: "90 天 52 周活跃", pct: 97 },
    ],
    spark: [113.2, 115.0, 117.1, 119.4, 121.8, 124.0, 126.3, 128.4, 130.5, 132.8, 134.7, 136.8],
    repoId: 9,
  },
  {
    slug: "sgl-project/sglang",
    desc: "结构化生成 + RadixAttention 的高性能推理框架",
    lang: "Python",
    stars: 39700,
    forks: 3600,
    issues: 680,
    d7: 3100,
    d30: 9400,
    health: 90,
    learn: 83,
    run: "B",
    conf: 0.9,
    cats: ["llm", "infra"],
    why: [
      { k: "7 日增长", v: "+3.1k（+8.5%）", pct: 95 },
      { k: "发布节奏", v: "近 12 月 12 个 release", pct: 90 },
    ],
    spark: [28.8, 29.4, 30.1, 30.9, 31.7, 32.5, 33.4, 34.4, 35.5, 36.7, 38.0, 39.7],
    repoId: 10,
  },
  {
    slug: "huggingface/transformers",
    desc: "Python 深度学习模型库：模型定义 + 预训练权重生态",
    lang: "Python",
    stars: 148200,
    forks: 29800,
    issues: 1900,
    d7: 2100,
    d30: 6300,
    health: 97,
    learn: 88,
    run: "B",
    conf: 0.96,
    cats: ["llm", "infra"],
    why: [
      { k: "使用度", v: "生态引用 P99", pct: 99 },
      { k: "健康度", v: "P99", pct: 99 },
    ],
    spark: [139.8, 140.6, 141.5, 142.4, 143.2, 144.1, 145.0, 145.9, 146.7, 147.3, 147.8, 148.2],
    repoId: 11,
  },
  {
    slug: "mendableai/firecrawl",
    desc: "把任意网站转成 LLM 可用的 markdown / 结构化数据",
    lang: "TypeScript",
    stars: 52100,
    forks: 3900,
    issues: 300,
    d7: 4400,
    d30: 13900,
    health: 81,
    learn: 77,
    run: "B",
    conf: 0.86,
    cats: ["tool", "agent"],
    why: [
      { k: "7 日增长", v: "+4.4k（+9.2%）", pct: 97 },
      { k: "社区活跃", v: "参与人数 P92", pct: 92 },
    ],
    spark: [36.4, 37.6, 38.9, 40.2, 41.6, 43.1, 44.6, 46.2, 47.9, 49.3, 50.7, 52.1],
    repoId: 12,
  },
];

const ITEMS: RankingItem[] = SEEDS.map((s) => {
  const owner = s.slug.split("/")[0];
  return {
    repoId: s.repoId,
    fullName: s.slug,
    description: s.desc,
    primaryLanguage: s.lang,
    archived: s.archived === true,
    tier: s.conf >= 0.85 ? "A" : "B",
    stars: s.stars,
    forks: s.forks,
    openIssues: s.issues,
    starsDelta7d: s.d7,
    starsDelta30d: s.d30,
    growth7d: s.d7 / Math.max(s.stars - s.d7, 100),
    shrunk7d: shrunk(s.d7, s.stars - s.d7, 1),
    confidence: s.conf,
    rankScore: shrunk(s.d7, s.stars - s.d7, s.conf),
    healthScore: s.health,
    learnScore: s.learn,
    runGrade: s.run,
    categories: s.cats,
    series: weeklySeries(s.spark),
    why: s.why.map((w) => ({ key: w.k, label: w.k, value: w.v, percentile: w.pct })),
  };
});

/** 各榜成员与顺序（与 prototype BOARD_DEFS.order 一致） */
const BOARD_ORDER: Record<RankingBoard, string[]> = {
  trending_d1: [
    "vllm-project/vllm",
    "openai/codex",
    "deepseek-ai/deepseek-harness",
    "openclaw/openclaw",
    "browser-use/browser-use",
    "mendableai/firecrawl",
  ],
  trending_d7: [
    "openclaw/openclaw",
    "deepseek-ai/deepseek-harness",
    "openai/codex",
    "vllm-project/vllm",
    "browser-use/browser-use",
    "mendableai/firecrawl",
    "sgl-project/sglang",
    "langchain-ai/langgraph",
  ],
  fastest: [
    "deepseek-ai/deepseek-harness",
    "openclaw/openclaw",
    "mendableai/firecrawl",
    "sgl-project/sglang",
    "browser-use/browser-use",
    "vllm-project/vllm",
    "langchain-ai/langgraph",
    "openai/codex",
  ],
  most_used: [
    "huggingface/transformers",
    "ollama/ollama",
    "modelcontextprotocol/servers",
    "n8n-io/n8n",
    "vllm-project/vllm",
    "langchain-ai/langgraph",
  ],
  new: [
    "openclaw/openclaw",
    "deepseek-ai/deepseek-harness",
    "mendableai/firecrawl",
    "browser-use/browser-use",
  ],
  active: [
    "n8n-io/n8n",
    "vllm-project/vllm",
    "huggingface/transformers",
    "openai/codex",
    "langchain-ai/langgraph",
    "ollama/ollama",
    "modelcontextprotocol/servers",
  ],
};

export function demoRanking(board: RankingBoard): RankingResponse {
  const bySlug = new Map(ITEMS.map((i) => [i.fullName, i]));
  const items = BOARD_ORDER[board]
    .map((slug) => bySlug.get(slug))
    .filter((i): i is RankingItem => !!i);
  return {
    board,
    asOf: DEMO_AS_OF,
    source: "demo",
    scoring: SCORING_META as ScoringMeta,
    items,
  };
}

/** 首页「今日增长最快」演示 Top5 */
export function demoMovers(limit = 5): RankingResponse {
  const base = demoRanking("trending_d7");
  return { ...base, items: base.items.slice(0, limit) };
}

export function demoNewItems(): RankingItem[] {
  return demoRanking("new").items;
}

export const DEMO_META = {
  repos: 12486,
  eventsToday: 1284,
  deepDives: 3210,
  successRate: 99.4,
  asOf: DEMO_AS_OF,
};

/** 首页「AI 组织雷达」：白名单静态展示（GitHub 组织公开信息，不随榜单变化） */
export const DEMO_ORGS = [
  { name: "deepseek-ai", label: "DeepSeek", repos: 38, today: "deepseek-harness v0.9.2 发布（harness 插件 API 稳定）", tag: "模型 / Agent" },
  { name: "openai", label: "OpenAI", repos: 61, today: "codex v0.42.0：新增 MCP 工具审批流", tag: "Agent" },
  { name: "anthropics", label: "Anthropic", repos: 24, today: "claude-cookbooks 新增 RAG eval 章节", tag: "模型" },
  { name: "QwenLM", label: "Qwen", repos: 47, today: "Qwen3-Embedding 权重开放，配套 SDK 更新", tag: "模型" },
  { name: "modelcontextprotocol", label: "MCP", repos: 12, today: "servers 仓库新增 3 个官方 server", tag: "协议" },
] as const;

export const BOARD_LABEL = Object.fromEntries(
  (Object.keys(BOARD_META) as RankingBoard[]).map((b) => [b, BOARD_META[b].label]),
) as Record<RankingBoard, string>;
