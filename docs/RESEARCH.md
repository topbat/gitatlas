# GitAtlas（码图志）调研报告

- 版本：v0.1
- 日期：2026-12-12
- 方法：多智能体并行调研 + 官方文档/定价页/公开数据交叉核验
- 标注：**【事实】** 有公开来源；**【推断】** 基于事实的推理，需验证

---

## 0. 核心结论（先看这里）

1. **不要做「另一个 AI 仓库 Wiki」。** DeepWiki（已索引约 140 万仓库、2000 万+ 查询）、Google Code Wiki（公开仓库免费）、智谱 Zread（中文原生、公开仓库免费）已把这个能力做成零价格商品。差异化必须落在它们**结构上不做**的事。
2. **全行业最干净的空白是「跑通」。** 榜单类只发现不解释，Wiki 类只解释不运行；Repospin 实测 472 个仓库仅 20% 能跑起来。这是脏活、工程活，LLM 套壳抄不走。
3. **第二空白是「时间维度」。** 所有 Wiki 产品都是一次性快照，没有产品把「这个仓库这周架构/技术栈/关键模块变了什么」当成一等公民内容。而追踪 AI 公司仓库恰好需要**持续 diff 引擎**。
4. **纯榜单需求真实但付不动钱。** OSS Insight 运营 4 年后于 2026-12-04 关停，数据捐给 Hugging Face。榜单只能做获客入口，不能做主营收。
5. **模型不是壁垒，成本结构才是。** 确定性索引（tree-sitter / SCIP / 依赖图）覆盖 80% 问题，LLM 只做语义层；DeepSeek 的低价让规模化生成在毛利上成立。

---

## 1. 市场格局（2026）

### 1.1 关键事件

| 时间 | 事件 | 含义 |
| --- | --- | --- |
| 2024-05 | GitKraken 收购 CodeSee，站点后下线 | 「代码可视化」单点功能无法独立成产品 |
| 2025-06 | Sourcegraph Cody 停止新用户注册 | 代码智能从订阅制转向企业平台附属 |
| 2026 年内 | Swimm 转型为服务公司 | 「文档」作为独立付费品，付费意愿极低 |
| 2026-07-30 | GitHub Models 退役 | 不要把平台免费模型额度写进商业模型 |
| 2026-09 | Zread 补齐 CLI 与 MCP/Skill，形成网页+CLI+Agent 三入口 | 中文竞争者已完成形态闭环 |
| 2026-10-28 | Octoverse 2026：过去 12 个月 179 亿 push、343 亿 commit、13 亿合并 PR | 数据量已到必须算法筛选的量级 |
| 2026-11-09 | Sourcegraph 宣布 Cody 于 2027-01-31 EOL | 代码智能正被 Agent 形态吞并 |
| 2026-12-04 | OSS Insight 关停，API 410，数据集开源 | 全量分析技术门槛极高、付费意愿极低 |
| 2026-12 | CodeRabbit 改 $1/carrot、Greptile 改 $1/credit | AI 代码工具集体转向用量计费 |

### 1.2 结构性判断

- **中间层被挤扁**：上层是免费大厂 Wiki，下层是企业平台（Sourcegraph/GitHub/Snyk），中间单点 SaaS 没有生存带。
- **可信度是新的差异化货币**：Zread 的逐段来源标注被第三方单独表扬；其官方手册自身出现「本地存储」被放大成「完全离线」的漂移，反证没有引用就一定会编。
- **成功率的证明比功能堆叠更重要**：在一个所有产品都宣称「一键」的市场，公开真实失败率反而是信任资产。
- **中文是入场券，不是壁垒**：Zread 月访问约 5.2 万（第三方估算），盘子不大，必须靠「运行 + 变化」扩边界。

---

## 2. 竞品盘点

### 2.1 GitHub 官方

| 产品 | 定位 | 可借鉴 | 局限 |
| --- | --- | --- | --- |
| Trending | 站内事件 + 时间衰减，每天重算 8 次，**无官方 API** | 小时级榜单是用户预期；Trending 页面本身是最好的 SEO 落地页 | 维度单一、黑箱、无「为什么涨」 |
| Explore / Topics / Collections | 兴趣浏览；Collections 托管在 `github/explore` 仓库，靠 PR 策展 | 策展内容做成 Git 仓库、用 PR 收稿 = 零成本运营 | 信息密度低，不解释代码组织 |
| Stars / Lists | 个人收藏；Lists 仍是 public preview | 公开列表 = 个人品牌页，是低成本 UGC 扩散单元 | 无笔记、无结构化对比 |
| Copilot | IDE Agent + 评审 + 仓库问答（Free/$10/$39/$100） | 分层定价 + credit 计价（$0.01/credit 是行业锚点） | 是「写代码」工具，不是「学代码组织」工具 |
| GitHub Models | 已于 2026-07-30 退役 | — | 不要依赖平台免费额度 |

### 2.2 榜单与数据洞察

| 产品 | 定位 | 商业模式 | 结论 |
| --- | --- | --- | --- |
| OSS Insight | 全量 GitHub 事件 SQL 分析 | 已关停，数据开源 | 需求真实、付费极低；留下长尾查询真空 |
| Star History | star 曲线对比 + 可嵌入图表 | 免费/开源 | 「可嵌入图表」是最便宜的分发器 |
| Trendshift | Daily/Weekly/Monthly 榜 + 赞助位 + $9/月 Signal API | 赞助 + 订阅 | 证明「榜单 + 赞助 + 低价 API」能跑通小生意 |
| Gitstar Ranking | 用户/组织/仓库 star 排名 | 免费 | 分级刷新策略（按热度决定频率）值得直接抄 |
| EvanLi/Github-Ranking | 每日 Markdown 榜单 | 赞助 | 数据以 Markdown 进仓库，让 GitHub 当 CDN |
| Top100 | 46 语言 Top100、每小时刷新、JSONL 导出 | 免费 | 「机器可读导出」是卖点；对比页是极佳 SEO 模板 |
| OSS.Gallery | 众包项目列表 + Featured 位 | 赞助 | Featured 位是最现实的早期收入 |

**关键教训**：榜单是获客入口，不是主营。纯 star 排名没有护城河。

### 2.3 代码理解 / AI Wiki（主战场）

| 产品 | 能力 | 商业模式 | 局限 | 可借鉴 |
| --- | --- | --- | --- | --- |
| **DeepWiki**（Cognition） | 任意公开仓库 → 结构化 Wiki + 对话；1.4M 仓库、20M+ 查询；MCP 免费 | 公开免费，私有走 Devin | 一次性快照、不运行、不追踪变更 | ①目录（TOC）是最难的部分；②启发式打分 + 依赖图聚类 + agent 逐节生成；③`.devin/wiki.json` 注入领域知识；④MCP 优先 |
| **Google Code Wiki** | Gemini 生成摘要 + 架构图，公开仓库全免费 | 免费 | 生态封闭、无本地运行、无变更追踪 | 架构图是标配，不是加分项 |
| **Zread**（智谱） | 中文原生 Wiki、逐段标来源、类图、问答、Trending/收藏/订阅、CLI、MCP | 公开免费，私有付费 | 只解决「读懂」，不解决「跑通」；冷门仓库索引慢；动态语言类图不完整 | 逐段引用；中文体验；CLI 输出到 `.zread/wiki/` 可进 CI |
| **Repowise** | 五层索引（Graph/History/Docs/Decisions/Health）、30 语言 AST、MCP、CLI | Free / Pro $15 / Teams $20/seat | 面向「让 Agent 省 token」，不是「让人学会」 | **五层索引几乎可直接作为数据模型起点**；确定性索引 + 选择性 LLM |
| **Gitingest** | URL 替换 → 仓库 digest（树 + 内容 + token 数） | 免费/开源 | 无分析 | **URL 替换入口**是最优雅的获客设计 |
| **Code2Prompt** | 代码库 → 结构化 prompt，Rust CLI + MCP | 免费/开源 | 只产原料，不产理解 | 确定性裁剪优于纯 RAG；tiktoken 预算控制 |
| **CodeIndex.ai** | 私有仓库带引用问答 | $49–149/月/团队 | 能力窄 | 团队一口价（非按 seat）转化更好 |
| **CodeSee** | 代码地图/变更可视化/onboarding | 已收购下线 | 商业模式失败 | 「可视化」是功能不是产品，必须挂在每周发生的事上 |
| **Swimm** | 与代码同步的文档 | 已转型服务公司 | 文档价值难归因 | 文档不能作为独立付费品 |
| **Sourcegraph Cody** | 企业代码搜索 + AI | $16K+/年起，2027-01 EOL | 与个人学习市场不兼容 | 企业预算在安全/合规科目，不在学习科目 |

### 2.4 依赖与供应链（借数据，不抢地盘）

- **Libraries.io**：12.3M 包、32 个包管理器；官方明确「未校验、未策展」。
- **deps.dev**（Google）：依赖图 + license + 漏洞 + OpenSSF Scorecard，免费 API。
- **OpenSSF Scorecard**：18 项仓库安全健康检查，可直接用于健康度。
- **Snyk / Socket**：SCA/供应链安全；Free 额度设计值得抄（Socket 1,000 scans/月）。

**结论**：技术栈识别与健康度可直接复用 deps.dev + Scorecard，不要自造轮子。

### 2.5 内容与精选（内容模型范本）

- **HelloGitHub**：128 期月刊、约 18.5 万 stars、每期约 40 个项目、全中文介绍。证明「中文 + 精选 + 定期」能积累巨大声望；「月刊节奏」本身就是产品。
- **GitHubDaily**：2015 年起日更、10,000+ 项目、多平台分发；近期活跃度下降，Top1 贡献占比 49%。证明「抓 Trending + AI 摘要 + 多平台」流水线可行，但**必须把人换成系统**。
- **Awesome Lists**：Markdown 目录 + PR 策展，零成本、高 SEO、长尾强，但无结构、无时效。

### 2.6 功能矩阵（关键列）

图例：● 原生　◐ 部分　○ 无

| 产品 | 发现/榜单 | 指标 | 更新追踪 | 结构可视化 | 架构解释 | 技术栈 | **一键跑** | AI 问答 | 笔记 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GitHub Trending | ● | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ |
| OSS Insight † | ● | ● | ◐ | ○ | ○ | ◐ | ○ | ◐ | ○ |
| Star History | ◐ | ● | ◐ | ○ | ○ | ○ | ○ | ○ | ○ |
| Trendshift | ● | ● | ◐ | ○ | ○ | ○ | ○ | ○ | ○ |
| DeepWiki | ◐ | ○ | ○ | ◐ | ● | ◐ | ○ | ● | ◐ |
| Code Wiki | ○ | ○ | ○ | ● | ● | ◐ | ○ | ● | ○ |
| Zread | ● | ◐ | ◐ | ● | ● | ◐ | ○ | ● | ● |
| Repowise | ○ | ● | ◐ | ● | ◐ | ● | ○ | ● | ○ |
| **GitAtlas 目标** | **●** | **●** | **●** | **●** | **●** | **●** | **●** | **●** | **●** |

**三个空列**：一键跑、更新追踪（在代码理解行）、学习型与监测型的连接。GitAtlas 的机会就是同时填满这三列。

---

## 3. 市场空白与定位

### 3.1 五个空白

| 空白 | 证据 | 为什么没人做好 |
| --- | --- | --- |
| **A 跑通** | Repospin 20% 成功率；Codespaces 无 devcontainer 不自动装依赖；QuickRun 需仓库自带 `quickrun.yml` | 脏活：20 种包管理器、系统依赖、版本冲突、密钥、数据库、端口；模型帮不上，只能工程化 + 人工兜底 |
| **B 变化** | DeepWiki/Code Wiki/Zread 均为一次性快照 | 持续索引 + 语义 diff 成本是一次性生成的 N 倍；缺少「架构 diff」评价标准 |
| **C 对比** | 只能对比 star 曲线，无法对比架构与技术栈 | 需要统一本体（模块类型、分层模式、技术栈标签），是数据建模问题 |
| **D 笔记** | GitHub Lists 无笔记，Wiki 产品不做个人笔记 | 不产生惊艳感，但是留存核心——用户要的是「我的理解」 |
| **E 中文+引用** | Zread 已验证需求 | 已被占位，只能当入场券 |

### 3.2 定位坐标

```text
                高解释深度
                     │
       DeepWiki ●    │    ● Zread（中文）
       Code Wiki ●   │    ● GitAtlas（解释 + 跑通 + 变化）
                     │
  ───────────────────┼─────────────────── 高可执行性/时效
                     │
   Star History ●    │    ● Repowise（Agent 视角）
   Trendshift ●      │    ● GitHubDaily（内容视角）
                     │
                低解释深度
```

GitAtlas 占据右上角：解释深度对标 DeepWiki/Zread，但**可执行性（跑通）与时效（变化）显著更高**。目前无人占据。

### 3.3 Persona 与付费意愿

| Persona | 痛点 | 现有工具为何不够 | 付费意愿 | 第一屏应给什么 |
| --- | --- | --- | --- | --- |
| 初中级开发者（1–4 年） | 看得懂语法，看不懂目录为何这样分 | 文档讲 API 不讲取舍；AI 问答太碎 | 低–中 $5–15/月 | 项目地图 + 从哪个文件开始读 |
| 架构学习者 | 想学真实项目怎么组织 | Awesome 只有链接；CodeSee 已死 | 中 $10–20/月 | 分层图 + 依赖方向 + 反模式 |
| 技术选型者（TL） | 3 个候选里选 1 个 | 只能人工读 README + 试跑 | **高 $49–199/月** | 横向对比：架构/依赖/活跃度/跑通难度 |
| AI 工程师 | 追 AI 公司仓库演进，changelog 太长 | RSS 太吵；release 不解释架构影响 | 中–高（公司报销） | 本周关键变更 + 对使用者的影响 |
| OSS 贡献者 | 想贡献但不知从哪下手 | CONTRIBUTING 常年过期 | 低（传播力强） | good first issue + 验证过的环境 |

---

## 4. 差异化策略（三条）

### ① Verified Run：以「跑通」为第一性

卖点不是「一键运行」，而是「**3 分钟内告诉你它能不能跑、卡在哪、怎么修**」。

- 分层：识别（~85%）→ 容器化环境（~55%）→ 依赖（~45%）→ 配置降级（~40%）→ 启动（~35%）→ 验证（~30%）。
- 端到端真实成功率预估 **25–40%**（【推断】），必须诚实展示：可运行度 A/B/C/D + 失败原因 + 社区修复补丁 + 「已验证」徽章（含 commit hash 与时间）。
- 把失败案例变成内容资产：「本周 50 个跑不起来的仓库，以及为什么」。

### ② Architecture Diff：以「变化」为内容节奏

内容单位从「这个仓库的 Wiki」变成「**这个仓库这周变了什么**」。

- 链路：commit → 文件级摘要 diff → 模块级影响面 → 本周架构变更摘要（是否引入新分层/依赖/技术栈）。
- 副产品：AI 公司仓库周报（DeepSeek/OpenAI/Anthropic/HuggingFace 等组织动态本身就是流量入口）。
- 技术底座与增量 Wiki 生成共用：文件 hash 不变则跳过，模块摘要仅在子文件变化时重算。

### ③ Cited & Cheap：可信 + 便宜的成本结构

每一句架构结论都能点回源码行；每一分钱都花在必要调用上。

- L0–L2 全部确定性（tree-sitter + SCIP + 依赖图 + OpenSSF Scorecard），只有 L3 语义层用 LLM。
- 每段输出附 `file:line`；无法从代码证实的结论显式标注「推断」。
- DeepSeek 分层：`deepseek-flash` 做批量摘要，`deepseek-v4-pro` 做架构推理。

---

## 5. 不要正面竞争的四条红线

| 红线 | 对手 | 原因 |
| --- | --- | --- |
| 免费 AI 仓库 Wiki | DeepWiki / Code Wiki / Zread | 零价格 + 大厂背书；Wiki 只能作为跑通与 diff 的载体 |
| PR 评审 / 代码修复 | CodeRabbit / Greptile / Copilot | 护城河是工作流位置，不是内容 |
| 纯榜单 / 纯分析 | Trendshift / Star History / Gitstar | OSS Insight 已证明付不动钱；榜单只做获客 |
| 安全 / 依赖治理 | Snyk / Socket / deps.dev | 预算科目不同；只调 API |

---

## 6. 技术实现线索

### 6.1 索引分层（前三层不需要 LLM）

| 层 | 技术 | 产出 | LLM |
| --- | --- | --- | --- |
| L0 语法 | tree-sitter（增量、容忍错误、`tags.scm` 提取定义/引用） | 符号表、chunk 边界 | 否 |
| L1 结构 | 包管理器依赖解析 + 目录约定推断 | 模块图、分层候选 | 否 |
| L2 精确 | SCIP / LSIF（编译级定义↔引用，全局唯一符号） | 调用图、影响面 | 否 |
| L3 语义 | 分层 LLM 摘要（文件→模块→全局） | 架构叙述、取舍、学习路径 | 是 |

**Aider 的可借鉴技巧**：tree-sitter tags 建文件引用图 → PageRank 排序 → 按 token 预算截断。比向量检索更省更稳。

### 6.2 Wiki 生成六条教训

1. 目录（TOC）是最难的部分，先做目录质量。
2. 启发式打分 + 图聚类选候选，agent 逐节生成，不要整仓塞上下文。
3. 更 agentic、更少编排 → 更便宜。
4. 允许用户注入领域知识（配置文件）。
5. 逐段标注来源（没有引用就一定会编）。
6. 增量更新：按 commit 只重算受影响页面。

### 6.3 本地运行工程拆解

| 阶段 | 做法 | 预期成功率 |
| --- | --- | --- |
| 识别 | manifest / Makefile / Dockerfile / compose / devcontainer / CI | ~85% |
| 环境 | Docker + devcontainer，锁定版本，预构建镜像 | ~55% |
| 依赖 | 包管理器 + 系统依赖 + 语言版本（mise/asdf） | ~45% |
| 配置 | `.env.example` → `.env`，假密钥，SQLite/内存替代外部服务 | ~40% |
| 启动 | 探测入口脚本 + 端口 + 健康检查 | ~35% |
| 验证 | HTTP 探活 + 截图 + 日志关键词 | ~30% |

**反直觉建议**：不要承诺「一键」，承诺「**3 分钟内告诉你它能不能跑、为什么不能**」。后者成功率 100%，同样有价值。

### 6.4 成本杠杆

1. 只对变更付费：文件 hash 不变则跳过。
2. 小模型做摘要、大模型做架构。
3. 确定性优先：能用 tree-sitter/依赖图回答的绝不调 LLM。
4. 缓存即产品：已生成页面对所有用户共享，边际成本趋近 0。

**定价含义**：单仓库首轮成本若在几美分到几十美分，「公开仓库免费 + 私有/深度付费」成立；若 >$1，免费策略必死。**必须先用 100 个仓库实测。**

---

## 7. 定价与增长参考

### 7.1 价格带（2026-12 实测）

| 价格带 | 代表 | 结构 |
| --- | --- | --- |
| $0 | DeepWiki / Code Wiki / Zread / Gitingest / Star History / Greptile(开源) | 免费是获客成本 |
| $9–20/月 | Trendshift API $9、Repowise Pro $15、Amp $20、Copilot Pro $10 | 个人学习唯一能接受的价格带 |
| $25–50/月 | Snyk Team $25/dev、Socket $25/dev、CodeIndex $49–149/团队 | 团队层按团队一口价更好卖 |
| $1/单位 | CodeRabbit $1/carrot、Greptile $1/credit | 2026 Q4 行业共识，AI 功能必须能按次计价 |

### 7.2 免费额度设计

1. Copilot 式四档：Free / $10 / $39 / $100。
2. Socket 式「够用但会撞墙」：Free 1,000 次/月。
3. Greptile 式「1 人免费」：让个人先成为内部布道者。
4. Repowise 式「公开仓库免费 + 私有收费」：公开仓库 = 内容库 = SEO = 护城河。

### 7.3 PLG 战术（按性价比）

| 战术 | 先例 | 效果 |
| --- | --- | --- |
| URL 替换入口（`github.com` → 本站） | Gitingest / Zread | ★★★★★ |
| README 徽章 / 可嵌入图表 | Star History / Trendshift | ★★★★★ |
| 公开仓库页面全免费 + 可分享 | DeepWiki / Zread | ★★★★★ |
| MCP Server | DeepWiki / Repowise / Code2Prompt | ★★★★ |
| 「我们 vs X」对比页 SEO | Top100 / Reporanker | ★★★★ |
| CLI + CI 集成 | Zread / Repowise | ★★★ |
| Featured 赞助位 | Trendshift / OSS.Gallery | ★★★ |

---

## 8. 90 天验证顺序

| 周 | 做什么 | 验证 | 失败信号 |
| --- | --- | --- | --- |
| 1–3 | 对 100 个仓库做结构 + 技术栈索引（不调 LLM） | 覆盖率/准确率 | <70% 能识别分层 → 降级为目录地图 |
| 4–6 | 真实跑通测试并公开结果 | 成功率、失败原因分布 | <15% → 改为「诊断」定位 |
| 7–9 | DeepSeek 生成文件级→模块级摘要，测成本 | 首轮成本 <$0.3/仓库 | >$1 → 只对 Top 5k 深度生成 |
| 10–12 | 上「本周变更」+ URL 替换 + MCP | 自然流量 | 4 周无自然搜索 → 入口设计有问题 |

---

## 9. GitHub 数据源与 API（2026 关键变化）

### 9.1 五个改变架构的事实

| # | 事实 | 影响 |
| --- | --- | --- |
| 1 | 自 2026-07 起 `GET /repos/{o}/{r}/stargazers` 仅对 repo admin/collaborator 开放；2026-09-04 新增 **`stargazers/history`**，返回按周聚合 + 每日 7 天数组，匿名可用 | **star 曲线可低成本精确回填**；但基于 stargazer 身份的去噪通道关闭，只能用聚合异常 + GH Archive |
| 2 | OSS Insight 于 2026-12-04 关停，API 全部 `410`；数据以 Parquet 发在 Hugging Face（事件至 2026-11-30） | 任何依赖其 API 的设计作废；数据集可做历史底料 |
| 3 | BigQuery `github_repos` 数据停在 2022-11-27，3.6 TiB，全表扫描 $22.61 | 只能代码考古，不能做趋势 |
| 4 | Libraries.io 半停运（重定向 Sonar，Tidelift 2025 被收购） | 不作主数据源，最多交叉校验 |
| 5 | PyPI 下载口径 2026-08-24 断裂（只统计真实分发文件）；crates 2025-10-29 只统计 cargo UA | 时序必须带 `metric_version`，UI 标注断点 |

另外：**没有官方 Trending API**；**"谁依赖我"（dependents）没有官方 API**；**traffic（views/clones）只对自有仓库可见**，第三方仓库的产品功能在数据上不可行，PRD 应删除。

### 9.2 认证与速率限制（2026-12）

| 身份 | REST core | Search | GraphQL |
| --- | --- | --- | --- |
| 未认证（按出口 IP） | 60/小时 | 10/分钟 | 不可用 |
| PAT / OAuth / App user token（同用户共享） | 5,000/小时 | 30/分钟（code 10/分钟） | 5,000 点/小时 |
| GitHub App installation | 5,000/小时，>20 repos 每 repo +50、>20 org users 每 user +50，上限 12,500 | 30/分钟 | 上限 12,500 点 |
| Actions `GITHUB_TOKEN` | 1,000/小时/repo | 30/分钟 | 1,000 点 |

Secondary limits：并发 ≤100（REST+GraphQL 共享）；单端点 REST 900 点/分钟、GraphQL 2,000 点/分钟；内容创建 80/分钟、500/小时。

**实战坑**：
- `x-ratelimit-*` 响应头才是权威值；`GET /rate_limit` 可能不一致。
- 未认证 60/hr 按出口 IP 共享，云函数/NAT 场景必然被耗尽（调研中已复现 403）。
- GraphQL 查询超时从 2025-07 起计入主限额。
- REST 已版本化，需带 `X-GitHub-Api-Version: 2026-03-10`。
- **禁止多 token 轮换绕过限额**（ToS Section H 明确违规）。

### 9.3 关键端点与字段陷阱

| 指标 | 端点 | 陷阱 |
| --- | --- | --- |
| 仓库基础 | `GET /repos/{o}/{r}` | `watchers_count` 等于 stars（历史遗留）；`open_issues_count` = issues + PR；`subscribers_count` 才是真 watchers |
| Star 总量 | `/stargazers/count` | 单值，无需翻页 |
| **Star 历史** | `/stargazers/history` | `per_page` ≤30、`page` ≤100；新→旧；周/日边界不保证 UTC 对齐（`days` 从周日开始） |
| Star 名单 | `/stargazers` | 2026-07 起仅 admin；未认证 401 |
| Commits 统计 | `/stats/commit_activity` 等 | 首次常 `202` 需重试；`code_frequency` ≥10k commits 返回 422 |
| Contributors | `/contributors?anon=1` | 只列 top ~500 |
| Releases | `/releases` | `assets[].download_count` 是可用的真实使用信号 |
| Traffic | `/traffic/*` | 仅 14 天、仅 push 权限 |
| 依赖 | `/dependency-graph/sbom` | 只有"依赖谁"，没有"谁依赖我" |
| 社区健康 | `/community/profile` | `health_percentage` 只反映文件齐全度，不是质量分 |
| Topics | `/topics` | 需 `mercy-preview` Accept 头 |

**GraphQL 价值**：一次查询批量取 20–50 个 repo 的计数，比 REST 省 1–2 个数量级请求。成本公式：connection 按 `first/last` 展开求和 ÷100 取整，最小 1 点。开发期在查询里加 `rateLimit { cost remaining resetAt }`。

**Search 硬限制**：每个查询最多 1,000 条（page 11 直接 422）；repo 排序只有 `stars`/`forks`/`help-wanted-issues`/`updated`，**没有 `created` 排序** → 新项目发现必须按「天 × star 区间 × 语言」切片。

**Events API**：单 timeline 最多 300 条、只保留 30 天、延迟 30 秒–6 小时，只能补充。**Webhooks**：payload 25 MB、每 repo 每事件 20 个、10 秒超时且不自动重试，只对白名单 repo 使用，接收端先入队再处理。

### 9.4 Star 回填方案（核心工程结论）

`stargazers/history` 每页 30 周、最多 100 页 ⇒ 覆盖约 57 年，成本与 star 数无关：

| 仓库年龄 | 请求数 |
| --- | --- |
| 1 年 | 2 |
| 5 年 | 9 |
| 15 年 | 27 |

**回填顺序**：
1. `stargazers/count` 取当前总量；
2. `stargazers/history` 拉周/日增量，**从最新往前累减**得历史总量（避免从 0 累加误差）；
3. GH Archive `WatchEvent` 交叉校验，差异 >2% 标记异常；
4. 之后每天只拉第 1 页（覆盖近 7 个月），每周拉第 2 页校验。

**Schema**：
```sql
repo_star_daily(repo_id, day, stars_added, stars_total, source, fetched_at,
                PRIMARY KEY (repo_id, day));
repo_snapshot_daily(repo_id, day, stars, forks, subscribers, open_issues,
                    contributors, releases_90d, commits_28d, downloads_30d jsonb,
                    PRIMARY KEY (repo_id, day));
```
以 `repo.id`（数值，永不变）为主键，`full_name` 仅展示；记录 `previous_names`。

### 9.5 第三方数据源

| 源 | 覆盖/频率 | 授权 | 用途 |
| --- | --- | --- | --- |
| GH Archive | 2011 至今全站事件，每小时 | 公开事实，但 AUP 限制二次分发 | 事件流、历史聚合、身份级去噪 |
| ClickHouse playground | 2011–2020 静态 3.1B 行 | 仅学习/演示 | 原型验证，不作生产 |
| ecosyste.ms | 357M repos、`dependents_count`、scorecard | **CC BY-SA 4.0（传染）** | 依赖者数；商用需买许可 |
| deps.dev | 7 大生态依赖/license/漏洞/Scorecard | 免费 API | 技术栈与健康度 |
| npm downloads | 2015 至今，每日 | 公开 | 下载量 |
| PyPI BigQuery | 全量，流式 | CC BY 4.0 | 下载量（注意口径断点） |
| crates.io | 实时，1 req/s + UA | 公开 | 下载量 |
| Docker Hub | 累计 `pull_count`，无时序 | 公开 | 容器使用量（自建快照） |
| BigQuery github_repos | 停在 2022-11 | 公开 | 代码考古 |

### 9.6 采集架构与预算

```text
每日 02:00 UTC
  Search 分片发现新 repo ──► repo 表
  全量元数据（ETag）──────► snapshot_daily
  stargazers/history p1 ──► repo_star_daily
  npm/PyPI/crates/Docker ─► downloads_daily
        ▼ 指标计算 → 榜单物化 → Redis + ranking_snapshot 留痕

每小时  GitHub App 轮询（ETag）→ 事件表 → ClickHouse 聚合
按需     GH Archive / OpenDigger 小时归档 → 仅历史回填与趋势兜底（非实时主源）
每周日  依赖 + contributors/stats + history p2~p3 校验
实时    白名单 repo webhook → 队列 → 事件表 → 单 repo 刷新
```

**抓取成本实测**（2026-12-12 `search/repositories` 的 `total_count`）：

| 组织 | 公开 repo |
| --- | --- |
| microsoft | 8,347 |
| google | 2,919 |
| facebookresearch | 1,494 |
| huggingface | 414 |
| openai | 250 |

- 每日「元数据 + star 历史第 1 页」= 2 请求/repo/天。microsoft 8,347 repo ⇒ 16,694 请求 ⇒ 约 3.3 小时（5,000/h），可接受。
- 健康度 5 件套（contributors/releases/stats/community/languages）= 5 请求/repo/周，放周末。
- **linux kernel 级别（>1.2M commits）永远不要 REST 翻 commits**，用 `git clone --filter=blob:none` + 本地 `git log` 或 GH Archive PushEvent。

**降本手段**：`If-None-Match`（304 不消耗限额）、`since=` 增量、按 `pushed_at` 分层刷新（活跃每日/冷门每周）、GitHub App 提升配额；事件历史用 GH Archive 回填，不用于实时。

### 9.7 合规红线

- ✅ 可用 API 采集公开元数据/事件，做分析与展示，开放研究。
- ⚠️ 把 star 曲线/榜单做成**付费数据 API** 可能触 AUP §6（不得转售 Service 的任何部分）；需法务 review。
- ⚠️ ecosyste.ms 的 CC BY-SA 会传染衍生数据；商用前买许可或只取事实性数字自建。
- ❌ 多 token 轮换、规模化抓 `network/dependents` 页面、采集用户邮箱、转售原始事件流。

### 9.8 刷 star 识别（2026 约束下的可行方案）

官方 star 名单关闭后，身份级检测只能靠 GH Archive：
1. **聚合异常（立即可做）**：单日增量 > max(μ30+5σ, 10×median30)；突刺后 14 天留存低（矩形脉冲）；stars/forks、stars/contributors 比值异常；star 增速与下载增速背离。
2. **历史身份级（离线批处理）**：GH Archive `WatchEvent.actor.login` + StarScout/ICSE'26 特征（低活跃账号、lockstep 同步加星）。论文识别出 600 万假 star / 18,617 个 campaign，假 star 仓库删除率 70–90%。
3. **榜单降权（最实用）**：`trust_score ∈ [0,1]`，排序用 `stars × trust_score`，`trust<0.5` 打标"增长异常"。

**不要承诺"去噪后精确 star 数"，只承诺"异常标记"。**

---

## 10. 代码分析、技术栈与本地运行

### 10.1 结论速览

1. **不要追求全语言精确调用图。** 分四级精度：L0 文件树 → L1 import 图（tree-sitter，约 80% 精度、1% 成本）→ L2 跨文件符号（SCIP/LSP，需构建）→ L3 调用图（需编译+类型推导，基本放弃）。
2. **一切结论必须带 evidence（file:line）+ confidence。** 规则出候选，LLM 只做裁决与命名。这是防止"AI 编造架构"的唯一可靠办法。
3. **技术栈识别不要自己写解析器。** purl + deps.dev API v3 + cdxgen/syft 已覆盖 20+ 生态。
4. **一键启动的瓶颈是识别与验证，不是容器。** 入口点、端口/就绪探测、失败翻译决定体验。
5. **默认不可信。** `npm install` 本身就是远程代码执行（2026 年 keyv/TanStack/Shai-Hulud 2.0 均为 install script 投毒）。不可信仓库只做静态分析。

### 10.2 解析工具选型

| 能力 | MVP | 进阶 | 不要用 |
| --- | --- | --- | --- |
| 多语言解析 | tree-sitter 0.27 + language-pack v2（426 语言） | SCIP indexers / LSP（Serena） | 每语言手写 parser |
| 结构搜索/框架指纹 | ast-grep 规则库 | 自定义 semgrep 规则 | 纯正则匹配代码 |
| JS/TS 依赖图 | dependency-cruiser（dot/mermaid/json） | rev-dep / skott | **madge（2024-08 停更）** |
| Python 依赖图/分层 | grimp + import-linter | pydeps（仅可视化） | 自己遍历 AST 猜 import |
| 语言占比 | hyperpolyglot（Linguist 兼容） | github-linguist 离线校准 | tokei 百分比对标 GitHub |
| 依赖/license/EOL | deps.dev + endoflife.date | cdxgen 全量 SBOM | 自己解析 lockfile |
| 架构图渲染 | Mermaid（≤60 节点） | ELK.js + Cytoscape / cosmos.gl | Mermaid 渲染 1000+ 节点 |
| 仓库地图排序 | personalized PageRank（aider 方案） | 向量 + 图邻居扩展 | 只按目录树展示 |
| 执行 | devcontainer CLI / compose | Firecracker/E2B 快照 + Railpack | 宿主直接跑不可信代码 |

**取数陷阱**：REST `git/trees?recursive=1` 有 **10 万条目 / 7MB 上限**，超出 `truncated: true`；大仓库必须用 tarball 或 `git clone --filter=blob:none`。过滤 `node_modules/vendor/dist/build/*.min.js/lockfile/生成代码`，优先用 `.gitattributes` 的 `linguist-generated`/`linguist-vendored`。

### 10.3 统一图模型（先定 IR）

```json
{
  "nodes": [
    {"id": "pkg:app/api", "kind": "package|file|class|function|module",
     "path": "app/api/users.py", "lang": "python", "loc": 420,
     "symbol": "app.api.users.create_user", "summary_ref": "sum_1023"}
  ],
  "edges": [
    {"src": "app/api/users.py", "dst": "app/domain/user.py",
     "type": "import|call|inherit|implements|http|sql|mq|config",
     "evidence": {"file": "app/api/users.py", "line": 12}, "confidence": 0.95}
  ]
}
```

**渲染前先降维**：Tarjan SCC 折叠环 → Leiden/Louvain 社区检测得到模块簇 → PageRank 选主图 → 只画 top-K 子图并支持下钻。

### 10.4 架构模式识别：规则出证据，LLM 做裁决

| 模式 | 正向证据 | 负向证据 |
| --- | --- | --- |
| Monorepo | `pnpm-workspace.yaml`/`turbo.json`/`nx.json`/`lerna.json`/`go.work`/Cargo `[workspace]` | 单 manifest 无 workspace |
| 分层/Clean/Hexagonal | `domain/core`、`application/usecases`、`infrastructure/adapters`、`ports/interfaces`；依赖方向：domain 不 import infra；import-linter `layers` 通过 | domain 出现 ORM；infra 被反向依赖 |
| MVC | `controllers/` + `views|templates/` + `models/` + 框架依赖 | 无 controller，routes 直连 SQL |
| 微服务 | compose ≥2 个自建 service + 独立 Dockerfile；k8s 多 Deployment | 单 Dockerfile 单入口 |
| 插件化 | entry_points / `register_plugin()` / `contributes` / dlopen | — |
| 事件驱动 | kafka/rabbitmq/nats 依赖 + `@EventHandler`/`subscribe(` | 只有 redis 缓存 |
| Serverless | `serverless.yml`/SAM/`vercel.json`/`wrangler.toml` | — |

**置信度**：`w1·显式声明 + w2·目录名匹配 + w3·依赖方向一致率 + w4·LLM 复核（仅当前三项低于阈值）`。LLM 输入必须是结构化证据包，输出固定 schema `{pattern, confidence, evidence[], counter_evidence[], one_line_summary}`。**禁止让 LLM 自由描述整个仓库。**

### 10.5 入口点识别

| 生态 | 强信号 |
| --- | --- |
| Node | `package.json` 的 `main/module/bin/exports`、`scripts.start|dev|serve`、`next.config.*`/`vite.config.*` |
| Python | `if __name__ == "__main__"`、`__main__.py`、`[project.scripts]`、`manage.py`、`wsgi/asgi.py`、`FastAPI(` |
| Go | `package main` + `func main()`（`go list` 精确判定）、`cmd/*/main.go` |
| Rust | `src/main.rs`、`src/bin/*.rs`、`[[bin]]`、`#[tokio::main]` |
| Java/Kotlin | `public static void main`、`@SpringBootApplication`、`@QuarkusMain` |
| Ruby/PHP/.NET | `bin/rails`/`config.ru`、`public/index.php`、`Program.cs` |
| 容器 | Dockerfile `ENTRYPOINT/CMD`、compose `command`、Procfile、k8s args |

**排序**：tree-sitter tags 建文件↔标识符二部图 → `weight = mul × √(引用次数)` → personalized PageRank（偏向入口/README 提及）→ 二分搜索卡 token 预算。产物：`entrypoints.json`、`repo_map.md`、`runbook.yaml`。

### 10.6 检索与索引

- **Chunking**：AST 感知切分（cAST，EMNLP 2025 Findings），token 预算 400–800；每个 chunk 带语义头（`path > class > method` + imports + 1-hop 调用者）；文件摘要 chunk；符号名倒排索引（camel/snake 拆词 + BM25）。
- **检索链路**：符号精确 + BM25 + 向量 → RRF 融合 → rerank top-50 → top-8；图扩展（RepoGraph，ICLR 2025）取 k-hop ego-graph。
- **Embedding**（DeepSeek 无 embedding API）：托管首选 Voyage `voyage-code-3`/`voyage-4`；自托管首选 `Qwen3-Embedding-0.6B/4B/8B`（Apache-2.0）；多语混合用 `BGE-M3`（dense+sparse+ColBERT）。**注意 jina v5 是 CC-BY-NC。**
- **存储**：<5M chunks 用 pgvector（HNSW）；过滤复杂用 Qdrant；超大规模用 Turbopuffer。Rerank 用 `bge-reranker-v2-m3`。
- **增量**：Merkle tree（文件 hash → 目录 hash → root）；embedding 按 chunk 内容 hash 缓存；`simhash(Merkle root)` 识别 fork/镜像复用索引。解析缓存 key = `(blake3(file), grammar_version, extractor_version)`。

### 10.7 成本分档（关键毛利杠杆）

| 仓库规模 | 策略 | LLM 成本量级 |
| --- | --- | --- |
| <50k LOC | 全量文件+模块摘要 | $0.5–5 |
| 50k–500k | 只摘要模块边界 + PageRank top 15% 文件 | $0.5–5 |
| >500k | 只做结构 + 抽样 + 按需生成（点开才摘要） | 可控 |

Embedding 一次性成本：1M LOC 约 15–30M tokens → $0.3–4.5。**全量 LLM 摘要 1M LOC 要 $30–150，不可接受。**

### 10.8 技术栈画像

**统一转 purl → 打 deps.dev**，获得传递依赖 + license + advisory + SLSA；SBOM 用 cdxgen + syft 取并集。语言占比用 hyperpolyglot（与 GitHub 口径一致，按字节）。运行时版本优先级：`.tool-versions` > 语言版本文件 > manifest 约束 > Dockerfile FROM > CI matrix；再接 endoflife.date 判 EOL。

字段：`identity / languages / runtimes(eol) / package_managers / build_tools / frameworks / data_stores / infrastructure / external_services / deploy_targets / test_stack / observability / risks / confidence`。

**置信度映射**：显式 manifest 0.95–1.0 → lockfile 0.9 → 配置文件名 0.8 → 依赖传递 0.6 → 代码模式 0.5 → LLM 推断 ≤0.4（必须标注"推测"，不能作为主标签）。

### 10.9 本地运行

**启动路径可靠性排序**：devcontainer.json > docker-compose > Makefile/justfile/Taskfile > package scripts > Procfile > CI（唯一"真跑过"的证据）> README（最易过期）> Dockerfile CMD。

**README 解析**：抽 fenced block → 按语言分类（`bash/sh/console` 才是命令）→ 命令模式打分 → 拼 `install → build → migrate → seed → serve` DAG；与 CI/Makefile 冲突时**以 CI 为准**。

**自动化分层**：

| 层 | 方案 | 覆盖率 | 成本 |
| --- | --- | --- | --- |
| T0 静态 | 只产 runbook，不执行 | ~100% | ≈0 |
| T1 容器 | devcontainer CLI / compose | 有配置的仓库 25–35% | 中 |
| T2 自动构建 | Railpack / buildpacks | 主流语言 ~70% | 中 |
| T3 microVM | Firecracker / E2B / Daytona | 同上 | 高 |

**验证不能省**：端口探测（3000/5173/4200/8000/8080/5000/9000）→ HTTP 200/健康端点 → Playwright 首页 + console error + 截图 → 日志正则（`Listening on`/`ready in`/`Uvicorn running`）。通过后缓存该 commit 的成功产物。

**失败分类法**：缺系统库、Node/Python/JDK 版本、私有 registry 401、monorepo 子包、需要 GPU、需要 Docker socket、需要 license key。UI 必须显示 A/B/C/D 可运行度 + 原因。

### 10.10 沙箱安全（硬约束）

- **威胁模型**：install script / PEP 517 build backend / build.rs / gradle plugin 任意代码执行。研究样本中 72% 恶意包利用 install script。
- **隔离选型**：runc ❌ 不够；gVisor ⚠️ 需 ≥ `release-20261130.0`（2026-12-08 公开 4 漏洞链）；**Firecracker/Kata/libkrun ✅ 默认**（~125ms 启动、~5MB 开销）。
- **控制清单**：`--network=none` 或 egress 白名单；只读 rootfs + tmpfs；非 root + userns；drop capabilities + seccomp；cgroup v2 限 CPU/内存/PID/磁盘；硬超时；禁 Docker socket；禁 `169.254.169.254`；不注入真凭据。
- **执行前预检**：gitleaks/trufflehog、OSV-Scanner、Socket.dev/GuardDog、OpenSSF Scorecard；显式展示 `scripts.*` 与 `curl | bash`。
- **产品规则**：不可信仓库只静态分析；执行时明确提示"隔离沙箱、无网络、无你的凭据"。

### 10.11 运行成本模型

| 模式 | 成本/月（1 万次会话 × 10 分钟） | 适用 |
| --- | --- | --- |
| 每用户常驻容器（200 用户） | ~$16,000 ❌ | 不现实 |
| 按需会话（E2B ~$0.11/h） | ~$180 ✅ | 默认 |
| 共享只读 demo（Fly 256MB–1GB） | $2–7/repo/月 ✅✅ | top 1k 仓库预跑 |

**三层**：L1 静态分析（全量）→ L2 共享 demo（热门仓库预跑 + 截图 + 只读）→ L3 个人沙箱（按需、TTL 30 分钟、microVM 快照恢复）。优化：快照预热、同 `(repo, commit, env_hash)` 复用镜像、闲时暂停、并发硬上限。

### 10.12 学习价值评估

五桶评分（不要单一总分）：文档 25 / 测试与 CI 20 / 结构与模块化 20 / 示例与可运行性 20 / 架构可读性 15。每桶 0–3 四级 rubric，语言内百分位归一。**可运行性单独提级**：3 步跑起来 + 5 分钟出首页，价值高于文档漂亮但跑不起来。

可计算信号：README 分节、`docs/`/ADR、docstring 覆盖率（interrogate）、链接有效性（lychee）、测试占比、CI 测试 job、Scorecard、模块数/文件数比、循环依赖数、God file、注释密度、示例目录、实测首次 build 时长。

**产物比分数更重要**：`入口点 + PageRank top 文件 + 测试用例 + 图上 entry→DB 最短路径` 合成推荐阅读顺序。

### 10.13 反模式

- 用 madge（停更）；把 go-callvis 当通用调用图；自研 lockfile 解析器。
- 宿主/普通容器跑不可信仓库。
- 让 LLM 自由阅读整仓再下结论（贵且幻觉多）。
- Mermaid 渲染 1000+ 节点；tokei 百分比对标 GitHub。
- 信任 README 命令而不验证。
- 把 `truncated` 的 tree 当完整树。

---

## 11. AI 公司仓库与 Skill / MCP 生态（2026-12）

### 11.1 五个结构性事实

1. **标准化治理已集中**：MCP、A2A、AGENTS.md、Agent Skills、goose、Open Responses、OpenEnv、OpenSandbox 等 10 个项目归入 Linux Foundation 下的 **Agentic AI Foundation（AAIF）**（2026-10-22，305 家会员）。追踪规范变化应盯 `aaif.io` + 各项目 repo，而不是厂商博客。
2. **模型权重 repo 与工程 repo 分离**：DeepSeek V4 只发 Hugging Face 权重 + `DeepInfer`/recipe repo，GitHub 上没有 V4 权重仓库。平台必须**同时抓 GitHub 与 HF 模型卡**。
3. **Agent harness 是最大流量入口**：`openclaw/openclaw` 396k★（2025-11 创建，半年内 GitHub 历史最快）、`deepseek-ai/deepseek-harness` 294k★、`anthropics/skills` 207k★、`openai/codex` 138k★。
4. **归档/迁移潮**：`microsoft/autogen`、`huggingface/text-generation-inference`、`mistralai/mistral-inference` 已归档；`kimi-cli`→`kimi-code`；`openai/skills`→`openai/plugins`。**归档/转移必须是一级信号**，否则学习路径指向死代码。
5. **Skill/MCP 安全成为硬需求**：NVIDIA `SkillSpector` 扫描 31,132 个 skill，**26.1% 含漏洞、5.2% 疑似恶意**。做推荐必须过安全评级。

### 11.2 重点组织（节选）

| 组织 | 代表 repo | 学习价值 |
| --- | --- | --- |
| openai | `codex` 138k、`openai-agents-python` 31k、`gpt-oss` 21k、`openai-cookbook` 78k | codex：Rust agent harness（审批/沙箱/MCP 客户端/TUI）；agents-python：最小抽象编排 |
| anthropics | `skills` 207k、`claude-agent-sdk-python` 8.8k、`sandbox-runtime` 7.5k；⚠ `claude-code` 非源码（仅 173 文件） | skills 是格式权威样本；sandbox-runtime 学 seccomp/landlock |
| google-deepmind | `alphafold3` 8.9k、`gemma` 5.9k、`mujoco` 19k、`science-skills` 3.8k | 科研级工程化；权重受限项目的发布方式 |
| google-research | `timesfm` 36k、`harness2` 28k、`tuning_playbook` 30k | harness2：递归 agent harnessing（Propose–Probe–Compose） |
| facebookresearch | `segment-anything` 55k、`faiss` 42k、`detectron2` 35k | **faiss 是最好的库分层教材**（c_api/faiss/tests/benchs/tutorial） |
| mistralai | `mistral-vibe` 5.6k、`mistral-common` 976 | vibe：ADR + 618 测试文件，**可学习性标杆** |
| huggingface | `transformers` 170k、`trl` 20k、`lerobot` 29k、`smolagents` 31k、`candle` 21.6k | transformers 只学单模型目录；trl 学 RL trainer 组织 |
| microsoft | `markitdown` 201k、`graphrag` 37k、`playwright-mcp` 41k、`BitNet` 43k、`ai-agents-for-beginners` 83k；`autogen` 已归档 | graphrag：研究代码产品化；autogen 是教材级迁移案例 |
| NVIDIA | `SkillSpector` 29.5k、`Megatron-LM` 18.7k、`TensorRT-LLM` 15.3k、`garak` 10.4k | Megatron 并行训练；SkillSpector skill 安全 |
| xai-org | `x-algorithm` 34.8k、`grok-build` 28.3k、`grok-1` 52k（停更） | grok-build 可与 codex/qwen-code 横向对比 |
| cohere-ai | `cohere-toolkit` 3.2k、`cohere-terrarium` 311 | RAG 应用骨架；Python 沙箱边界 |
| Stability-AI | `generative-models` 27.4k（2025-12 后停）、`stable-audio-tools` 3.9k | `sgm/` 模块化；音频生成工程 |
| EleutherAI | `lm-evaluation-harness` 14.7k、`gpt-neox` 7.5k | 评测框架教科书（1.5 万+ YAML 任务、768 测试） |
| deepseek-ai | `deepseek-harness` 294k、`DeepSeek-V3` 105k、`R1` 92k、`DeepInfer` 28k、`FlashMLA` 13.4k、`DeepEP` 10.5k、`DeepGEMM` 9.3k | harness：everything-is-a-plugin；内核三件套是 CUDA 学习天花板；V3 repo 仅 19 文件（模型卡式） |
| QwenLM | `qwen-code` 31.3k、`Qwen3` 27.8k、`Qwen-Agent` 17.3k、`Qwen3-Coder` 16.9k | qwen-code：TS monorepo CLI agent 教材 |
| MoonshotAI | `kimi-code` 8.4k、`Kimi-K3` 9.2k、`MoBA` 2.2k；`kimi-cli` 已归档 | changesets 发布流；MoBA 长上下文注意力 |
| zai-org | `ChatGLM-6B` 40.8k、`Open-AutoGLM` 26.8k、`GLM-5` 7.5k、`ZCode` 9.2k | 中文 LLM 工程史；GUI agent |
| MiniMax-AI | `skills` 14k、`MiniMax-H3` 12.7k、`Mini-Agent` 3.1k | **Mini-Agent 是最小可教学 agent** |
| bytedance | `deer-flow` 86.4k、`UI-TARS-desktop` 39.6k、`UI-TARS` 11.7k | 长程 SuperAgent harness；GUI agent |
| baichuan-inc / 01-ai | `Baichuan2` 4.1k、`Yi` 7.8k | **生命周期负样本**，用于演示停滞/归档识别 |

**基础设施框架**：`vllm` 98.7k（推理引擎第一教材）、`sglang` 39.7k（kernel/router/runtime 三包分离）、`llama.cpp` 138.9k（ggml + 量化）、`ollama` 189.9k（产品化封装）、`langchain` 150.7k（多包重构史）、`langgraph` 46.2k（Pregel/BSP + checkpoint）、`llama_index` 53.2k（插件式 integration）、`dspy` 39.5k（一天可读完）、`crewAI` 61.8k、`OpenHands` 95.4k（全栈 agent 平台）、`SWE-agent` 21k（ACI 设计）。

### 11.3 MCP 现状

| 维度 | 2026-12 现状 |
| --- | --- |
| 规范 | **2026-07-28** 为当前稳定版；下一版目标 2027-03-30 |
| 破坏性变化 | 核心无状态化（移除 `initialize` 握手与 `Mcp-Session-Id`，版本/能力放请求 `_meta`）；授权统一 OAuth 2.0/OIDC；Tasks/Apps 移为 `ext-` 扩展；Roots/Sampling/Logging 据报弃用（以 changelog 为准）；支持 header 路由与可缓存列表 |
| 治理 | 2025-12 起由 AAIF（Linux Foundation）托管 |
| SDK | `python-sdk` 25.1k（结构最干净）、`typescript-sdk` 13.9k、Rust/Go/Java/C# |
| 参考服务器 | `servers` 92.8k——单目录单职责，学习价值最高 |
| Registry | 仍为 preview；`server.json` + `mcp-publisher` CLI；约 **75k–88k** 条（口径不一）；~68% 为 remote；top-10 发布者占 17.5%（刷量严重） |

**学习内容分三层**：协议（spec repo）→ SDK 实现（python-sdk）→ 服务器工程（servers / playwright-mcp）。必须内置安全评级（tool poisoning / 越权 / 供应链）。

### 11.4 Agent Skills 现状

- 格式：`SKILL.md`（YAML frontmatter 至少 `name` + `description`）+ 可选 scripts/resources；**渐进式披露**（metadata → 正文 → 附件按需加载）；正文建议 <500 行。
- 标准：`agentskills.io`（开放规范 + 参考 SDK），2026-10-22 由 Anthropic 捐给 AAIF，宣称 40+ 工具支持。
- 生态：`skills.sh`（Vercel）7 个月 100 万+ skills、2.8 亿次安装；但**极度集中**：top 0.04%（375 个）占 62% 安装。
- 权威 repo：`anthropics/skills`（spec/template/skills 三件套）、`openai/plugins`（`.system/.curated/.experimental` 分级）、`huggingface/skills`、`MiniMax-AI/skills`、`google-deepmind/science-skills`。
- 安全：`NVIDIA/SkillSpector` + Verified Skills 签名目录。

### 11.5 「值得学习」的判定

**A 级特征**：单一明确入口；顶层目录语义自解释（`core/ adapters/ runtime/ cli/`）；有 ARCHITECTURE/DESIGN 或 ADR；测试与源码同构；扩展点有注册表；CONTRIBUTING + devcontainer + 一键测试。

**反面清单（平台必须显式标注）**：
- 模型卡式 repo：`DeepSeek-V3` 仅 19 文件，只能学推理脚本与模型卡。
- 营销式 repo：`claude-code` 无源码；`generative-models` 已停更。
- 巨型单包：`transformers` 170k★、数千文件，必须切"单模型目录"。
- 无测试/无 CONTRIBUTING：`qwen-code` 根目录 tests=0（在 integration-tests/）；`sglang` 无 CONTRIBUTING。

**零成本信号**（GitHub API + jsdelivr 文件树，无需 clone）：docs 目录、测试密度、CONTRIBUTING/SECURITY/devcontainer、ADR/RFC、examples 数量、CI workflow 数、AGENTS.md/CLAUDE.md、pushed_at。

**建议评分**：

```
Learnability = 100 × (
  0.22 Docs + 0.18 Tests + 0.18 Structure + 0.12 Contrib
+ 0.10 Churn + 0.10 AgentReady + 0.10 SizeFit
)
```

同时输出 **Overall** 与 **Slice**（如 `vllm/core/` 的切片分），因为巨型 repo 整体分低但切片分极高。

**三层学习地图**：5 分钟地图（目录树 + 一句话职责）→ 30 分钟主链路（一次请求/一次 agent turn 经过哪些文件）→ 扩展练习（新增一个 model/backend/tool，改哪 3 个文件）。

### 11.6 更新追踪的信号与流水线

**信号优先级**：Releases（★★★★★）> RFC/ADR/设计文档（★★★★★）> 模型卡/benchmark（★★★★★）> 公开 API 签名变化（★★★★★）> License（★★★★★）> 归档/转移（★★★★★）> PR 描述/review（★★★★）> commit 语义（★★★★）> 依赖/工具链（★★★）。

**diff → 摘要流水线**：
1. 采集 release/PR/commit 范围；
2. 过滤 lockfile/vendor/生成物/二进制/模型权重/测试快照；
3. 按语义单元切块，优先抽公开 API 签名 diff（Python griffe、TS api-extractor、Rust cargo public-api、配置 JSON Schema）；
4. 同 PR 多 commit 合并、同主题跨 PR 聚类；
5. LLM 结构化摘要，强制引用 `file:line`；
6. 分类：ADDED / CHANGED / FIXED / BREAKING / SECURITY / LICENSE / DEPRECATED / PERF；
7. 仅 BREAKING/LICENSE/SECURITY 必审，其余抽检。

**关键设计：`learning_impact` 字段**——把代码变化映射到"平台上哪几节课/哪段架构图过期了"。这是学习平台相对 changelog 工具的差异化价值。

**变更预算**：大厂 repo 日更，全量 diff 不可行；按「公开 API + 顶层结构 + LICENSE + release」四类白名单触发 LLM，其余只记事件。

**P0 告警**：新模型发布、breaking API、License 变更、归档/转移、安全漏洞/恶意 skill。

### 11.7 对产品的直接影响

1. **双源建模**：GitHub repo ↔ Hugging Face 模型卡建立实体关联。
2. **归档/迁移一等公民**：维护 `successor_of` 关系（kimi-cli→kimi-code、autogen→agent-framework、TGI→vllm/sglang、openai/skills→plugins）。
3. **每个 repo 配置追踪策略**，而非统一轮询；加变更预算。
4. **license 逐文件解析**：大量 `NOASSERTION`，`LICENSE-CODE` / `LICENSE-MODEL` 分离常见。
5. **规范层只订阅 AAIF**。
6. **中文文档是差异化但稀缺**：官方中文集中在 DeepSeek/Qwen/Moonshot/智谱/百川/ByteDance，海外几乎为零，需自建翻译层并标注"机器翻译"。
7. **Skill/MCP 推荐必须过安全评级**。

---

## 12. 调研结论汇总

| 维度 | 结论 |
| --- | --- |
| 数据源 | GitHub API 为主（App + ETag + `stargazers/history`），GH Archive/OpenDigger 仅作发现与回填；OSS Insight 已死；所有时序带 `metric_version` |
| 指标 | 增长用收缩增长率 + 可信度；使用度用多代理加权；健康度用百分位；可学习性用五桶/七维 rubric |
| 竞品 | 不做免费 AI Wiki；差异化 = Verified Run + Architecture Diff + Cited & Cheap |
| 代码分析 | 四级精度，L0–L2 确定性，L3 才用 LLM；一切结论带 evidence |
| 本地运行 | 识别与验证是瓶颈；诚实展示 A/B/C/D；microVM 沙箱；共享 demo 池 |
| AI 生态 | 双源（GitHub + HF）；归档/迁移一级信号；MCP/Skill 需安全评级 |
| 架构 | ClickHouse + Postgres(pgvector/pg_search) + Redis + S3；BullMQ 起步，Dagster 接批；DeepSeek flash 默认 + pro 兜底 |
| 成本 | 单仓架构分析约 $0.10，必须分级到 Tier A/B/C；off-peak + 前缀缓存省 50× |
