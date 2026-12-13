/* ================= GitAtlas 原型数据集（演示数据，接口与真实采集一致） ================= */

const ORGS = [
  { name: "deepseek-ai", label: "DeepSeek", repos: 38, today: "deepseek-harness v0.9.2 发布（harness 插件 API 稳定）", tag: "模型/Agent" },
  { name: "openai", label: "OpenAI", repos: 61, today: "codex v0.42.0：新增 MCP 工具审批流", tag: "Agent" },
  { name: "anthropics", label: "Anthropic", repos: 24, today: "claude-cookbooks 新增 RAG eval 章节", tag: "模型" },
  { name: "QwenLM", label: "Qwen", repos: 47, today: "Qwen3-Embedding 权重开放，配套 SDK 更新", tag: "模型" },
  { name: "modelcontextprotocol", label: "MCP", repos: 12, today: "servers 仓库新增 3 个官方 server", tag: "协议" },
];

const REPOS = [
  { slug:"vllm-project/vllm", name:"vllm", owner:"vllm-project", desc:"高吞吐 LLM 推理引擎：PagedAttention 分页 KV cache + 连续批处理", lang:"Python", stars:98700, forks:13200, issues:1280, contrib:320,
    d1:950, d7:6900, d30:21500, tier:"A", health:95, learn:87, run:"A", conf:.93,
    topics:["llm","inference","cuda","serving"], cats:["llm","infra"], created:"2023-02-09",
    why:[{k:"7 日增长",v:"+6.9k（+7.5%）",pct:98},{k:"发布节奏",v:"近 12 月 14 个 release",pct:96}],
    spark:[88.4,89.2,89.9,90.6,91.4,92.0,92.9,94.1,95.3,96.4,97.5,98.7] },
  { slug:"openai/codex", name:"codex", owner:"openai", desc:"在终端运行的轻量编码 Agent（Rust 实现，沙箱执行）", lang:"Rust", stars:138400, forks:15300, issues:940, contrib:210,
    d1:1100, d7:8600, d30:26000, tier:"A", health:88, learn:82, run:"B", conf:.90,
    topics:["agent","cli","rust","coding"], cats:["agent","tool"], created:"2025-04-16",
    why:[{k:"7 日增长",v:"+8.6k（+6.6%）",pct:98},{k:"commit 活跃",v:"90 天 42 周活跃",pct:94}],
    spark:[121,123.5,125.8,127.6,129.2,130.9,132.4,134.0,135.2,136.5,137.5,138.4] },
  { slug:"deepseek-ai/deepseek-harness", name:"deepseek-harness", owner:"deepseek-ai", desc:"插件化 Agent harness：核心极简，能力全部经 registry 扩展", lang:"TypeScript", stars:28600, forks:3100, issues:210, contrib:88,
    d1:1600, d7:9400, d30:18700, tier:"A", health:84, learn:78, run:"B", conf:.82,
    topics:["agent","plugin","mcp"], cats:["agent","llm"], created:"2026-10-02",
    why:[{k:"7 日增长",v:"+9.4k（+48.9%）",pct:99},{k:"release 频率",v:"两周 6 个版本",pct:98}],
    spark:[8.9,10.2,11.8,13.5,15.1,16.8,18.4,20.1,22.3,24.0,26.1,28.6] },
  { slug:"langchain-ai/langgraph", name:"langgraph", owner:"langchain-ai", desc:"Pregel/BSP 图执行 + checkpoint 持久化的 Agent 运行时", lang:"Python", stars:46200, forks:5200, issues:260, contrib:340,
    d1:430, d7:3100, d30:9800, tier:"B", health:90, learn:84, run:"A", conf:.91,
    topics:["agent","graph","orchestration"], cats:["agent","infra"], created:"2023-12-01",
    why:[{k:"7 日增长",v:"+3.1k（+7.2%）",pct:93},{k:"社区活跃",v:"参与人数 P88",pct:88}],
    spark:[35.1,35.8,36.4,37.2,37.9,38.7,39.6,40.5,41.6,42.9,44.5,46.2] },
  { slug:"openclaw/openclaw", name:"openclaw", owner:"openclaw", desc:"自托管个人 Agent 网关：channels × plugins × skills", lang:"TypeScript", stars:68900, forks:5400, issues:890, contrib:460,
    d1:1900, d7:11200, d30:34000, tier:"A", health:76, learn:72, run:"B", conf:.78,
    topics:["agent","gateway","self-hosted"], cats:["agent","tool"], created:"2026-08-18",
    why:[{k:"7 日增长",v:"+11.2k（+19.4%）",pct:99},{k:"issue 首响应",v:"中位 4h",pct:97}],
    spark:[21.5,24.1,27.3,30.4,33.9,37.5,41.8,46.6,51.7,57.4,63.2,68.9] },
  { slug:"browser-use/browser-use", name:"browser-use", owner:"browser-use", desc:"让 Agent 操作浏览器的最短路径", lang:"Python", stars:72400, forks:6100, issues:410, contrib:290,
    d1:720, d7:5300, d30:15600, tier:"A", health:83, learn:80, run:"B", conf:.88,
    topics:["agent","browser","automation"], cats:["agent","tool"], created:"2026-08-30",
    why:[{k:"7 日增长",v:"+5.3k（+7.9%）",pct:96},{k:"社区活跃",v:"Discussions P90",pct:90}],
    spark:[52.3,53.6,54.9,56.2,57.8,59.3,61.0,62.9,64.7,66.5,68.9,72.4] },
  { slug:"modelcontextprotocol/servers", name:"servers", owner:"modelcontextprotocol", desc:"MCP 官方参考服务器集合（文件/Git/DB/搜索…）", lang:"TypeScript", stars:92400, forks:9800, issues:520, contrib:380,
    d1:210, d7:2800, d30:8100, tier:"A", health:91, learn:79, run:"A", conf:.94,
    topics:["mcp","protocol","servers"], cats:["mcp","infra"], created:"2024-11-19",
    why:[{k:"使用度",v:"生态引用 P96",pct:96},{k:"社区活跃",v:"参与人数 P95",pct:95}],
    spark:[78.2,78.9,79.7,80.4,81.2,82.1,83.0,84.2,85.6,87.0,89.1,92.4] },
  { slug:"ollama/ollama", name:"ollama", owner:"ollama", desc:"本地运行大模型：一条命令拉取/运行/服务化", lang:"Go", stars:152300, forks:12600, issues:1600, contrib:280,
    d1:380, d7:4200, d30:12300, tier:"A", health:94, learn:85, run:"A", conf:.95,
    topics:["llm","local","gguf"], cats:["llm","tool"], created:"2023-06-26",
    why:[{k:"使用度",v:"生态引用 P99",pct:99},{k:"发布节奏",v:"近 12 月 11 个 release",pct:94}],
    spark:[128.5,129.8,131.4,133.0,134.9,136.8,138.9,141.2,143.6,146.1,149.0,152.3] },
  { slug:"n8n-io/n8n", name:"n8n", owner:"n8n-io", desc:"可视化工作流自动化：400+ 节点，可自托管", lang:"TypeScript", stars:136800, forks:38900, issues:2100, contrib:900,
    d1:350, d7:3900, d30:11200, tier:"A", health:89, learn:80, run:"A", conf:.92,
    topics:["automation","workflow","self-hosted"], cats:["automation","tool"], created:"2019-06-22",
    why:[{k:"使用度",v:"生态引用 P95",pct:95},{k:"commit 活跃",v:"90 天 52 周活跃",pct:97}],
    spark:[113.2,115.0,117.1,119.4,121.8,124.0,126.3,128.4,130.5,132.8,134.7,136.8] },
  { slug:"sgl-project/sglang", name:"sglang", owner:"sgl-project", desc:"结构化生成 + RadixAttention 的高性能推理框架", lang:"Python", stars:39700, forks:3600, issues:680, contrib:240,
    d1:310, d7:3100, d30:9400, tier:"A", health:90, learn:83, run:"B", conf:.90,
    topics:["llm","inference","radix-attention"], cats:["llm","infra"], created:"2024-01-08",
    why:[{k:"7 日增长",v:"+3.1k（+8.5%）",pct:95},{k:"发布节奏",v:"近 12 月 12 个 release",pct:90}],
    spark:[28.8,29.4,30.1,30.9,31.7,32.5,33.4,34.4,35.5,36.7,38.0,39.7] },
  { slug:"huggingface/transformers", name:"transformers", owner:"huggingface", desc:"Python 深度学习模型库：模型定义 + 预训练权重生态", lang:"Python", stars:148200, forks:29800, issues:1900, contrib:2400,
    d1:180, d7:2100, d30:6300, tier:"A", health:97, learn:88, run:"B", conf:.96,
    topics:["transformers","deep-learning","nlp"], cats:["llm","infra"], created:"2018-10-29",
    why:[{k:"使用度",v:"生态引用 P99",pct:99},{k:"健康度",v:"P99",pct:99}],
    spark:[139.8,140.6,141.5,142.4,143.2,144.1,145.0,145.9,146.7,147.3,147.8,148.2] },
  { slug:"mendableai/firecrawl", name:"firecrawl", owner:"mendableai", desc:"把任意网站转成 LLM 可用的 markdown / 结构化数据", lang:"TypeScript", stars:52100, forks:3900, issues:300, contrib:160,
    d1:610, d7:4400, d30:13900, tier:"A", health:81, learn:77, run:"B", conf:.86,
    topics:["crawler","llm","markdown"], cats:["tool","agent"], created:"2026-07-11",
    why:[{k:"7 日增长",v:"+4.4k（+9.2%）",pct:97},{k:"社区活跃",v:"参与人数 P92",pct:92}],
    spark:[36.4,37.6,38.9,40.2,41.6,43.1,44.6,46.2,47.9,49.3,50.7,52.1] },
];

const BOARD_DEFS = {
  trending_d1: { label:"今日热门", desc:"0.5×增长百分位 + 0.2×commit 活跃 + 0.15×release 活跃 + 0.15×社区活跃；每小时重算", order:["vllm-project/vllm","openai/codex","deepseek-ai/deepseek-harness","openclaw/openclaw","browser-use/browser-use","mendableai/firecrawl"] },
  trending_d7: { label:"7 日最快增长", desc:"7 日窗口收缩增长率；排除归档与可信度 C<0.4", order:["openclaw/openclaw","deepseek-ai/deepseek-harness","openai/codex","vllm-project/vllm","browser-use/browser-use","mendableai/firecrawl","sgl-project/sglang","langchain-ai/langgraph"] },
  fastest:    { label:"增长最快（30d）", desc:"30 天 rank_score_growth；star ≥ 500，排除 C<0.5", order:["deepseek-ai/deepseek-harness","openclaw/openclaw","mendableai/firecrawl","sgl-project/sglang","browser-use/browser-use","vllm-project/vllm","langchain-ai/langgraph","openai/codex"] },
  most_used:  { label:"使用最广", desc:"usage_score：被依赖 + 下载量 + 生态引用（≥2 个代理指标可用）", order:["huggingface/transformers","ollama/ollama","modelcontextprotocol/servers","n8n-io/n8n","vllm-project/vllm","langchain-ai/langgraph"] },
  new:        { label:"新项目", desc:"0.4×增长 + 0.3×可学习性 + 0.3×健康；创建 ≤ 180 天，star ≥ 100", order:["openclaw/openclaw","deepseek-ai/deepseek-harness","mendableai/firecrawl","browser-use/browser-use"] },
  active:     { label:"最活跃", desc:"commit + PR + issue + release 的 90 天加权；排除归档", order:["n8n-io/n8n","vllm-project/vllm","huggingface/transformers","openai/codex","langchain-ai/langgraph","ollama/ollama","modelcontextprotocol/servers"] },
};

const TASKS = [
  { name:"repo-snapshot", cron:"0 3 * * * · Top5k 每 6h", ok:99.8, fail:2, backlog:0, last:"03:00", next:"明日 03:00", quota:"12,480 / 30,000" },
  { name:"star-history", cron:"0 4 * * * 增量", ok:100, fail:0, backlog:0, last:"04:00", next:"明日 04:00", quota:"40 页" },
  { name:"releases", cron:"*/15 * * * *", ok:99.9, fail:1, backlog:12, last:"3 分钟前", next:"12 分钟后", quota:"820 / 5,000" },
  { name:"commits-stats", cron:"0 * * * *", ok:99.4, fail:3, backlog:0, last:"41 分钟前", next:"19 分钟后", quota:"4,100 pts" },
  { name:"issues-prs", cron:"0 * * * *", ok:99.1, fail:5, backlog:0, last:"41 分钟前", next:"19 分钟后", quota:"3,760 pts" },
  { name:"contributors", cron:"0 5 * * 1", ok:100, fail:0, backlog:0, last:"周一 05:00", next:"周一 05:00", quota:"—" },
  { name:"manifest-deps", cron:"事件 + 0 6 * * 1 兜底", ok:98.6, fail:4, backlog:2, last:"2 小时前", next:"事件驱动", quota:"—" },
  { name:"dependents", cron:"0 5 * * *", ok:97.8, fail:7, backlog:0, last:"05:00", next:"明日 05:00", quota:"ecosyste.ms" },
  { name:"pkg-downloads", cron:"30 5 * * *", ok:99.2, fail:1, backlog:0, last:"05:30", next:"明日 05:30", quota:"npm/PyPI" },
  { name:"advisories", cron:"0 6 * * *", ok:100, fail:0, backlog:0, last:"06:00", next:"明日 06:00", quota:"OSV + GHSA" },
  { name:"hf-models", cron:"0 * * * *", ok:99.7, fail:1, backlog:0, last:"38 分钟前", next:"22 分钟后", quota:"HF API" },
  { name:"rankings-recompute", cron:"0 * * * *", ok:100, fail:0, backlog:0, last:"14:00", next:"15:00", quota:"144 ms" },
  { name:"metrics-rollup", cron:"0 2 * * *", ok:100, fail:0, backlog:0, last:"02:00", next:"明日 02:00", quota:"5.1 万仓" },
  { name:"analyze", cron:"事件 + 0 7 * * 6", ok:96.5, fail:8, backlog:8, last:"41 分钟前", next:"事件驱动", quota:"3 个解析池" },
];

const DLQ = [
  { id:101, task:"analyze", err:"parse_error", msg:"tree-sitter: unsupported grammar version (v14)", at:"14:21", repo:"acme/legacy-monorepo" },
  { id:102, task:"dependents", err:"source_unavailable", msg:"ecosyste.ms 503 (upstream)", at:"13:58", repo:"—" },
  { id:103, task:"releases", err:"rate_limit", msg:"secondary rate limit on /releases", at:"12:41", repo:"big-org/hot-repo" },
  { id:104, task:"analyze", err:"timeout", msg:"worktree clone exceeded 300s", at:"11:07", repo:"huge/single-package" },
];

const EVENTS = [
  { type:"release", repo:"vllm-project/vllm", icon:"🚀", title:"v0.12.0 · 默认启用 V1 引擎（BREAKING）", meta:"12 分钟前 · 已生成迁移指引", breaking:true },
  { type:"advisory", repo:"vllm-project/vllm", icon:"🛡️", title:"CVE-2026-31210（torch.load 权重）已修复于 v0.11.2", meta:"1 小时前 · 影响 < 0.11.2", breaking:false },
  { type:"star", repo:"deepseek-ai/deepseek-harness", icon:"📈", title:"24h +1.6k stars，越过 P99 分位", meta:"2 小时前 · 增长因子可信度 0.87", breaking:false },
  { type:"release", repo:"openai/codex", icon:"🚀", title:"v0.42.0 · 新增 MCP 工具审批流", meta:"3 小时前 · 摘要已生成", breaking:false },
  { type:"event", repo:"openclaw/openclaw", icon:"💬", title:"单日 120+ 新 issue，响应中位 4h", meta:"5 小时前", breaking:false },
  { type:"archive", repo:"legacy/tool-x", icon:"📦", title:"仓库已归档 → 继任者 tool-y（successor_of）", meta:"昨日", breaking:false },
];

const CHANNELS = [
  { id:"inbox", name:"站内通知", desc:"顶部铃铛 + 通知中心", on:true },
  { id:"email", name:"邮件", desc:"dev***@example.com", on:false },
  { id:"rss", name:"RSS", desc:"个人订阅源（只读 token）", on:false },
];

const SKILLS = [
  { n:"Repo Deep Dive", cmd:"npx gitatlas skills add repo-deep-dive", rate:"high", stars:1840, desc:"按七章深读任意仓库并生成带引用的笔记" },
  { n:"Trend Scan", cmd:"npx gitatlas skills add trend-scan", rate:"high", stars:920, desc:"每日扫描增长榜并输出「为什么上榜」解读" },
  { n:"README 中文化", cmd:"npx gitatlas skills add readme-zh", rate:"medium", stars:611, desc:"术语表约束的文档翻译，代码块零改动" },
  { n:"依赖风险检查", cmd:"npx gitatlas skills add dep-risk", rate:"caution", stars:309, desc:"对抗性依赖/恶意包检测（会执行安装脚本）" },
];
