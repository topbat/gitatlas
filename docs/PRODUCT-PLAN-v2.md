# GitAtlas（码图志）产品方案 v2

- 版本：v2.3（决策已批复：范围/通知/账号/规模/榜单/UI 基线冻结）
- 日期：2026-12-13
- 状态：**已确认，进入开发**（§13 十项决策已批复；原型 `prototype/` 为 UI 基线）
- 原型：`prototype/index.html`（多文件、零依赖、可直接打开）覆盖 §3 全部页面；视觉基线 = C 纸白蓝（亮色），A 深空青 / B 石墨紫作为可选主题保留（token 化）
- 关系：本文取代 `docs/PRD.md` §5/§6 作为范围基线；`METRICS/DEEP-DIVE/DIAGRAMS/I18N/ARCHITECTURE` 继续作为领域设计引用源，不在此复述
- 三条硬诉求：①趋势发现（含"为什么上榜"）②单项目深度学习页（产品核心）③全 Node 单语言栈 + 可靠采集闭环
- 阅读指引：§5 回答"页面放什么"，§7 回答"每块内容怎么生产"，§8 回答"做到什么程度算深入"，§9/§10 回答"数据从哪来、存哪里、坏了怎么办"；**附录 A/B 给出成品实物**（附录 A = vllm 深读页 23 块全文案，附录 B = 榜单"为什么上榜"逐因子演算）

---

## 1. 需求重述（诉求 → 验收口径）

本章回答：三条硬诉求分别落到哪个模块、验收时量什么。

| # | 用户诉求 | 方案落点 | 验收口径 |
| --- | --- | --- | --- |
| 1 | **趋势发现**：最近受欢迎 / stars 增长最快 / fork、issue、PR、贡献者、release 频率、首次响应、依赖数等关键指标；**"为什么上榜"透明解释** | 榜单矩阵页（§3）+ 指标公式沿用 `METRICS.md` §3–§5、榜单口径 §7；新增 `why_on_list` 因子数据结构与 UI（表结构见 §10.2） | 6 类榜单（Trending 今日/7 日 / Fastest / Most-Used / New / Most-Active）每小时重算并显示 `as_of`；每条目展示贡献最大的 2 个因子 + 可信度 C + 数据截至时间；`C<0.4` 不进主榜；点击因子可看定义/公式/来源（对齐 `METRICS.md` §9） |
| 2 | **单项目深度学习页**：介绍、问题、场景、技术栈、模块、状态、架构图、数据流/调用链、本地部署（含中间件）、依赖/被依赖、时间轴（人话摘要+breaking）、中文文档、问答、关键文件导读、贡献者洞察、安全公告——聚合一页 | §5 信息蓝图：Tab 化单页，全部信息块标注数据来源与生产方式（§5）；深度内容生产细节见 §7，深度验收标准见 §8 | Tier A 仓库单页覆盖 16 类信息块（§5 表）≥14 块非空；AI 结论全部带 `file:line` 引用可跳转且通过引用校验（§8.1）；首屏 LCP < 2.5s；stale 内容显示"基于 v某版本"（对齐 `DEEP-DIVE.md` §6） |
| 3 | **全 Node 单语言栈 + 采集可靠闭环** | §6 技术栈决策（Python analyzer → web-tree-sitter 迁移）；§9 采集闭环（BullMQ repeatable + cron、ETag、配额池、退避重试、死信队列、状态看板） | 仓库内产品运行时零 Python（仅文档构建 mkdocs 例外）；采集任务成功率 ≥99%、失败 100% 进 DLQ 可重放；看板展示每任务成功率/下次刷新/积压深度/最近错误；订阅 release 后 15 分钟内产生通知事件 |

---

## 2. 用户与场景（3 类画像）

本章回答：做给谁用、主场景是什么、入口在哪。

| 画像 | 特征 | 主场景 | 首要入口 | 对应诉求 |
| --- | --- | --- | --- | --- |
| **P1 成长型开发者**（主力） | 1–5 年经验，想提升架构能力 | 每周看榜单挑项目 → 进深读页看懂架构 → 本地跑起来 → 追问细节 | 榜单 / 深读页 | 1 + 2 |
| **P2 AI 工程师** | 做 Agent / RAG / 模型应用 | 订阅 DeepSeek / Anthropic 等组织仓库，只看 release 人话摘要与 breaking，读中文文档 | 深读页时间轴 Tab / 通知 | 1 + 2 |
| **P3 技术选型者 / TL** | 为团队选型 | 看健康度、安全公告、依赖生态、贡献者 bus factor，判断"还值不值得投入" | 深读页概览 + 生态 Tab | 1 + 2 |

> PRD §3.1 的 P4 贡献者 / P5 创作者降为 V2 边缘场景，v2 不为其做专门功能。

---

## 3. 信息架构：站点地图

本章回答：全站有哪些页面、每页回答什么问题、哪些阶段交付。

| 路由 | 页面 | 回答什么问题 | 阶段 | 沿用/重做/新增 |
| --- | --- | --- | --- | --- |
| `/` | 首页 | 现在什么值得看？今日趋势 Top + AI 雷达摘要 | MVP | 重做（v1 观感粗糙） |
| `/trending` | 榜单矩阵 | 最近受欢迎/增长最快/使用最广/新项目/最活跃；每条"为什么上榜" | MVP | **新增** |
| `/trending/[board]` | 单榜单详情 | 这一类里排名、趋势曲线、因子解释 | MVP | **新增** |
| `/repos/[owner]/[repo]` | **单项目深读页（核心）** | §5 全部信息块 | MVP 起骨架，逐 Tab 补齐 | 重做（v1 详情页推倒） |
| `/repos/[owner]/[repo]/docs/[path]` | 中文文档阅读器 | 这篇英文文档说了什么（三态切换） | M3 | 沿用 `I18N.md` §1 |
| `/compare` | 项目对比 | 两个同类项目选哪个 | V1 | 沿用 PRD M7 |
| `/watch` | 订阅与通知中心 | 我关注的项目发生了什么；通知渠道管理 | M3 | 沿用 PRD W1–W4 |
| `/library` | 收藏 / 笔记 | 我学过什么、记了什么 | V1 | 沿用 PRD C1/C2 |
| `/methodology` | 口径说明 | 每个数字怎么算的（SEO + 信任页） | MVP | **新增**（内容取自 `METRICS.md`） |
| `/admin/pipeline` | 采集可观测看板 | 每个采集任务成功率/下次刷新/积压/死信 | MVP | **新增** |
| `/admin` | 管理后台 | 数据源、AI 任务、内容审核 | MVP | 沿用 PRD P6 |

---

## 4. 功能总清单（合并现有资产 + 新增，按阶段）

本章回答：每个功能的设计出处、交付阶段与"沿用/重做/新增"处置。

标注：沿用=直接引用已有设计；重做=v1 有实现但需推翻重写；新增=v1 无。

| 功能组 | 功能 | 设计引用 | 阶段 | 标注 |
| --- | --- | --- | --- | --- |
| 趋势发现 | 5 类榜单 + 多维筛选 | `PRD.md` D1/D2、`METRICS.md` §7 榜单口径 | MVP | 新增（v1 无榜单） |
| 趋势发现 | **"为什么上榜"因子解释** | `METRICS.md` §7（原则已有）；数据结构 §10.2 | MVP | **新增**（因子结构化落库 + UI） |
| 趋势发现 | 榜单防刷与可信度 C | `METRICS.md` §3.4 | MVP | 沿用公式，新增实现 |
| 趋势发现 | star 历史精确回填 | `METRICS.md` §1.2（stargazers/history） | MVP | 新增实现 |
| 趋势发现 | AI 组织雷达、归档/successor 追踪 | `PRD.md` D3/D9 | V1 | 沿用设计 |
| 趋势发现 | Topic 聚合页、相似推荐 | `PRD.md` D4/D5 | V1/V2 | 沿用 |
| 项目页 | 指标卡 + 趋势图 | `PRD.md` M1–M3 | MVP | 重做 UI |
| 项目页 | 健康度评分 | `METRICS.md` §5（公式全量） | MVP | 沿用公式，新增实现 |
| 项目页 | 可学习性七维评分 | `METRICS.md` §6 | MVP | 沿用公式，新增实现 |
| 项目页 | 架构图（C4/依赖/时序/状态机） | `DIAGRAMS.md` §1 P0 四图 + §2 IR；生成流水线 §7.4 | M2 | 沿用 IR，渲染栈不变 |
| 项目页 | 数据流/调用链路 | `DIAGRAMS.md` §1 #5/#7；主链路构建 §7.2 | M2 | 沿用 |
| 项目页 | 本地部署步骤（含中间件） | `PRD.md` R1/R2、`METRICS.md` §6.3 可运行度 | M2 | 沿用 runbook-worker（TS 已有） |
| 项目页 | **安全公告追踪**（OSV / GH Advisory） | `PRD.md` W2、`METRICS.md` §5 安全维度 | MVP 简版→M2 完整 | **新增** |
| 项目页 | **贡献者洞察**（bus factor、活跃分布、增长） | `PRD.md` V2 项提前 | M2 | **新增** |
| 项目页 | **依赖/被依赖生态** | `PRD.md` M5、`METRICS.md` §4 | M2 | **新增**（ecosyste.ms + manifest） |
| 项目页 | 版本时间轴（人话摘要+breaking） | `PRD.md` A3；聚合规则 §7.6 | M2 | 沿用 diff-worker 设计 |
| 项目页 | 关键文件导读 + 学习路径 | `PRD.md` L4 | M2 | 沿用 |
| 项目页 | 仓库问答（带引用） | `PRD.md` A1/A2 | M3 | 沿用 rag-worker（TS 已有） |
| 项目页 | 深读七章 A1–A7 + 测验 | `DEEP-DIVE.md` §1–§3 | M2 起按 DEEP-DIVE 实施顺序 | 沿用 |
| 项目页 | 中文文档（三态 + 术语库） | `I18N.md` §1–§3 | M3 | 沿用 translator（TS 已有） |
| 学习 | 学习教练计划（按水平排课+复习） | coach-worker（`services/coach-worker`，已有实现）；产品化 §7.7 | V1 | 沿用算法，新增入口与进度 |
| 追踪 | 订阅 + 更新事件流 | `PRD.md` W1/W2 | MVP（事件入库）→ M3（通知渠道） | 沿用 |
| 追踪 | **通知渠道**（站内 / 邮件 / RSS，优先级见 §13） | `PRD.md` W3/W4 | M3 | **新增** |
| 个人 | 收藏 / 笔记 | `PRD.md` C1/C2 | V1 | 沿用 |
| 平台 | 账号（GitHub OAuth）、中文界面 | `PRD.md` P1/P2 | MVP | 沿用 |
| 平台 | **采集可观测看板** | `PRD.md` §7.6 原则；字段口径 §9.3 | MVP | **新增** |
| 平台 | 管理后台、搜索 | `PRD.md` P6/P3 | MVP | 沿用 |

---

## 5. 单项目深读页信息蓝图（产品核心·深化版）

本章回答：页面每个位置放什么信息块、每块内容**从哪来、由哪个组件怎么生成、什么时候更新、生成失败显示什么**。

页头固定：名称/组织/一句话定位 + 指标条（star/fork/贡献者/健康度/可学习性/可信度 C，全部可点开看口径）+ "数据截至时间"。

**四元组约定**（每块必填）：`数据来源（采集/静态分析/AI/用户）`、`生成方式（规则 | AI | 混合，具体到组件）`、`更新触发（定时 | 事件 | 按需）`、`失败降级`。深度内容的具体生产步骤见 §7 对应小节；**全部 23 块的成品文案实例（vllm-project/vllm，可直接视为页面内容）见附录 A**。

### 5.1 概览 Tab

| 信息块（回答的问题） | 数据来源 | 生成方式 | 更新触发 | 失败降级 |
| --- | --- | --- | --- | --- |
| 基本介绍 + AI 一句话摘要（这是什么？） | 采集（REST repo + README raw）+ AI | 混合：collector 抓 README → deepdive-worker L1 快读 flash 摘要（§7.1；`ARCHITECTURE.md` §8.9） | 事件（push 后 README 变更重算）+ Tier A 每季刷新 | 只显示 repo description + README 首段，角标「AI 摘要未生成」 |
| 解决什么问题 / 适用场景 / **不适用场景**（适不适合我？） | AI + 静态分析 | AI：deepdive-worker A6 章节（pro，`DEEP-DIVE.md` §1）+ 可学习性信号输入 | 事件（source_commit 变更，按 §6 章 DEEP-DIVE 增量规则） | 隐藏该卡（不渲染空卡），L1 快读「定位」条目顶替 |
| 技术栈画像：语言/框架/构建/运行时 EOL（用什么写的？） | 采集（/languages、manifest）+ 静态分析 | 规则：manifest-deps 解析 package.json/pyproject 等构型识别；运行时 EOL 查静态版本表（`METRICS.md` §6.1） | 事件（push 触发 manifest-deps）+ 每周兜底 | 只显示 /languages 字节占比；识别不出框架则不显示框架行 |
| 可学习性雷达 + 一句话结论（值不值得学？） | 静态分析 + 采集 | 规则：metrics-rollup 按七维公式计算（`METRICS.md` §6），结论模板拼装非 LLM | 定时（每日 rollup 02:00） | 显示已算出的维度 +「信号不足」标注；无 docs 信号时文档维显示 `—` |
| 健康度评分 + 维度拆解（还活着吗？响应多快？） | 采集（issue 首次响应、PR 合并时长、release 节奏） | 规则：metrics-rollup 八维加权（`METRICS.md` §5），每维点开看公式 | 定时（每日 rollup） | 缺失维度显示 `—` 并降 data_confidence（`METRICS.md` §9），不臆造 0 |

### 5.2 架构 Tab

| 信息块 | 数据来源 | 生成方式 | 更新触发 | 失败降级 |
| --- | --- | --- | --- | --- |
| 整体架构图（C4 Context/Component）（大概怎么分层？） | 静态分析 + AI | 混合：analyzer 产 IR → diagram-builder ELK 布局 → 渲染（§7.4）；LLM 仅标签/分组名 | 事件（analyze 完成）；版本化 `(repo_id, commit_sha, diagram_type)` | 隐藏图 + 显示分层清单（entry/api/svc/domain/infra 表格）；布局失败同此 |
| 模块划分 + 依赖方向（循环高亮）（代码怎么组织的？） | 静态分析 | 规则：dependency-cruiser（JS/TS）/ tree-sitter import 图 + Tarjan SCC 折环红高亮，全确定性 | 事件（analyze 完成） | 目录树静态分组视图；循环检测失败标注「循环检测不可用」 |
| **状态设计**（任务/连接生命周期状态机）（状态怎么流转？） | 静态分析 + AI | 混合：ast-grep 枚举扫描 + 迁移调用点 → LLM 候选集内裁决（§7.5，宁缺毋滥） | 事件（analyze 完成） | 无有效候选 → 整卡隐藏（不显示空状态机） |
| 数据流 / 核心调用链路（一次请求经过哪些模块？） | 静态分析 + AI | 混合：框架指纹识别入口 → import 图 BFS 至 infra/外部调用 → steps 序列（§7.2）；LLM 仅 step 标签 | 事件（analyze 完成） | 入口识别失败 → 显示 L1 快读「阅读顺序」；图构建失败 → 只列入口清单 |
| 深读章节 A1–A7（为什么这样设计？） | AI + 静态分析 | AI：deepdive-worker map-reduce（`DEEP-DIVE.md` §2 流水线 ①–⑦），按其文档实施顺序逐步点亮 | 事件 + Tier A 每季刷新；失效按 `DEEP-DIVE.md` §6 白名单 | 章节级 `partial/stale` 标注；引用校验失败降文件级引用 + 降置信度；未生成显示「生成中」+ 预计时间 |

### 5.3 运行 Tab

| 信息块 | 数据来源 | 更新触发 | 生成方式 | 失败降级 |
| --- | --- | --- | --- | --- |
| 可运行度评级 A/B/C/D + 失败原因（能跑吗？） | 静态分析 + AI + 沙箱 | 混合：runbook-worker 解析（compose/devcontainer/Makefile/scripts）→ E2B 沙箱执行 `verify`（`ARCHITECTURE.md` §8.10–8.11）；评级口径 `METRICS.md` §6.3 | 事件（manifest/README 变更） | 未验证 → C 评级 +「静态识别未验证」标注 + 失败原因分类（缺系统库/GPU/license 等） |
| 本地部署步骤 + 中间件 + 环境变量 + 端口 + 就绪判断（怎么跑起来？） | 静态分析 + AI | 混合：规则解析 `.env.example`/compose 端口映射为骨架 → flash 补注（每条指令带 evidence `file:line`，硬要求） | 事件（同上） | 解析失败 → 只透传 package scripts 与 `.env.example` 原文；沙箱失败保留步骤但标「未验证」 |

### 5.4 时间轴 Tab

| 信息块 | 数据来源 | 生成方式 | 更新触发 | 失败降级 |
| --- | --- | --- | --- | --- |
| 版本发布记录（每版人话摘要 + breaking 标注 + 性能数字 + 迁移步骤）（最近变了什么？影响我吗？） | 采集（/releases、/tags）+ 静态分析 + AI | 混合：breaking 检测为**纯规则**（semver major / BREAKING CHANGE footer / 公开 API 签名 diff）；摘要 flash、breaking 详情 pro（§7.6） | 事件（releases 任务 15 分钟轮询） | LLM 失败 → 显示 release title + body 首段原文；breaking 标记不受影响（规则层独立于 LLM） |
| 更新事件流（release/commit/归档/迁移）（项目动态） | 采集 | 规则：collector 写 events 表（§10.3），UI 按类型过滤 | 事件（实时入库） | 原始事件总是可用（采集层保证），无额外降级 |

### 5.5 生态 Tab

| 信息块 | 数据来源 | 生成方式 | 更新触发 | 失败降级 |
| --- | --- | --- | --- | --- |
| 依赖清单 + 依赖健康（我引用它安全吗？） | 采集（manifest、OSV、ecosyste.ms） | 规则：repoDeps 落库 + advisories 版本区间求交标记「有漏洞/停滞/过时」 | 事件（push）+ 每日 | 只显示 manifest 原文解析；第三方源失败显示 `—` 并标注来源不可用 |
| 被依赖数（多少人在用？） | 采集（ecosyste.ms） | 规则：dependentsCount 落库；**标注口径与 CC BY-SA**（`METRICS.md` §1.2：无官方 API） | 定时（每日） | 显示 `—` +「无官方 API，第三方源暂不可用」，绝不显示 0 |
| **安全公告列表**（advisory、影响版本、修复版本）（有已知漏洞吗？） | 采集（GH Advisory + OSV） | 规则：advisories 匹配 → repoAdvisories 关联「受影响版本区间 + 修复版本」 | 定时（每日） | 无匹配显示「未检出」≠「无漏洞」（页脚固定免责口径）；源失败显示「同步失败于 HH:mm」 |

### 5.6 文档 Tab

| 信息块 | 数据来源 | 生成方式 | 更新触发 | 失败降级 |
| --- | --- | --- | --- | --- |
| 翻译后中文文档（原文/译文/双语三态 + 术语悬浮 + 机器翻译标注）（中文资料有吗？） | 静态分析（mdast）+ AI | 混合：translator 管线（`I18N.md` §2：术语表注入 + 代码 hash/锚点/术语 lint 校验） | 定时（每日镜像）+ 按需（Tier C 单页入队） | 段级失败标 `partial` 显原文；渲染失败回退原文页；无翻译显示「加入翻译队列」按钮 |

### 5.7 学习 Tab

| 信息块 | 数据来源 | 生成方式 | 更新触发 | 失败降级 |
| --- | --- | --- | --- | --- |
| 关键文件导读（入口/核心/配置 + 阅读顺序）（从哪个文件开始读？） | 静态分析 + AI | 混合：analyzer（入口 + PageRank top + hotspot top + 配置，≤120 文件）→ L1 摘要拼装阅读顺序（`PRD.md` L4） | 事件（analyze 完成） | 只显示 PageRank top 文件清单（无一句话导读） |
| 问答（带 `file:line` 引用，可追问）（还有哪里不懂？） | AI + 静态分析（chunks 索引） | AI：rag-worker（BM25+向量 RRF → rerank → 生成 → 引用校验，`ARCHITECTURE.md` §8.6） | 按需（用户提问；热门问答全局缓存） | 引用校验失败重生成 ≤2 次 → 仍失败降为文件级引用 + 标低置信；无法回答明确拒答并指向关键文件导读 |
| 深读测验（每章 3 题，可证伪）（我学会了吗？） | AI | AI：deepdive-worker 每章 quiz 生成，答案必须可从 `file:line` 证实（`DEEP-DIVE.md` §3） | 事件（章节生成完成） | 章节无 quiz 显示「测验生成中」；答题结果计入学习进度（C3） |

### 5.8 贡献者 Tab 与页头动作

| 信息块 | 数据来源 | 生成方式 | 更新触发 | 失败降级 |
| --- | --- | --- | --- | --- |
| 贡献者洞察：总数、90 天活跃、bus factor、Top 贡献者画像、增长趋势（谁在维护？靠一个人吗？） | 采集（GraphQL contributors + commit 明细） | 规则：contributors/contributorStats 聚合（`METRICS.md` §5 bus factor 口径）；单人项目显示「bus factor = 1」风险提示不判低分 | 定时（每周一） | 只显示总数 + bus factor；GraphQL 分页中断按已取页数入库（部分数据可用） |
| 页头动作：订阅 / 收藏 / 分享 / 图表导出 | 用户 | 规则：subscription/note/collection CRUD；导出走 IR 服务端重渲（`DIAGRAMS.md` §6） | 实时（用户操作） | 无（纯 CRUD）；未登录 → 引导登录（决策点 §13-3） |

> 首屏三问（3 秒内）：这是什么（介绍）→ 值不值得学（可学习性+健康度）→ 怎么跑（评级）。与 `PRD.md` §5 口径一致，v2 只重做视觉与交互。
>
> 降级总原则：**宁可显示 `—` 与「未生成」，绝不显示 0 或编造内容**（`ARCHITECTURE.md` §4.4 口径）；AI 块永远带「基于 commit sha + 时间」标注。

---

## 6. 全 Node 技术栈决策

本章回答：为什么全栈 Node 可行、Python analyzer 怎么迁、代价是什么。

### 6.1 选型总表

| 层 | 选型 | 标注 |
| --- | --- | --- |
| 前端 | Next.js 15（App Router）+ Tailwind + shadcn/ui + React Flow / Cytoscape（渲染栈沿用 `DIAGRAMS.md` §3） | 沿用框架，**UI 设计系统重做**（v1 观感差的主因；视觉基准见 §13-9） |
| API | Fastify 5 + tRPC v11 + Drizzle（`ARCHITECTURE.md` §0.1 D7） | 沿用 |
| 任务队列 | **BullMQ（repeatable jobs + cron）**，Redis 共用 | **新增**（替代 Dagster 计划，全 Node 闭环；`ARCHITECTURE.md` §6.1 的 Dagster 仅在 100 万仓档再评估） |
| 存储 | Postgres（pgvector + pg_search）+ ClickHouse + Redis + S3（`ARCHITECTURE.md` §5） | 沿用 |
| AI | DeepSeek flash 优先 + pro 兜底，走 ai-gateway（TS 已有） | 沿用 |
| 代码分析 | **web-tree-sitter（WASM）+ worker_threads 池** | **重做**（替换 Python analyzer） |

### 6.2 Python analyzer → Node tree-sitter 迁移方案

| 项 | 决策 |
| --- | --- |
| 目标产物 | `services/analyzer`（Python）→ 重写为 TS 包，输入 git worktree / commit，输出**不变**：沿用 `packages/shared/src/ir.ts` 的 IR schema（下游 diagram-builder / deepdive / translator 零改动） |
| 运行时 | **web-tree-sitter（WASM）为默认**。理由：grammar 与 Python 版同源（官方仓库均发 `.wasm`），Windows 开发机与 Linux 生产环境零原生编译矩阵，符合"单语言栈"诉求；性能差异用 worker_threads 解析池（并发 = CPU 核数）摊平 |
| Native 取舍 | `tree-sitter` npm（native binding）仅作为**性能逃生门**：若基准测试显示热点路径（Tier A 全量批解析）慢 >2×，则批处理通道切 native，交互/按需通道保持 WASM；两者 API 同构，切换只动解析器工厂。不做双实现并行 |
| 语言范围 | 首批 6 语言对齐现 Python 版（TS/JS/Go/Rust/Python/Ruby）+ Java/C#（补齐 PRD §11 的 8 语言验收） |
| 依赖分析 | JS/TS 用 dependency-cruiser，其余语言 tree-sitter import 图（`DIAGRAMS.md` §1 #4，madge 禁用口径不变） |
| 语言服务 | 保留 `analyzer_version` 字段（`ARCHITECTURE.md` §8 迁移版本规则），Python 版结果标记废弃，按仓库灰度重算 |
| 移除项 | 根 `requirements.txt` 仅服务文档站构建（mkdocs），不属于产品运行时，保留但注明例外 |

### 6.3 全 Node 收益与代价

| 收益 | 代价与缓解 |
| --- | --- |
| 单语言团队（3 人即可覆盖全栈，`ROADMAP.md` §1 分工简化为 前端/后端/AI 各 1） | WASM 解析较 native 慢（量级 10–30%）：解析池 + 增量解析（tree-sitter 原生能力）+ Tier 分批 |
| 类型安全端到端（IR → tRPC → UI） | 重写 analyzer 有回归风险：迁移门禁 = 新旧版本对 100 个种子仓库的 IR diff 抽检一致率 ≥90%（符号级） |
| 部署镜像统一（无 Python 侧独立服务与 venv） | ClickHouse SQL 仍在 Node 侧用 chclient 直连，无需 ORM |

---

## 7. 深度内容生产线（每块深度内容怎么自动生产）

本章回答：§5 里那些"看起来需要资深工程师写"的内容（5 分钟地图、30 分钟主链路、扩展练习、架构图、状态机、时间轴、学习计划）——**每一条如何被流水线自动生产出来**，含输入、规则、prompt 骨架、校验与降级。共性约束：LLM 只做命名/裁决/摘要，**连线、顺序、事实一律来自确定性分析**；一切结论带 `file:line` 证据（§8）。各流水线的产出长什么样，见附录 A 同名信息块。

### 7.1 5 分钟地图（目录树 + 职责一句话）

| 项 | 设计 |
| --- | --- |
| 目录树 | `git trees API（recursive=1）` 一次调用取全量 path+blob SHA；前端渲染折叠树，截取深度 ≤2 的前缀、按文件数取 **top 80 目录**。纯确定性，无 LLM |
| 职责一句话 | 三级来源：① analyze 已跑 map 阶段 → **复用文件摘要聚合**（多数目录零成本：取目录内文件摘要关键词拼接）；② 无摘要的目录 → flash 批量标注；③ LLM 不可用 → 只显示目录名 + 文件数 |
| Prompt 骨架（稳定→变化排列，命中前缀缓存） | 见下方代码块 |
| 输出校验 | 严格 JSON 数组；每条 ≤20 字；「未知」占比 >30% → 整批判失败；JSON 解析失败重试 1 次 → 仍失败降级 ③ |
| 引用 | 职责卡 hover 显示依据文件（该目录 top 3 文件链接），可跳代码查看器 |
| 触发与成本 | 事件（analyze 完成）；成本 ≈$0.004/仓（`DIAGRAMS.md` §8 目录职责项） |

```
[system·永不变] 你是代码目录标注员。对每个目录输出一句中文职责（≤20字）。
只允许依据给出的「内含文件清单（及已有摘要）」下结论；证据不足输出「未知」。
严格输出 JSON：[{"path":"...","duty":"...","evidence_files":["..."]}]。
禁止提及清单中不存在的文件。
[repo·同sha稳定] {name} · 主语言 {lang} · {README第一段 ≤200字}
[dir·逐项变化]  ① {path}/ 内含：{文件名列表 ≤20，按 PageRank 排序}（已有文件摘要则各附 ≤1 句）
                ② …（每批 ≤10 个目录，拼在变化段）
```

### 7.2 30 分钟主链路（入口 → infra/外部调用）

**第一步：入口识别（框架指纹，全规则）**：

| 框架/形态 | 指纹（ast-grep / 词根） | 产物 |
| --- | --- | --- |
| FastAPI（Py） | `@app.get/post/put/delete` 装饰器、`APIRouter` include | route → handler fn |
| Express/Fastify（JS/TS） | `app.get(`/`app.post(` + `listen(` 调用点 | route → handler |
| Nest（JS/TS） | `@Controller` / `@Get` 装饰器 | route → controller method |
| Go | `func main()` + `http.HandleFunc(`/`gin.`/`echo.` 注册 | main / 路由注册点 |
| Rust（axum/actix） | `Router::new()`、`#[get("...")]` | route → handler |
| CLI | package.json `bin` 字段；main 文件词根（`main.go`/`__main__.py`/`index.ts`/`cli.rs`） | main fn |
| 框架未命中 | README「Quickstart/Usage」代码块命令提取 | 入口线索，confidence ≤0.5 强制「推断」标注 |

**第二步：主链路 BFS**：从入口 handler 出发，在**文件级 import 图**上 BFS；边过滤：只展开 svc/domain 层；命中 infra 特征即收敛为终端节点——infra 特征由 ast-grep 指纹识别（ORM 调用、`publish(`/队列生产、`fetch(`/`axios` 外部 HTTP、config/env 读取）。产出 1 条主链路（优先经过 PageRank 最高节点的最长路径）+ 最多 2 条备选；每 step = `{序号, file:line, 符号, 一句话}`。

**第三步：断点标注规则（确定性）**：

| 断点情形 | 判定方式 | UI 标注 |
| --- | --- | --- |
| 动态 import / 反射 | `import()` 参数非常量、`getattr` 调用 | 虚线 +「推测」 |
| 事件/消息发布但消费者未定位 | publish 指纹命中、consume 端 topic 无匹配 | 「异步边界：消费者未定位」 |
| 跨进程 / 外部服务 | http/sql/mq 边到达 external 节点 | 终端节点标「外部」 |
| 深度/扇出超限 | depth >8 或节点扇出 >20 | 截断「…」+ 悬浮说明 |

LLM 职责：仅为每个 step 写 ≤15 字标签，**不得新增、删除或重排 step**（`DIAGRAMS.md` 铁律 3）。降级：入口识别失败 → 用 L1 快读「阅读顺序」替代；import 图构建失败 → 只显示入口清单。

### 7.3 扩展练习（改哪 3 个文件）

| 项 | 设计 |
| --- | --- |
| 扩展点定位（规则先行） | ① 注册表模式：`registry`/`register_` 符号 + 字典初始化点；② 插件目录：`plugins/`/`adapters/`/`backends/` 下统一基类的实现类计数 ≥2；③ 配置驱动：config schema 中的 enum/策略项 |
| 出题（LLM） | 输入 = 扩展点证据 + A3/A6 章节摘要 + 周边文件签名；输出 schema = `{goal, files[3]（各带 file:line 与改动性质：新增/修改/注册）, steps, verify}` |
| **可验证性三条件**（不满足不出题） | ① files 必须真实存在且行号经 tree-sitter 校验；② verify 必须是仓库内可执行命令（来自 CI 配置或 package scripts）；③ 每个练习绑定 ≥1 个可运行断言（如「`pnpm test filters` 通过」）。三者缺一 → 不出练习，显示「未找到可验证练习」 |
| 衔接 | 每个练习挂 A3 边界 + A6 场景锚链接；完成后推送 A4 quiz（`DEEP-DIVE.md` §8） |
| 降级与审核 | 无扩展点 → 显示 A4 quiz 代替；新模板首月 100% 人工抽审（`DEEP-DIVE.md` §2 ⑦） |

### 7.4 架构图自动生成（IR → ELK → SVG）

| 阶段 | 做法 | 谁 |
| --- | --- | --- |
| ① IR 构建 | analyzer 静态分析产出节点/边/分组（`DIAGRAMS.md` §2 schema：`edges.origin ∈ {static, derived}`） | analyzer（规则） |
| ② 校验 | 渲染前 schema 校验：LLM 产物只允许出现在 `nodes[].label`、`edges[].label`、`groups[].label`/分组名；**连线必须来自静态分析，LLM 不得新增边或 id**（铁律，`DIAGRAMS.md` §0/§2 硬规则 1–3） | diagram-builder（规则） |
| ③ 布局 | ELK.js 服务端预布局（与前端同包保证一致），layout JSON 随 IR 缓存 | diagram-builder（规则） |
| ④ 渲染 | ≤60 节点 Mermaid 服务端预渲染 SVG 落 CDN；61–500 React Flow；501–2000 Cytoscape（PageRank top 200 + 聚合）；>2000 cosmos.gl | diagram-builder（规则） |
| ⑤ 版本化 | key = `(repo_id, commit_sha, diagram_type)`，旧 sha 永久保留（支撑架构演进图/图 diff） | — |

标签失败处置：LLM 标签校验不过 → 重生成 ≤2 次 → 回退确定性默认标签（文件名/目录名）。成本 < $0.02/仓（`DIAGRAMS.md` §8）。

### 7.5 状态机推导（宁缺毋滥）

| 步骤 | 做法 | 谁裁决 |
| --- | --- | --- |
| ① 状态枚举扫描 | ast-grep 匹配 `enum …State`、`STATUS_*`/`STATE_*` 常量组、TS union type（`'waiting' \| 'running'`）、同前缀字符串字面量聚类（≥3 个 + 同文件赋值） | 规则 |
| ② 迁移调用点匹配 | `state = X`、`setState(X)`、`transition(to)`、`status = Status::X` 赋值/调用点，抽取 `(from 上下文, to, file:line)` | 规则 |
| ③ 候选边生成 | 枚举全对 × 调用点证据过滤——**有调用点证据才成为候选** | 规则 |
| ④ LLM 裁决 | 输入候选边 + 各自周边代码段（±30 行）；输出 `keep/drop` + 语义命名（如「抢占」）+ **每条迁移必须带 file:line 证据**；证据校验不过（行号不在 chunk / 符号不出现，复用 `validate_citation`）→ **该边直接弃** | LLM（仅在候选集内） |
| ⑤ 后校验 | 孤立状态（无入边无出边）删除；环检测；最终 <4 节点或 <3 边 → 判定「无有效状态机」，整卡隐藏 | 规则 |

漏标好过错标：宁缺毋滥口径不变（`DIAGRAMS.md` §1 #8）。触发：analyze 完成；成本 ≈$0.004/仓。

### 7.6 时间轴聚合（release + tag + commit → 人话摘要 + breaking + 性能数字）

| 环节 | 做法 | 模型/规则 |
| --- | --- | --- |
| 事件解析 | /releases（15 分钟）+ /tags + commit history（GraphQL）→ releases/events 落库 | 规则（collector） |
| **breaking 检测（纯规则，三者任一命中即 true + 记录命中来源）** | ① semver major 升位（0.x 仓按 minor 升位计，惯例口径可配）；② commit message / release body 含 `BREAKING CHANGE:` footer 或 `!`（conventional commits）；③ 公开 API 签名 diff：tree-sitter 提取导出符号前后集合 → removed / signature changed（api-extractor/griffe 思路，`DIAGRAMS.md` #10） | **规则（永不依赖 LLM）** |
| 性能数字提取 | release body / CHANGELOG 的 markdown benchmark 表（含 op/s、tok/s、ms、% 数字列）→ 与上一版表格按列 diff →「吞吐 +18%」类条目；无表 → flash 从正文抽数字（输出必须附原文引用行） | 规则优先，flash 兜底 |
| 每版摘要 | 输入 = `ARCHITECTURE.md` §8.8 结构化变更集（文件统计 + API 签名 diff + 依赖变更 + Top20 关键 diff + commit 列表，**不喂原始 diff**）→ flash 产一句话 + 要点 ≤3 | flash |
| breaking 详情 | breaking 版本升级 pro：影响谁（audience）+ 迁移步骤（改哪个调用，带 before/after 签名） | pro |
| 触发链 | release 入库 → BullMQ flow：diff-worker 摘要 → 时间轴更新 → 订阅匹配 → 通知投递（§9.4 时序） | 事件 |

降级：LLM 全挂 → 时间轴仍显示 tag + 日期 + release title/body 原文 + 规则 breaking 标记；性能数字与摘要显示「生成中」。

### 7.7 学习教练计划（水平分档 + quiz 复习日 + goalDays）

直接引用 `services/coach-worker/src/coach.ts` 现有实现（`buildCoachPlan`，规则为主、确定性可测），产品化补齐入口与进度回写：

| 项 | 规则（现有实现） | 产品化补齐 |
| --- | --- | --- |
| 水平分档 | `PACING`：new 1 章/天（45 分钟）· mid 2 章/天（60 分钟）· senior 3 章/天（90 分钟）；初始档由 3 题问卷（自评经验 + 每日可用时长）确定 | 问卷 UI + 随时可改档 |
| 章节顺序 | `TEACH_ORDER`：A1 → A3 → A4 → A2 → A5 → A6 → A7（先结构后权衡，对比最后） | 只排已生成章节，未生成的显示「生成中」占位 |
| 每日练习 | 每天附该章实践项（`PRACTICE`：如「验证 1 条违背点：用度量工具复测」） | 完成打卡写入学习进度 |
| 复习日 | 计划末尾追加 reviewDay：完成全部章节 quiz 并复述主链路 | quiz 错题进 SRS 队列（1d/3d/7d/14d 间隔）再次推送 |
| goalDays 约束 | 超出目标天数 → 溢出章节合并进第 goalDays 天（`minutes` 封顶 180），`reviewDay = goalDays` | 合并时提示「档位偏低，建议升档或缩小切片范围」 |
| 触发 | 定时（每日 06:00 生成当日计划，BullMQ repeatable）+ 事件（quiz 提交即时调整错题队列） | 计划快照落库，支持周报 |

---

## 8. 每个信息块的深度标准（"深入"的可检验定义）

本章回答：什么叫"信息够深"——把「深」翻译成逐块可机检/可抽检的标准，验收时照此打分；全部不合格处置走自动重生成 ≤2 次 → 仍不合格降级为 `partial` 并明示。**按本标准展开的达标样例见附录 A**（模块卡五要素、ADR 卡三要素、时间轴项四件套均已给出成品）。

### 8.1 总则（全站硬标准）

| 标准 | 可检验定义 |
| --- | --- |
| 每结论带 `file:line` | AI 结论的每条 claim 含 `evidence[{path, lines, symbol_path, commit_sha}]`；机检：行号在 chunk 内 + 文件在该 commit 存在 + 符号出现（复用 `validate_citation`） |
| 引用可跳转 | UI 每个 `file:line` 可点开代码查看器并高亮行；抽检准确率 ≥95%（`DEEP-DIVE.md` §7） |
| fact / inference 分离 | `fact_or_inference` 字段强制；confidence <0.5 一律标「推断」（schema 强制，UI 紫「推测」徽标，同原型 `.infer` 色） |
| 置信度可解释 | 每卡显示 confidence 及来源分档（显式声明 0.95 / tree-sitter L1 0.8 / LLM 推断 ≤0.4，`DIAGRAMS.md` §2 硬规则 4） |

### 8.2 分块深度标准（五要素 / 三要素 / 时间轴项）

| 内容类型 | 深度标准（缺一即该卡判未完成） |
| --- | --- |
| **模块卡**（架构 Tab、A3） | 五要素齐：① 职责一句话（≤20 字）② 关键文件 ≤5（带 file:line）③ 对外接口（导出符号签名，来自静态分析）④ 设计要点 ≤3（每条带证据）⑤ **权衡**（放弃了什么/替代方案）。只有职责没有权衡 = 不合格 |
| **ADR 卡**（A2 权衡章） | 三要素齐：① 背景（为什么此刻需要这个决策）② 决策（选了什么 + 证据）③ **后果**（正面 + 负面 + 被放弃的替代方案）。来源优先级：ADR/RFC 文档 > commit/PR/issue 反推（后者强制标「推断」） |
| **时间轴项**（每版发布） | 四件套：① 要点列表 ≤3 ② 性能数字（有 benchmark 数据则必列，带基准口径与对比版本）③ breaking 必附迁移步骤（改哪个调用 + before/after）④ `learning_impact`（本版是否使页内图/章节 stale） |
| **练习/quiz** | 可证伪：答案必须可从 `file:line` 证实；练习必须绑定可运行断言（§7.3） |
| **场景卡**（A6） | 必须含「不适用场景」≥2 条且说明判断依据（规模/依赖重量/部署形态） |

### 8.3 反面强制（防"全正面报告"）

| 规则 | 处置 |
| --- | --- |
| A5 违背点 ≥3 条且静态度量可证实（God file / 循环依赖 / churn hotspot） | `DEEP-DIVE.md` §7 硬指标；不足 3 条自动重取证 |
| **全正面报告判不合格** | 机检：卡内正面断言 : 负面/权衡断言比例 >9:1 → 触发重生成；违背点缺失章节整体降 `partial` |
| 诚实披露 | 无证据处必须显示「未知/无证据」，禁止用泛化描述填充（同 §5 降级总原则） |
| 抽审 | 新模板首月 100% 人工抽审，稳定后 A2/A5 抽 15%、其余 5%；不合格进 gold set 并回滚 prompt（`DEEP-DIVE.md` §2 ⑦） |

---

## 9. 数据采集闭环设计（采集→入库→指标→榜单→详情→订阅通知）

本章回答：14 个采集任务每个**何时跑、输入什么、写哪些表、如何幂等、失败怎么办、看板看什么**，以及端到端全链路时序。

### 9.1 采集任务清单（14 任务 × 全字段）

幂等键规则统一为 `task + repo_id + 窗口`（`ARCHITECTURE.md` §6.3 口径）；失败处理统一为指数退避 + 抖动重试 N 次 → 进 `deadLetters`（保留原始 payload + 错误分类），管理台一键重放。`rankings-recompute` 的逐因子数值演算与成品解释文案见**附录 B**。

| 任务 | 触发（cron/事件） | 输入 | 输出表 | 幂等键 | 失败处理 | 看板展示字段 |
| --- | --- | --- | --- | --- | --- | --- |
| repo-snapshot | cron `0 3 * * *`；Top 5k 另跑 `0 */6 * * *` | REST /repos（ETag） | `repos` + `metrics_daily`（CH） | repo_id + 快照日 | 5 次→DLQ；304 直接跳过不计数 | 成功率 24h/7d、下次刷新、ETag 命中率 |
| star-history | cron `0 4 * * *` 增量；新仓入回填队列 | stargazers/history（分页 30 周/页） | `star_history`（CH） | repo_id + week_page | 5 次→DLQ；分页中断按断点续拉 | 回填进度 %、当日新增行数 |
| releases | cron `*/15 * * * *` | REST /releases | `releases` + `events`（摘要由 diff-worker 下游写 `release_summaries`） | repo_id + tag_name | 5 次→DLQ；breaking 规则失败标 partial 不阻断入库 | 积压深度、release→通知 P95 |
| commits-stats | cron `0 * * * *` | GraphQL history | 活跃度聚合（`metrics_daily` 输入） | repo_id + ISO week | GraphQL points 预检不足则延后整批 | 配额消耗 points/h |
| issues-prs | cron `0 * * * *` | REST/GraphQL 生命周期 | issue/PR 生命周期表（健康度输入） | issue_id + updated_at | 5 次→DLQ | 成功率、首响应中位更新时间 |
| contributors | cron `0 5 * * 1`（每周一） | GraphQL contributors（分页） | `contributors` + `contributor_stats` | repo_id + week | 5 次→DLQ；中断按已取页入库 | 上次全量跑分时间 |
| manifest-deps | 事件（pushed_at 变化检测）+ cron `0 6 * * 1` 兜底 | git trees | `repo_deps` | repo_id + tree_sha | 3 次→DLQ | manifest 覆盖率 |
| dependents | cron `0 5 * * *` | ecosyste.ms | `dependents_count` | repo_id + date | 3 次→DLQ；源宕机标 `source_unavailable` 显示 `—` | 第三方源健康状态 |
| pkg-downloads | cron `30 5 * * *` | npm/PyPI/crates registries | downloads 聚合 | pkg + date | 3 次→DLQ；PyPI 断点标注（`METRICS.md` §1.2） | 各 registry 同步状态 |
| advisories | cron `0 6 * * *` | GH Advisory + OSV | `advisories` + `repo_advisories` | advisory_id（GHSA/CVE） | 3 次→DLQ | 新公告数/24h |
| hf-models | cron `0 * * * *` | Hugging Face API | 组织雷达输入 | model_id + hour | 3 次→DLQ | AI 雷达同步时延 |
| rankings-recompute | cron `0 * * * *`（每小时） | `metrics_daily` + 事件流 | `trend_boards` + `trend_entries`（含 why_factors） | board_key + as_of_hour | 失败**保留上一版榜单不空窗** + 告警 | `as_of`、重算耗时、因子覆盖率 |
| metrics-rollup | cron `0 2 * * *` | L1/L2 全部事实表 | `metrics_daily` + 健康度/可学习性/使用度 | repo_id + date + metric_version | 5 次→DLQ | rollup 完成延迟 |
| analyze（代码分析） | 事件（push 检测）+ cron `0 7 * * 6`（Tier A 周刷新） | git worktree（partial clone，分析完即删） | `diagram_ir` + `chunks` + 级联派生任务（图/深读/翻译/runbook） | repo_id + commit_sha | 3 次→DLQ；派生任务独立幂等重试 | 解析成功率、队列深度、IR diff 一致率 |

### 9.2 可靠性机制

| 机制 | 设计 | 标注 |
| --- | --- | --- |
| 条件请求 | 全部 REST 调用带 ETag / `If-None-Match`，304 不计配额 | 沿用 `ARCHITECTURE.md` §4.3 |
| 配额池 | 多 token 池 + 轮询 + 触限冷却；预算按任务名计量；remaining <20% 自动降级只跑 P0/P1 | 沿用现 `collector/quota.ts`，升级为常驻服务 |
| 退避重试 | 指数退避 + 抖动，最多 5 次；429/5xx/网络分类处理 | **新增** |
| 死信队列 | 5 次失败进 `dead_letters`，保留原始 payload + 错误分类；管理台一键重放 | **新增** |
| 幂等 | 任务键 = `task + repo_id + 窗口`，重复投递安全（`ARCHITECTURE.md` §6.3 口径）；各任务键见 §9.1 | 沿用原则 |
| 状态落库 | 每次运行写 `task_runs`（状态/耗时/配额消耗/错误分类/attempt），看板与告警数据源 | **新增** |
| 闭环链路 | releases 入库 → diff-worker 摘要 → 时间轴更新 → 匹配订阅 → 通知渠道投递，全链路事件驱动（BullMQ flow） | **新增** |
| 质量门禁 | 单小时事件量偏离 >50% 告警、star 单日增幅 >P99×5 标疑似刷星、关键字段空值率 >5% 阻断分析任务 | 沿用 `ARCHITECTURE.md` §4.6 |

### 9.3 状态可观测（`/admin/pipeline` 看板）

| 看板元素 | 口径 |
| --- | --- |
| 每任务成功率 | 24h / 7d 窗口，按任务名聚合 `task_runs`；红线 <99% 告警（`PRD.md` §7.6 SLO） |
| 下次刷新 | BullMQ repeatable job 的 next run 时间直读 |
| 积压深度 | 每队列 waiting/active/failed 实时计数 |
| 死信 | DLQ 条数 + 错误分类 Top 5 + 重放按钮（重放写 `replayed_run_id` 可追踪） |
| 配额水位 | token 池 remaining/limit，按小时曲线（`quota_usage`） |
| 端到端新鲜度 | "release 事件 → 详情页可见" 与 "release → 通知投递" 的 P95 时延 |

### 9.4 全链路时序（采集→入库→指标→榜单→详情→通知）

```mermaid
sequenceDiagram
    participant GH as GitHub API
    participant C as collector(BullMQ)
    participant DB as PG + ClickHouse
    participant DW as diff-worker
    participant NF as notifier
    participant MR as metrics-rollup
    participant RR as rankings-recompute
    participant AW as analyze→派生workers
    participant U as 用户

    Note over GH,C: 采集层（15min～每日 cron，ETag 条件请求）
    GH->>C: /releases 新版本（15min 轮询）
    C->>DB: releases 入库 + events 追加（幂等键 repo+tag）
    DB->>DW: BullMQ flow 子任务
    DW->>DB: release_summaries（breaking 规则检测 + flash 摘要 + pro 详情）
    DW->>NF: 匹配 subscriptions → 通知事件
    NF-->>U: 站内/邮件/RSS（目标 P95 <15min）

    Note over MR,RR: 指标与榜单层（每日 rollup + 每小时重算）
    MR->>DB: metrics_daily（健康度/可学习性/使用度）
    RR->>DB: trend_boards + trend_entries(why_factors, confidence, as_of)

    Note over AW,DB: 内容生产层（事件驱动）
    C->>AW: push 检测 → analyze(repo, commit_sha)
    AW->>DB: diagram_ir / chunks / runbooks / deepdive 章节（§7 流水线）

    Note over U: 消费层
    U->>U: 榜单页（as_of + why）→ 深读页（stale 标注）→ 收藏/订阅
```

---

## 10. 数据模型细化（14 组新增表：关键列与索引）

本章回答：每张新表存什么、怎么索引、支撑哪条查询路径。基座 = `packages/db/src/schema.ts` 现有 13 表（Drizzle/PG）+ ClickHouse 两表。

### 10.1 沿用表（不动）

| 表 | 用途 |
| --- | --- |
| `repos` / `metricsDaily` / `subscriptions` | 仓库主档 / 日指标 / 订阅 |
| `deepDiveReports` / `deepDiveChapters` / `diagramIr` | 深读与图 IR（`DEEP-DIVE.md` §3、`DIAGRAMS.md` §7） |
| `docBlocks` / `chunks` / `translations` / `terms` | 文档、RAG chunk、翻译、术语库（`I18N.md` §3） |
| `notes` / `collections` / `skills` | 笔记 / 收藏 / Skill 目录（沿用，V1 随 `/library` 接入） |

### 10.2 榜单与趋势（新增）

| 表 | 关键列 | 索引 / 约束 | 支撑查询 |
| --- | --- | --- | --- |
| `trend_boards` | `board_key`（trending_d1/trending_d7/fastest/most_used/new/active 枚举）、`as_of`、`params` jsonb（窗口/过滤/权重版本）、`generated_at` | UNIQUE(board_key, as_of) | 榜单页读单版本；口径页展示 params |
| `trend_entries` | `board_id` FK、`repo_id`、`rank`、`score`、**`why_factors` JSONB**（top2 因子：`{factor_key, label, value, percentile, formula_ref}`）、`confidence`、`as_of` | UNIQUE(board_id, rank)；INDEX(board_id)；INDEX(repo_id, as_of DESC)（反查"该仓在哪些榜"）；保留策略：逐时快照留 7 天 + 每日 1 份永久（支撑排名变化 ↑3/NEW） | 榜单行渲染 + 因子弹窗 + 仓库页榜单归属；**逐因子数值演算实例见附录 B** |

### 10.3 版本时间轴（新增）

| 表 | 关键列 | 索引 / 约束 | 支撑查询 |
| --- | --- | --- | --- |
| `releases` | `repo_id`、`tag_name`、`published_at`、semver 拆列（major/minor/patch，便于 breaking 判定）、`is_prerelease`、`breaking` bool、**`breaking_signals` JSONB**（semver/footer/api_diff 各自命中证据）、`body_raw`、`api_diff_ref`（S3 key） | UNIQUE(repo_id, tag_name)；INDEX(repo_id, published_at DESC) | 时间轴主列表；breaking 过滤 |
| `release_summaries` | `release_id` FK、`summary_1l`、`highlights` jsonb、`breaking_details` jsonb（kind/symbol/before/after/migration/audience）、**`perf_numbers` jsonb**（`{metric, value, unit, delta_vs_prev, source_quote}`）、`model`、`cost_usd`、`status`（final/partial） | UNIQUE(release_id, pipeline_version) | 时间轴卡渲染；breaking 详情展开 |
| `events` | `repo_id`、`event_type`（release/commit_burst/archived/renamed/advisory/model_publish）、`payload` jsonb、`occurred_at`、`_ingested_at`、`_source` | INDEX(repo_id, occurred_at DESC)；INDEX(event_type, occurred_at)；只追加不修改（`ARCHITECTURE.md` §4.5 规则 1） | 更新事件流 Tab；订阅匹配 |

### 10.4 生态与安全（新增）

| 表 | 关键列 | 索引 / 约束 | 支撑查询 |
| --- | --- | --- | --- |
| `repo_deps` | `repo_id`、`ecosystem`（npm/pypi/cargo/go）、`name`、`version_req`、`dep_kind`（prod/dev/optional）、`resolved_version`、`outdated` | INDEX(repo_id, dep_kind)；INDEX(ecosystem, name)（反查"谁依赖某包"） | 生态 Tab 依赖清单 + 停滞/过时标记 |
| `dependents_count` | `repo_id`、`count`、`source`（ecosyste.ms/deps.dev）、`fetched_at`、`license_note`（CC BY-SA 标注） | PK(repo_id, source) | 被依赖数显示（缺失显示 `—`） |
| `advisories` | `id`（GHSA/CVE）、`ecosystem`、`package_name`、`severity`、`affected_ranges` jsonb、`fixed_versions` jsonb、`summary`、`url`、`published_at` | PK(id)；INDEX(ecosystem, package_name) | 公告详情页 + 依赖健康计算 |
| `repo_advisories` | `repo_id`、`advisory_id` FK、`affected` bool（版本区间求交结果）、`patched_in`（修复 tag）、`status` | UNIQUE(repo_id, advisory_id) | 项目页安全公告列表 |
| `contributors` | `repo_id`、`login`、`avatar_url`、`first_commit_at`、`last_commit_at` | UNIQUE(repo_id, login) | Top 贡献者画像 |
| `contributor_stats` | `repo_id`、`window_start`、`commits_90d`、`active_90d`、`bus_factor`、`top1_share`、`pr_merge_median_h`、`first_response_median_h` | PK(repo_id, window_start) | 贡献者 Tab 指标条 + 健康度输入 |

### 10.5 运行方案（新增）

| 表 | 关键列 | 索引 / 约束 | 支撑查询 |
| --- | --- | --- | --- |
| `runbooks` | `repo_id`、`commit_sha`、`rating`（A/B/C/D）、`fail_reasons` jsonb（分类枚举）、`steps` jsonb（`ARCHITECTURE.md` §8.10 schema）、`env` jsonb、`external_services` jsonb、`verify_cmd`、`evidence` jsonb（file:line）、`confidence` | UNIQUE(repo_id, commit_sha, pipeline_version) | 运行 Tab 渲染 + 可运行度评级 |
| `runbook_verifications` | `runbook_id` FK、`executed_at`、`sandbox`（e2b）、`result`（pass/fail/timeout）、`logs_ref`、`screenshot_ref`（S3） | INDEX(runbook_id, executed_at DESC) | 「已验证 / 未验证 / 验证失败」徽标 + 截图证据 |

### 10.6 采集可观测（新增）

| 表 | 关键列 | 索引 / 约束 | 支撑查询 |
| --- | --- | --- | --- |
| `task_runs` | `task_name`、`repo_id`（可空）、`queue_job_id`、`status`（success/failed/timeout/skipped_304）、`started_at`、`finished_at`、`duration_ms`、`quota_cost`、`error_class`、`attempt` | INDEX(task_name, started_at DESC)（成功率聚合）；INDEX(status, started_at)（24h 红线告警）；INDEX(repo_id, started_at DESC) | 看板成功率 / 耗时 / 错误分类 |
| `dead_letters` | `task_name`、`payload` jsonb（原始）、`error_class`、`error_message`、`first_failed_at`、`attempts`、`status`（open/replayed/discarded）、`replayed_run_id` | INDEX(status, first_failed_at)；INDEX(task_name, error_class) | DLQ 列表 + 一键重放 |
| `quota_usage` | `hour_bucket`、`token_id`、`task_name`、`used`、`limit`、`remaining` | PK(hour_bucket, token_id, task_name) | 配额水位曲线 + 降级触发 |

### 10.7 通知（新增）

| 表 | 关键列 | 索引 / 约束 | 支撑查询 |
| --- | --- | --- | --- |
| `notification_channels` | `user_id`、`kind`（inbox/email/rss）、`target`（邮箱/RSS token）、`min_severity`（all/breaking/security）、`enabled` | INDEX(user_id, kind) | `/watch` 渠道管理 |
| `notifications` | `user_id`、`channel_id` FK、`repo_id`、`event_type`、`release_id`/`advisory_id`（可空 FK）、`digest` jsonb（人话摘要，按 §13-8 策略生成）、`delivery_status`（pending/sent/failed）、`sent_at`、`read_at` | INDEX(user_id, created_at DESC)；INDEX(delivery_status, created_at)（P95 投递时延统计） | 通知中心列表 + 端到端新鲜度看板 |

### 10.8 ClickHouse（新增）

| 表 | 关键列 | 排序键 | 支撑查询 |
| --- | --- | --- | --- |
| `star_history` | `repo_id`、`date`、`stars`、`delta_1d`、`source`（history_api/snapshot_calib）、`metric_version` | ORDER BY (repo_id, date) | 精确 star 曲线 + 增长指标 + 防刷形态检测 |
| `metrics_daily`（时序部分） | 同 PG 摘要 + 全维度原始值 | ORDER BY (repo_id, date) | 趋势图长窗口聚合 |

---

## 11. 与 v1 实现的差异清单

本章回答：v1 每个模块去留，v2 动哪里。

| 模块 | v1 现状（仓库实测） | v2 处置 |
| --- | --- | --- |
| `apps/web`（Next.js） | 组件+lib，观感粗糙，无完整页面体系 | **重做**：设计系统 + §3 站点地图全部页面 |
| `apps/api`（Fastify/tRPC） | routes/rag/orchestrate 已有雏形 | **保留骨架**，按 §5 蓝图补 API |
| `services/collector` | CLI 式一次性脚本（cli/client/quota/transport） | **重做**：常驻 worker + BullMQ repeatable + §9.2 全套可靠性 + 看板 |
| `services/analyzer` | Python + tree-sitter bindings，6 语言，产出 IR | **重写为 TS（web-tree-sitter）**，IR schema 不变；Python 版废弃 |
| `services/coach-worker` | TS 已有（`buildCoachPlan`：分档/排序/复习日/goalDays 合并，确定性可测） | **沿用算法**，新增计划快照落库与前端入口（§7.7） |
| `services/ai-gateway` / `rag-worker` / `translator` / `deepdive-worker` / `diagram-builder` / `diff-worker` / `runbook-worker` | TS 已有 | **沿用**，接口不动；随里程碑接入真实数据 |
| `packages/shared`（ir/i18n/deepdive/diff/tasks） | TS 类型与 schema | **沿用**（是全 Node 迁移低成本的关键资产） |
| `packages/db`（Drizzle schema，13 表） | 领域表已有 | **沿用 + §10 新增表** |
| 榜单 / 趋势 / 指标管道 | 无 | **新增**（M1 核心） |
| 采集可观测 / DLQ / 通知 | 无 | **新增** |
| 文档（PRD/METRICS/DEEP-DIVE/DIAGRAMS/I18N/ARCHITECTURE） | 完整 | **沿用为领域设计引用源**；范围与排期以本文为准 |

---

## 12. 里程碑与验收（每阶段结束有明确验收门）

本章回答：三个里程碑各交付什么、验收量什么。

| 里程碑 | 周期 | 范围 | 验收标准 |
| --- | --- | --- | --- |
| **M1 趋势发现 + 采集闭环** | 6 周 | 采集闭环（§9 全部任务 + 可靠性 + 看板）、指标管道、6 类榜单 + why 解释、首页/榜单页重做、`/admin`、全语言全局榜 + 语言/分类筛选 | ① 收录 ≥5,000 仓（Top 5k 池）且快照日更；② 每任务成功率 ≥99%，DLQ 可重放，看板四元素齐全；③ 榜单每小时重算，每条目 2 因子解释 + `as_of`；④ 前缀缓存/ETag 命中率可观测；⑤ 仓库运行时零 Python；⑥ 匿名可用（收藏/订阅存本地），登录留待 M3 |
| **M2 单项目深读页** | 6–8 周 | §5 蓝图：概览/架构/运行/时间轴/生态/学习 Tab + P0 四图 + runbook + 健康度/可学习性/贡献者/依赖/安全公告落地 + analyzer TS 重写完成；深度内容按 §7 流水线生产 | ① Tier A 仓库 16 信息块 ≥14 非空；② AI 结论引用可跳转、抽检准确率 ≥90%；③ 图 LLM 标签零新增连线 100%（`DIAGRAMS.md` §8）；④ 运行方案静态可执行率 ≥70%；⑤ analyzer 迁移门禁：100 仓 IR diff 一致率 ≥90%；⑥ §8 深度标准抽检：模块卡五要素齐全率 ≥95%，全正面报告检出即返工 |
| **M3 翻译 + 问答 + 通知** | 4–6 周 | 中文文档三态 + 术语库（`I18N.md`）、仓库问答（引用校验）、**站内通知**（邮件/RSS 延后）、收藏笔记 + GitHub OAuth | ① 代码块零改动 100%、术语一致率 ≥98%（`I18N.md` §9）；② 问答引用准确率 ≥90%、首 token <2s；③ release 事件 → 站内通知 P95 <15 分钟；④ 订阅→时间线→深读页 stale 标注全链路贯通（§9.4 时序全绿） |

> 预算与假设沿 `ROADMAP.md` §7（S 档 ~$355/月 + AI 成本），AI 单仓预算线 ≤$0.15 不变；深读/翻译/图表成本各按其文档分列计量。
>
> **M1 执行状态**：见 `M1-STATUS.md`（交付清单、接口表、验证记录、已知边界、M1 尾巴三项）。
>
> **M2 执行状态**：见 `M2-STATUS.md`（7 Tab 深读页、接口、四个采集 handler、`most_used` 接线、验证记录；analyzer TS 重写与沙箱验证留 M2.2）。
>
> **M2.2 + M3 执行状态**：见 `M3-STATUS.md`（analyzer TS 化与 parity 门禁、manifest-deps、翻译/验证落库、GitHub OAuth、站内通知、仓库问答；沙箱执行与邮件/RSS 留待后续）。

---

## 13. 决策点（已批复，2026-12-13 冻结）

本章记录 10 个必须拍板的点与最终批复；`批复` 列为准，`建议项` 保留用于追溯取舍过程。

| # | 决策点 | 建议项 | 批复（2026-12-13） | 若偏离的影响 |
| --- | --- | --- | --- | --- |
| 1 | **数据范围** | v2 仅公开仓库（对齐 `PRD.md` §2.3） | ✅ 接受：仅公开仓库 | 私有仓接入需 GitHub App 权限评审 + 合规审查，M1 推迟 2–4 周 |
| 2 | **通知渠道优先级** | MVP+M3 只做站内 + 邮件 + RSS | 🔧 收紧：**M3 只做站内通知**；邮件/RSS 延后到 M3 之后 | 渠道抽象先留接口（`notify.channel`），后续新增 email/rss 不改事件模型 |
| 3 | **是否要登录体系** | 未登录可浏览全部公开内容；登录仅解锁收藏/订阅/笔记 | 🔧 分阶段：**M1 匿名 + localStorage（收藏/订阅）**；M3 接 GitHub OAuth 做跨设备同步 | 排行榜/深读页保持可索引（SEO 优先）；M3 前不做裸邮件订阅，避免反滥用与退订合规成本 |
| 4 | **收录规模起点** | 1 万仓起步（S 档），M1 后 3 个月扩到 5 万 | 🔧 收紧：**Top 5,000 仓起步**（star ≥3k + AI/基础设施重点池），3 个月后按采集成本评估扩到 2 万 | 5k 池足以覆盖榜单与深读主力仓；扩容只调采集分片与配额，不改数据模型 |
| 5 | **榜单初始范围** | 首批只做 TS/JS/Python/Go/Rust + AI topic | 🔧 放开：**全语言全局榜 + 语言/分类筛选**（与 GitHub Trending 对照体验一致） | 长尾语言的可学习性/健康度信号较弱 → 该类仓库在 UI 上显示「C 值」并降权，方法论页写明口径 |
| 6 | **AI 摘要生成时机** | Tier A 预生成、B 首访触发、C 用户触发 + 全局共享缓存（`DEEP-DIVE.md` §4 分档） | ✅ 接受：Tier A/B/C 分档触发 + 共享缓存 | 全量预生成 → 季度 AI 预算 ×4，需追加审批 |
| 7 | **深读页 Tab 拆分粒度** | 7 Tab + 每 Tab 独立 URL（`?tab=arch` 可分享可 SEO，Tab 内容懒加载保 LCP） | ✅ 接受：7 Tab + 独立 URL + 懒加载 | 单页长滚动 → 图与 AI 卡进首屏渲染路径，LCP <2.5s 目标失守 |
| 8 | **通知的 AI 摘要成本** | 只对 breaking / 用户 starred 仓库 release 生成人话摘要；免费层每日摘要配额 | ✅ 接受（渠道收敛为站内后同样适用） | 每条通知都带摘要 → 成本随订阅数线性增长，预算护栏失效 |
| 9 | **UI 设计基准** | 以 `prototype/index.html` 暗色 + 青色信号色 + 高密度表格为基准 | 🔧 改为：**C 纸白蓝（亮色 + 蓝墨 + 衬线标题）为正式基线**，密度保持当前；A 深空青 / B 石墨紫作为可选主题保留（`html[data-theme]` token 化） | 若改回纯暗色 → 长文深读与白天阅读体验下降；若另起炉灶 → M1 前端排期顺延 1–2 周 |
| 10 | **AI 成本护栏** | 单仓分析预算线 ≤$0.15 硬上限 + 深读 L2 按 Tier 分档投放；网关按任务名计量，超 80% 告警、超线熔断 | ✅ 接受：≤$0.15/仓（flash 做摘要与翻译，pro 只做 A2 权衡与 breaking 分析） | 放开预算线 → 功能不可持续，须重议商业模型或收录上限 |

---

### 范围已冻结 → M1 开工

十项决策已批复（2026-12-13），v2 范围冻结。开发顺序：§9 采集闭环（M1 骨架）→ §10 建表 → §5 页面骨架（按原型 `prototype/` 还原）→ §7 深度流水线按 7.1→7.4→7.2→7.6→7.5→7.3→7.7 接入（静态信号强的先做，与 `DEEP-DIVE.md` 实施顺序一致）。

**原型 → 页面映射**（验收时逐条对照）：

| 原型路由 | 页面 | 实现里程碑 |
| --- | --- | --- |
| `#/` | 首页（增长 Top + 组织雷达 + 三入口 + 新项目） | M1 |
| `#/trending/:board` | 6 类榜单 + 语言/分类筛选 + 高可信开关 + 为什么上榜 | M1 |
| `#/repo/:owner/:name?tab=overview\|arch\|run\|timeline\|eco\|docs\|learn` | 深读页 7 Tab（含 quiz / 教练 / 仓库问答） | M2（问答与翻译在 M3） |
| `#/watch` | 关注与通知（站内） | M1 订阅、M3 通知投递 |
| `#/library` | 我的（收藏/笔记/进度） | M1 收藏（本地）、M3 账号同步 |
| `#/compare` `#/methodology` | 对比 / 口径说明 | M1 |
| `#/admin` | 采集可观测看板（14 任务 / 配额 / DLQ / 新鲜度） | M1 |
| `#/skills` | Skill · MCP 目录 | M2（可延后） |

**视觉基线**：C 纸白蓝（`html[data-theme="paper"]`）为默认；A/B 主题保留在顶栏切换器，token 全部走 `styles.css` 的 `--signal/--surface/...`，实现时直接用 CSS 变量建设计系统。

---

## 附录 A：vllm-project/vllm 深读页完整实例（23 信息块成品文案）

> **附录定位**：本附录是 §5 蓝图 + §7 流水线 + §8 深度标准的**成品形态样例**——每块给出可直接放进 UI 的成品文案，而非"例如：xxx"式占位。技术内容取自 vllm 公开架构事实（V1 引擎、PagedAttention/SOSP'23、三进程形态、8 模块划分）；benchmark 数字为**演示口径**（上线后由 §7.6 的 release benchmark 表 diff 自动产出并标注基准环境）；`file:line` 绑定示意 commit `v0.12.0`，正式产品中由引用校验器（§8.1）保证「行号在 chunk 内 + 符号存在」，UI 中可跳转源码查看器。

### A.0 页头（首屏）

| 元素 | 成品内容 |
| --- | --- |
| 名称/一句话定位 | **vllm-project/vllm** — High-throughput and memory-efficient inference engine for LLMs（高吞吐、省显存的 LLM 推理引擎） |
| AI 一句话摘要 | 把 KV cache 当"内存页"管理的推理引擎：PagedAttention 消除显存碎片，配合连续批处理，把 GPU 利用率从 ~40% 推到 90%+，是当前自托管推理的事实标准 |
| 指标条 | ★ 98,700（7 日 +6,900）· Fork 13,000 · 贡献者/90d 320 · 健康度 **95** · 可学习性 **72**（切片 vllm/core **88**）· 可信度 C **0.95** |
| 数据标注 | 数据截至 2026-12-13 14:00 · 内容基于 **v0.12.0**（commit `a1b2c3d`）· AI 产物由 deepseek-flash/pro 生成并经引用校验 · [口径说明](/methodology) |

### A.1 概览 Tab（5 块）

**① 基本介绍 + AI 一句话摘要**（来源：README + deepdive-worker L1 快读，§5.1）

> vLLM 源自 UC Berkeley 团队的 SOSP'23 论文《Efficient Memory Management for Large Language Model Serving with PagedAttention》。它解决 LLM 服务化的第一瓶颈——KV cache 显存管理：传统实现按"最大序列长度"连续预分配显存，碎片率实测 60–80%；vLLM 借鉴操作系统虚拟内存思想，把 KV cache 切成 16 token 的"页"，按需分配、经 BlockTable 逻辑→物理映射，再叠加连续批处理（请求以 token 为粒度进出批次）与前缀缓存（跨请求复用相同前缀的 KV 块），单卡吞吐相对朴素方案提升 2–4×。今天它以「OpenAI 兼容 API + 100+ 模型注册表 + TP/PP 多卡并行」的形态，成为 Ollama、NVIDIA NIM 等产品的底层引擎。
>
> 📎 README.md:12-31 · vllm/v1/core/block_pool.py:60-98 · 论文 SOSP'23 §3 · *AI 摘要 · deepseek-flash · 基于 v0.12.0*

**② 解决什么问题 / 适用场景 / 不适用场景**（深读 A6 成品）

✅ **适用**：
- 自托管 OpenAI 兼容服务：一套 API 同时服务 chat/completions，替换各自为政的推理脚本
- 高并发批处理：离线评测、数据蒸馏、批量打标——连续批处理在此收益最大（吞吐逼近硬件上限）
- 多卡大模型：TP 层内切分 + PP 阶段流水 + Ray 多节点，100+ 模型注册表开箱即用
- 团队适配：有平台组维护 GPU 资源的工程团队；模型迭代快、要"换模型不改业务代码"

⚠️ **不适用**：
- 单条低延迟流式（并发 <10、延迟敏感）：选 TensorRT-LLM / llama.cpp 的低延迟路径——vllm 的调度优化面向吞吐而非首 token 延迟
- 端侧 / 手机 / 无 GPU：选 llama.cpp / Ollama——vllm 强依赖 CUDA 级 GPU
- 消费级显卡跑 <4bit 极致量化：GGUF 生态更成熟
- 判断依据（A6 信号）：部署形态（服务器 GPU vs 端侧）、并发形态（批量 vs 单条）、延迟口径（P99 吞吐 vs TTFT）三项可计算信号，非泛化印象。

**③ 技术栈画像**（规则：manifest 解析 + 运行时 EOL 表，§5.1）

| 层 | 选型 | 版本 | 依据 |
| --- | --- | --- | --- |
| 语言 | Python ≥3.10（字节占比 ~90%）+ CUDA/C++ 内核（~9%） | pyproject 要求 ≥3.10 | pyproject.toml:28 |
| 深度学习 | PyTorch | ≥2.4（硬依赖） | pyproject.toml:35 · release v0.10.2 |
| 服务框架 | FastAPI + uvicorn（OpenAI 兼容 Server） | — | vllm/entrypoints/openai/api_server.py:1-60 |
| 进程间通信 | ZeroMQ 传输 + msgspec 序列化（API ↔ EngineCore） | — | vllm/v1/engine/utils.py |
| 并行 | NCCL（TP）/ Ray（PP 与多节点，仅 PP>1 时依赖） | — | vllm/distributed/parallel_state.py |
| 运行时 EOL | Python 3.9 已随 v0.10.2 移除；CUDA 12.x 主线（11.8 弃用中） | 2026-12 口径 | releases v0.10.2 + docs/install |
| 构建/CI | cmake + torch extension；pre-commit；GitHub Actions 含 GPU runner | — | .github/workflows/ |

**④ 可学习性雷达 + 一句话结论**（规则：metrics-rollup 七维公式，`METRICS.md` §6）

| 维度 | 权重 | 得分 | 信号 |
| --- | --- | --- | --- |
| 文档 | 22% | 82 | README 含安装/quickstart/参数全节；docs/ 完整 Sphinx 站；无顶层 ARCHITECTURE.md（−8）；docstring 覆盖中上 |
| 测试 | 18% | 78 | tests/ 1,000+ 文件、CI 真跑（含 GPU runner）；无覆盖率门槛（−10） |
| 结构 | 18% | 62 | 入口唯一、8 模块语义清晰；但 1 个 God file（gpu_model_runner.py ≈2,300 行，−18）；config 跨层传递 7 跳（−8） |
| 贡献友好 | 12% | 85 | CONTRIBUTING / pre-commit / issue 模板 / devcontainer 齐备 |
| 活跃 | 10% | 70 | 90 天周周提交但日均 60+ commits——倒 U 映射：过热=难跟上（−20） |
| Agent 友好 | 10% | 70 | 一键测试命令明确（`pytest tests/…`）；无 AGENTS.md/CLAUDE.md（−20） |
| 规模适配 | 10% | 45 | Python LOC ≈ 60 万，超出 5k–80k 最优区间，必须切片 |
| **Overall** | | **72** | Python · >50k star cohort 前 25% |
| **Slice：vllm/core（调度切片）** | | **88** | 2.1 万行、文档/测试密度高、God file 不在切片内——推荐学习入口 |

一句话结论：工程成熟度极高的教学级推理引擎，分层清晰；但整仓体量巨大——**按切片学：先 `vllm/core`（调度+KV），再 `vllm/engine`（消息循环），entrypoints 最后看**。

**⑤ 健康度评分 + 维度拆解**（95/100，cohort = Python · >50k，百分位化后加权）

| 维度 | 权重 | 原始信号 | cohort 百分位 |
| --- | --- | --- | --- |
| 活跃度 | 20% | 近 90 天 13/13 周有提交，周均 410 | 100 |
| 维护响应 | 15% | issue 首次响应中位 4h | 96 |
| 合并效率 | 15% | PR 合并中位 18h | 93 |
| 发布节奏 | 10% | 近 12 月 14 个 release，双周稳定 | 97 |
| 贡献者健康 | 15% | bus factor 12（Top1 占比 8%） | 92 |
| 积压 | 10% | stale issue（>180d）占比 11% | 90 |
| 安全 | 10% | 1 条公告已修复（v0.11.2）、0 条未修复 | 88 |
| 社区 | 5% | 90 天 issue/PR 去重参与 1,890 人 | 96 |

加权 = 20.0 + 14.4 + 14.0 + 9.7 + 13.8 + 9.0 + 8.8 + 4.8 ≈ **95**。归档风险：无；bus factor 风险：无。

### A.2 架构 Tab（5 块）

**⑥ 整体架构图（C4 Context + Component）**

Context（文字版）：外部参与者 = OpenAI SDK / curl 客户端（HTTP）；外部系统 = Hugging Face Hub（权重拉取）、Prometheus 监控（/metrics）、NCCL/Ray（多卡协同）。核心系统 = vLLM 三进程形态（API 进程 + EngineCore 进程 + Worker 进程）。

Component 渲染示意（46 节点；节点/连线来自 analyzer IR——import 图 0 个循环 SCC；分组名与标签为 LLM 产物且已过引用校验，`DIAGRAMS.md` 铁律）：

```mermaid
flowchart TD
    subgraph EP["entrypoints · API 门面"]
        api["OpenAI Server /v1/*"]
        llm["LLM / AsyncLLM"]
    end
    subgraph EG["engine/v1 · 编排"]
        ec["EngineCore 消息循环"]
        op["output_processor · 流组装"]
    end
    subgraph CO["core · 调度与内存"]
        sched["Scheduler（budget/抢占）"]
        bp["BlockPool · KV 物理块"]
    end
    subgraph WK["worker · 执行"]
        mr["GPUModelRunner（CUDA graph）"]
    end
    api --> llm --> ec --> sched --> mr
    sched --> bp
    ec --> op --> api
    mr --> nccl["NCCL / CUDA（外部）"]
```

**⑦ 模块划分 + 依赖方向（8 张模块卡，五要素齐全 = §8.2 标准样例）**

依赖方向：entrypoints → engine → core → worker → {attention, model_executor} → platforms；distributed 横切 worker。循环依赖：0（dependency-cruiser，Tarjan SCC）。端口-适配器识别：attention registry / model registry / platform 抽象，3 处。

**模块 1 · entrypoints —— API 门面**
- **职责**：对外三种入口——离线批量 `LLM`、异步 `AsyncLLM`、OpenAI 兼容 Server
- **关键文件**：`vllm/entrypoints/llm.py:60`（LLM 同步批处理）· `vllm/entrypoints/openai/api_server.py:120`（FastAPI 挂载 /v1/chat/completions、/health、/metrics）· `vllm/entrypoints/openai/serving_chat.py:96`（chat 模板与流式组装）
- **对外接口**：`LLM.generate(prompts, SamplingParams)` · `AsyncLLM.generate(...) -> AsyncGenerator[RequestOutput]` · REST `/v1/chat/completions` `/v1/completions` `/health` `/metrics`
- **设计要点**：① API 进程与 EngineCore 进程解耦——API 崩溃不杀推理；② chat/completions 共享校验与流组装层，新增端点只写"协议适配"
- **权衡**：进程解耦引入每步 <1ms 的 IPC 序列化开销——选择「故障隔离 + 多客户端并发」，放弃同进程零拷贝

**模块 2 · engine/v1 —— 编排核心**
- **职责**：EngineCore 独立进程消息循环（schedule→execute→output 三段式）+ output_processor（detokenizer / 流组装）
- **关键文件**：`vllm/v1/engine/core.py:88`（EngineCore.step 主循环）· `vllm/v1/engine/output_processor.py:130`（增量解码 → RequestOutput）· `vllm/v1/engine/async_llm.py:150`（asyncio 封装）
- **对外接口**：`EngineCore.add_request / abort_request / step()`；与 entrypoints 的通道 = ZeroMQ + msgspec 编码的请求/输出队列
- **设计要点**：① step 内无 IO 阻塞（忙循环）；② msgspec 结构化序列化——schema 明确、快于 pickle
- **权衡**：序列化开销换 **GIL 解放**——Python 主线程彻底退出推理关键路径；放弃单进程共享内存方案（GIL 与 CUDA 上下文竞争无法根治）

**模块 3 · core —— 调度与 KV 内存**
- **职责**：请求排队（WAITING/RUNNING 双队列）、token 预算、抢占、KV 物理块分配与前缀缓存
- **关键文件**：`vllm/v1/core/sched/scheduler.py:210`（schedule()：budget/抢占/分配）· `vllm/v1/core/block_pool.py:60`（物理块池 + 内容 hash 前缀索引 + LRU）· `vllm/v1/core/kv_cache_manager.py:45`（逻辑→物理映射）
- **对外接口**：`Scheduler.schedule() -> ScheduledRun` · `preempt_by_recompute(req)` · `BlockPool.get_cached_block(block_hash)`
- **设计要点**：① 每步 token budget 防长请求饿死短请求；② prefix caching **默认开启**——块内容 hash 索引实现跨请求共享 system prompt，LRU 淘汰；③ 抢占 = RECOMPUTE（V1 移除 SWAP，见 ⑧）
- **权衡**：token budget 策略简单可预测，代价是极端场景少量 GPU 空闲；用重算换回内存管理简单性——实测重算成本低于 swap 换入换出的管理复杂度

**模块 4 · worker —— GPU 执行**
- **职责**：设备初始化、显存 profiling、张量准备、模型前向、采样
- **关键文件**：`vllm/v1/worker/gpu_worker.py`（设备生命周期）· `vllm/v1/worker/gpu_model_runner.py:340`（execute_model：prepare_inputs → CUDA graph 重放 → sampler）
- **对外接口**：`Worker.execute_model(req)` · `determine_available_memory()`
- **设计要点**：① CUDA graph 按 batch size 桶预捕获，解码步零 kernel-launch 开销；② 输入元数据编排与 kernel 执行分离
- **权衡**：CUDA graph 要求静态 shape → 按 batch 桶 padding，用少量显存换吞吐（⚠️ 本模块即 God file 违背点所在，见 A5）

**模块 5 · attention —— 后端注册表（核心扩展点）**
- **职责**：注意力实现注册 / 解析 / 默认选择
- **关键文件**：`vllm/attention/registry.py:40`（注册表与解析）· `vllm/v1/attention/backends/flash_attn.py:30`（默认实现 FlashAttention-3）
- **对外接口**：`AttentionBackend` 抽象（build_metadata / forward）；环境变量 `VLLM_ATTENTION_BACKEND` 强制覆盖
- **设计要点**：平台检测（H100/A100/ROCm）自动选默认；候选 = FlashAttention3 / FlashInfer / Triton / XFormers
- **权衡**：统一抽象需为长尾模型特性保留 backend-specific 旁路；注册制使新增 backend 只改 2 个文件（→ 扩展练习锚点，§7.3）

**模块 6 · model_executor/models —— 模型注册表与层组件**
- **职责**：100+ 模型实现注册 + 可替换层组件库
- **关键文件**：`vllm/model_executor/models/registry.py`（按 HF config `architectures` 注册）· `vllm/model_executor/layers/`（FP8/GPTQ/AWQ/compressed-tensors 组件）
- **对外接口**：模型类注册名 = `architectures` 字符串；量化层实现同一接口可替换
- **设计要点**：层组件化——换量化方案不改模型代码，只换组件
- **权衡**：组件抽象带来少量 dispatch 开销；长尾模型仍需手写适配层

**模块 7 · distributed —— 并行通信**
- **职责**：TP/PP 通信组初始化与多节点编排
- **关键文件**：`vllm/distributed/parallel_state.py:77`（通信组 API）
- **对外接口**：`init_distributed_environment()` · tensor/pipeline group
- **设计要点**：TP = 层内切分（NCCL allreduce），PP = 阶段流水（Ray 传递）
- **权衡**：NCCL 单机最快、多节点配置复杂；Ray 通用但引入调度开销——故仅 PP>1 才依赖 Ray

**模块 8 · platforms —— 平台抽象**
- **职责**：CUDA/ROCm/CPU/TPU 检测并决定后端默认值
- **关键文件**：`vllm/platforms/__init__.py`（平台解析）· `vllm/platforms/cuda.py:120`（CUDA 默认项）
- **对外接口**：`Platform.check_and_update_config()`
- **设计要点**：平台差异（默认 attention backend、量化支持矩阵）收敛到一处
- **权衡**：平台分支测试矩阵大；换来「加新硬件类型 = 一个平台子类」

**⑧ 状态设计（请求生命周期状态机）**（ast-grep 候选 + LLM 裁决全部通过证据校验，§7.5）

状态枚举（5 个）：`WAITING / RUNNING / PREEMPTED(RECOMPUTE) / FINISHED / ABORTED`

| 迁移 | 触发条件 | 证据 |
| --- | --- | --- |
| WAITING→RUNNING | `scheduler.schedule()` 每步执行：token budget 有余量 且 可分配 KV 块 | vllm/v1/core/sched/scheduler.py:210 |
| RUNNING→PREEMPTED | 新 token 无块可分配 → `preempt_by_recompute()`：释放该请求全部块、已算 token 清零 | vllm/v1/core/sched/scheduler.py:438 |
| PREEMPTED→WAITING | 重新入队（按抢占序优先恢复） | vllm/v1/core/sched/scheduler.py:452 |
| RUNNING→FINISHED | 采样产出 EOS / 达 max_tokens / 命中 stop | vllm/v1/engine/output_processor.py:130 |
| WAITING/RUNNING→ABORTED | 客户端断开或 `abort_request()` | vllm/v1/engine/async_llm.py:210 |

成品注解：**所有迁移由 Scheduler 单点决策，无隐藏路径**。V1 相对 V0 的关键变化：**删除 SWAP 状态**（换出 CPU 内存）——重算实测成本低于换入换出管理复杂度，且少一条状态路径 = 调度器更简单。孤立状态：无；设计内循环：PREEMPTED→WAITING→RUNNING→PREEMPTED。

**⑨ 数据流 / 核心调用链路（一次 POST /v1/chat/completions，9 步）**（框架指纹入口 + import 图 BFS，§7.2）

| # | step | file:line | 标注 |
| --- | --- | --- | --- |
| 1 | FastAPI 路由接收 + ChatCompletionRequest 校验 | vllm/entrypoints/openai/api_server.py:120 | 确定性 |
| 2 | chat 模板渲染 → prompt 组装 | vllm/entrypoints/openai/serving_chat.py:96 | 确定性 |
| 3 | `AsyncLLM.generate()`：请求经 IPC 发往 EngineCore | vllm/v1/engine/async_llm.py:150 | **进程边界**（虚线） |
| 4 | `EngineCore.step()` 消息循环取批 | vllm/v1/engine/core.py:88 | 确定性 |
| 5 | `Scheduler.schedule()`：budget 检查 → 块分配（前缀 hash 命中则共享） | vllm/v1/core/sched/scheduler.py:210 · block_pool.py:60 | 确定性 |
| 6 | `GPUModelRunner.execute_model()`：prepare_inputs → CUDA graph 重放 → 采样 | vllm/v1/worker/gpu_model_runner.py:340 | 确定性 |
| 7 | TP>1 时经 NCCL allreduce 同步层输出 | vllm/distributed/parallel_state.py:77 | **外部边界**（终端节点） |
| 8 | EngineCore → output_processor：detokenizer 增量解码、组装 RequestOutput | vllm/v1/engine/output_processor.py:130 | 异步流 |
| 9 | SSE 增量返回客户端；每步后 Scheduler 重新入队/抢占 | vllm/entrypoints/openai/api_server.py:120 | 异步流（持续） |

断点标注：#3 跨进程 IPC、#7 外部运行时、#8/#9 异步流。步骤循环：每输出一个 token 后回到 #4。链路覆盖率：入口→GPU 执行在数据流图可达（Tier A ≥90% 达标）。LLM 仅写各步标签，未增删或重排任何 step。

**⑩ 深读章节（A1–A7 成品摘要 + ADR 卡 ×3 + 违背点）**（deepdive-worker 流水线，`DEEP-DIVE.md` §1–§2）

章节完成度：coverage = 21/24 顶层模块 · source_commit = v0.12.0 · 引用抽检通过率 96%（≥95% 达标）。

- **A1 架构总览**：三进程形态（API / EngineCore / Worker）+ 8 组件分层。读完应能回答"为什么启动后是三个进程、各自崩了会怎样"。
- **A2 关键技术方案与权衡**：3 个关键 ADR（下表）；其中 2 条结论标注「推断」（无对应设计文档，来自 commit/issue 反推）。
- **A3 模块划分与边界**：8 模块卡（见 ⑦）；识别 3 处端口-适配器——它们同时是扩展练习锚点。
- **A4 核心抽象**：PagedAttention 的 block 抽象（16 token/块 + BlockTable + CoW）；3 个注册表机制；连续批处理循环。
- **A5 工程原则落地**：含违背点 3 条（见下），全部静态度量可证实。
- **A6 适用/不适用**：见概览 ②。
- **A7 横向对比**：vs sglang——前缀复用（RadixAttention 基数树 vs vllm hash 块索引：多轮对话 sglang 命中粒度更细）、调度（vllm token budget 简单可预测 vs sglang prefill 分离策略）、模型生态（vllm 100+ 注册模型领先）。vs TensorRT-LLM——极致单卡延迟 vs 通用开放生态。vs llama.cpp——端侧 CPU/GGUF vs 服务端 GPU。

**ADR 卡 ×3（§8.2 三要素样例：背景 / 决策 / 后果+替代）**

**ADR-1 · EngineCore 独立进程消息循环**
- 背景：V0 中 LLM 对象把 API、调度、执行状态全持在一个进程——HTTP/遥测抖动直接拖慢调度循环，且 GIL 使多客户端并发与推理争抢主线程。
- 决策：V1 拆出 EngineCore 独立进程，API/AsyncLLM 经 ZeroMQ+msgspec 与之通信（`engine/core.py:88` · `async_llm.py:150`）。
- 后果：+ GIL 解放、故障隔离、为异步多步调度铺路；− 每步 IPC 序列化开销（<1ms）、跨进程调试变复杂。被放弃的替代：同进程线程池（GIL 与 CUDA 上下文竞争无法根治）。来源：V1 设计文档 docs/design/v1/（fact）。

**ADR-2 · KV cache 分页管理（PagedAttention）**
- 背景：按最大序列长度连续预分配 KV，碎片 60–80%，batch 大小被浪费显存锁死。
- 决策：借鉴 OS 虚拟内存分页——16 token 固定块、BlockTable 逻辑→物理映射、按需分配、并行采样 CoW（`block_pool.py:60` · SOSP'23 §3）。
- 后果：+ 碎片近 0、吞吐 2–4×、前缀缓存成为可能；− 块表管理开销、block_size=16 需权衡 kernel 效率与内碎片。被放弃的替代：连续分配 + 定期碎片整理（整理需暂停服务，不可接受）。

**ADR-3 · AttentionBackend 注册表**
- 背景：注意力实现碎片化（FlashAttention2/3、FlashInfer、Triton、XFormers），硬件×模型组合爆炸，if-else 不可维护。
- 决策：统一 `AttentionBackend` 接口 + 注册表 + 平台默认选择，`VLLM_ATTENTION_BACKEND` 可强制覆盖（`attention/registry.py:40`）。
- 后果：+ 新后端接入改 2 个文件，v0.12.0 将 FA3 设为默认只动注册表；− 抽象需覆盖所有模型变体，长尾特性走旁路。被放弃的替代：按模型写死 backend 映射（组合爆炸）。

**A5 违背点（3 条，防全正面报告——§8.3）**

1. **God file**：`vllm/v1/worker/gpu_model_runner.py` ≈2,300 行，承担输入准备、CUDA graph 管理、采样调度 3 种职责（度量：单文件 LOC 全仓 top1、90 天 churn top5）——全库最难读的文件，建议按 A4 三职责分段阅读。
2. **配置传递链过长**：`vllm/config.py` 的 CacheConfig 等参数到达 worker 层需 7 跳透传（config→engine→scheduler→worker）（度量：参数引用跨 7 个包）。
3. **校验逻辑重复**：entrypoints/openai 与 v1/engine 各有一份相近的请求参数校验（度量：相似度 >0.8 成对函数 2 组）——改校验要同步两处。

测验预告：本章 3 题见 ㉑。

### A.3 运行 Tab（2 块）

**⑪ 可运行度评级**（runbook-worker + E2B 沙箱验证，`ARCHITECTURE.md` §8.10–8.11）

| 项 | 内容 |
| --- | --- |
| 评级 | **A · 已验证**（E2B 沙箱实测，commit `a1b2c3d`，2026-12-08） |
| 验证过程 | 4 步全部执行成功；`curl /health` → 200；启动截图存证（S3） |
| 硬前提 | NVIDIA GPU + CUDA 12.x。无 GPU 时评级降为 **C**，原因分类：需要 GPU（`METRICS.md` §6.3） |
| 未覆盖项 | 多节点 Ray 路径未在沙箱验证（明示"未验证"） |

**⑫ 本地部署步骤 + 中间件 + 环境变量 + 端口 + 就绪判断**

路径 1 · pip（最快，依据 README.md:42-58，每条命令 UI 可展开来源）：
```bash
pip install vllm
vllm serve meta-llama/Llama-3-8B --port 8000
```
路径 2 · Docker：
```bash
docker run --gpus all -p 8000:8000 vllm/vllm-openai:latest --model meta-llama/Llama-3-8B
```
路径 3 · Python 离线批量：
```python
from vllm import LLM, SamplingParams
llm = LLM(model="meta-llama/Llama-3-8B")
print(llm.generate(["Hello"], SamplingParams(max_tokens=32)))
```

依赖中间件：GPU+CUDA 12.x（必须）· HF Hub 权重拉取（可 `HF_ENDPOINT=https://hf-mirror.com` 镜像）· **无 DB/队列/缓存依赖**（单机即可跑通主链路，是可学习性加分项）。
环境变量：`HF_TOKEN`（受限权重）· `HF_ENDPOINT`（镜像）· `VLLM_ATTENTION_BACKEND`（强制后端）· `VLLM_USE_V1`（V1 已默认开）。

关键参数表（每行带 config.py 依据）：

| 参数 | 默认 | 何时调整 | 依据 |
| --- | --- | --- | --- |
| `--gpu-memory-utilization` | 0.9 | OOM 或需给其他进程留显存时调低 | vllm/config.py:812 |
| `--max-model-len` | 模型上限 | 显存吃紧按业务截断（如 8192） | vllm/config.py:798 |
| `--tensor-parallel-size` | 1 | 单卡放不下权重时 = GPU 数 | vllm/config.py:655 |
| `--pipeline-parallel-size` | 1 | 层间流水（引入 Ray 依赖） | vllm/config.py:661 |
| `--max-num-seqs` | 1024 | 并发上限；延迟敏感可调低 | vllm/config.py:830 |
| `--block-size` | 16 | 极少改动；kernel 效率 vs 内碎片 | vllm/config.py:846 |

就绪判断：`curl http://localhost:8000/health` 返回 200 且 `/v1/models` 列出模型。

常见失败与处理（6 条，来源：issue 高频标签聚合 + 沙箱实测）：
1. **CUDA OOM** → 调低 `--gpu-memory-utilization` 或 `--max-model-len`
2. **驱动/运行时不匹配** → `nvidia-smi` 确认 CUDA 12.x；torch 与驱动版本对齐表见 docs/install
3. **权重下载慢/失败** → `HF_ENDPOINT=https://hf-mirror.com`
4. **量化格式不匹配**（GPTQ 权重配 AWQ 参数）→ 核对 checkpoint 格式与 `--quantization` 一致
5. **Triton 版本过旧**（编译报错）→ `pip install -U triton`
6. **端口占用** → 换 `--port` 或 `lsof -i:8000` 释放

### A.4 时间轴 Tab（2 块）

**⑬ 版本发布记录**（摘要=flash 产线；breaking=纯规则检测；性能数字=benchmark 表 diff，演示口径，§7.6）

| 版本/日期 | 人话摘要 | breaking | 性能数字 | 迁移步骤 | learning_impact |
| --- | --- | --- | --- | --- | --- |
| v0.12.0 · 2026-12-08 | 默认 attention backend 切为 FlashAttention-3；`LLM(engine=)` 参数移除，V0 引擎入口退场 | ✅ | TTFT P50 −22ms（A100·Llama-3-8B·batch32，演示口径） | `engine=` → `executor_class`；引用 V0 scheduler 的笔记改指 v1 路径 | 架构 Tab 时序图标记 stale（V1 默认化） |
| v0.11.2 · 2026-11-24 | 安全修复：权重加载路径校验（CVE-2026-xxxx）；无功能变化 | — | — | <v0.11.2 必须升级 | 无 |
| v0.11.0 · 2026-11-10 | FP8 KV cache 量化默认开启；metrics 端点随 OpenAI server 合并 | 端点迁移 | 吞吐 1,400 → 1,650 tok/s（+18%，A100·batch32，演示口径） | exporter 改指 /metrics；不支持 FP8 的卡用 `--kv-cache-dtype auto` 回退 | 运行 Tab 参数表新增 kv-cache-dtype 行 |
| v0.10.2 · 2026-10-28 | 移除 Python 3.9；torch ≥2.4 硬依赖；V0 兼容层删除 | ✅ | — | CI 镜像升 Python ≥3.10 + torch ≥2.4 | A2「V0/V1 并存」章 stale |
| v0.10.0 · 2026-10-12 | Speculative decoding v2（ngram/Eagle/MTP 后选）+ 调参指南 | — | 官方 demo 场景 ~3× | 可选 `--speculative-config`，无强制迁移 | 学习 Tab 新增 spec-decode 导读 2 条 |
| 演进史（里程碑条） | 2023-06 开源（Berkeley）→ 2023-10 SOSP'23 PagedAttention 论文 → 2024-09 v0.6 V1 alpha → 2025-02 v0.7 V1 默认 → 2025+ V0 移除 / FA3 默认 / FP8 全栈 | — | — | — | 时间轴头部固定条目 |

**⑭ 更新事件流**（events 表直出，规则生成）

- 2026-12-08 · release · v0.12.0 发布（breaking）→ 已推送订阅者 1,204 人，P95 时延 11 分钟
- 2026-12-06 · commit 突发 · 调度器 token budget 重构合并（+42 文件）→ 触发 A3 调度章节重算
- 2026-11-24 · advisory · CVE-2026-xxxx 同步（修复于 v0.11.2）
- 2026-11-10 · release · v0.11.0（FP8 KV 默认开启）
- 2026-11-01 · 贡献者 · 月增 +180，进入社区加速期

### A.5 生态 Tab（3 块）

**⑮ 依赖清单 + 依赖健康**

| 依赖 | 角色 | 健康 |
| --- | --- | --- |
| torch ≥2.4 | 核心（张量/CUDA 扩展） | 活跃（周更），CVE 公告联动 |
| ray 2.x | 仅 PP>1 多节点 | 活跃 |
| xgrammar | 约束解码（结构化输出） | 活跃（小而专） |
| flashinfer | 可选 attention backend | 活跃 |
| fastapi + uvicorn | OpenAI 兼容 Server | 活跃 |
| msgspec + zmq | EngineCore IPC | 活跃 |
| transformers | 模型加载 / chat 模板 | 活跃 |

停滞依赖：0；漏洞依赖：0（OSV 区间求交结果）；httpx 传递依赖风险见 ⑰。

**⑯ 被依赖数**（口径：无官方 API，数据来自 ecosyste.ms，CC BY-SA，截至 2026-12-12）

- GitHub 仓库引用：**1,240** 个（dependents_count）
- 产品级采用：NVIDIA NIM 推理容器基于 vllm · Ollama 实验性 vllm 后端 · LLaMA-Factory 推理导出链路
- 解读：属"被基础设施引用"型生态位——学它的架构对自建推理平台有直接迁移价值。

**⑰ 安全公告**

| 公告 | 影响版本 | 修复 | 状态 |
| --- | --- | --- | --- |
| CVE-2026-xxxx · 权重加载路径校验不足（反序列化风险） | <v0.11.2 | v0.11.2 | ✅ 已修复（2026-11-24） |
| httpx <0.28 · 传递依赖 · 中风险 | server 依赖树 | 升级 httpx ≥0.28 | ⚠️ 建议处理 |

口径：GH Advisory + OSV 每日同步；「未检出」≠「无漏洞」。

### A.6 文档 Tab（1 块）

**⑱ 中文文档（三态 + 术语库）**（translator 管线，`I18N.md` §2）

双语对照（段级锚点）示例：
- EN: "PagedAttention is our signature algorithm that stores continuous keys and values in non-contiguous memory spaces. It reduces memory waste by 4-8× compared to naive approaches, which makes **batch size** increase 2-4×."
- ZH: "PagedAttention（分页注意力）是我们的招牌算法：把连续的 keys/values 存进非连续显存。相比朴素方案显存浪费降低 4–8 倍，批大小可提升 2–4 倍。"（术语悬浮：分页注意力 · 批大小）
术语库（locked，全站一致）：PagedAttention→分页注意力 · continuous batching→连续批处理 · KV cache→KV 缓存 · prefix caching→前缀缓存
覆盖状态：README 已镜像（对应 commit a1b2c3d）；docs/ 站（≈200KB）已入镜像队列。页眉永久标注：「机器翻译 · deepseek-flash · 对应 commit a1b2c3d · [查看原文]」。

### A.7 学习 Tab（3 块）

**⑲ 关键文件导读（阅读顺序 + 读懂标志）**

| 序 | 文件 | 为什么读 | 读懂标志 |
| --- | --- | --- | --- |
| 1 | vllm/v1/engine/core.py | EngineCore 消息循环，全库心跳 | 能口述 step() 的 schedule→execute→output 三段 |
| 2 | vllm/v1/core/sched/scheduler.py | 连续批处理 / 预算 / 抢占 | 能解释 PREEMPTED(RECOMPUTE) 何时发生 |
| 3 | vllm/v1/core/block_pool.py | KV 物理块 + hash 前缀索引 | 能画出 BlockTable 逻辑→物理映射 |
| 4 | vllm/v1/worker/gpu_model_runner.py | GPU 执行与 CUDA graph（⚠️ 2,300 行，按 A5 三职责分段读） | 能说出 graph 按 batch 桶预捕获的意义 |
| 5 | vllm/attention/registry.py | 核心扩展点 | 能说出新增 backend 要改哪 2 个文件 |
| 6 | vllm/entrypoints/openai/api_server.py | OpenAI 兼容层 | 能追一条 /v1/chat/completions 到 generate() |
| 7 | vllm/config.py | 全部参数的单一事实源 | 能对上 ⑫ 参数表每一行依据 |

**⑳ 仓库问答（带引用，可追问）**（rag-worker，引用经校验）

**Q1：PagedAttention 是如何避免显存碎片化的？**
> 把 KV cache 划分为固定大小 block（默认 16 token/块），按需分配并通过 BlockTable 做逻辑→物理映射——序列增长时只追加新块，不为"最大可能长度"预分配；并行采样时用写时复制（CoW）共享前缀块。物理块由 BlockPool 统一管理（含内容 hash 索引，支撑前缀缓存与跨请求共享），序列结束整块回收。效果：碎片率从连续分配的 60–80% 降到近 0，同显存可容纳的并发序列显著增多，吞吐提升 2–4×。
> 📎 vllm/v1/core/block_pool.py:88-140 · vllm/v1/core/kv_cache_manager.py:45 · 论文 SOSP'23 §3 —— [confidence 0.92] [引用已校验]

**Q2：新增一个 attention backend 要改哪些文件？**（扩展练习成品，满足 §7.3 三条件）
> ① 实现后端：在 `vllm/v1/attention/backends/` 新建文件，实现 `AttentionBackend` 接口（参照 flash_attn.py）；② 注册：`vllm/attention/registry.py:40` 加入注册表；③（可选）平台默认：`vllm/platforms/cuda.py:120` 更新默认选择。验证：`VLLM_ATTENTION_BACKEND=my_backend pytest tests/v1/attention -k backend` 通过。
> 📎 registry.py:40 · flash_attn.py:30 · platforms/cuda.py:120 —— [confidence 0.88] [可验证练习]

**㉑ 深读测验（A4 章 3 题，可证伪）**

1. V1 抢占为什么选"重算"而不是"换出"？代码依据在哪？→ 抢占释放全部块、已算 token 清零，恢复后从头重算；SWAP 路径已从 V1 删除（`scheduler.py:438 preempt_by_recompute`；V0 的 `swap_in/swap_out` 已不存在）。
2. 两个请求共享同一长 system prompt，第二次如何复用 KV？→ 块内容 hash 命中 `BlockPool.get_cached_block`，共享物理块引用 + LRU 防逐出（`block_pool.py:60`）。
3. API 进程与 EngineCore 之间传什么、怎么编码？→ 请求/输出结构体经 msgspec 编码走 ZeroMQ 队列（`async_llm.py:150` · `engine/core.py:88`）。

答题计入学习进度（C3），错题进复习队列（§7.7）。

### A.8 贡献者 Tab（1 块）

**㉒ 贡献者洞察**（GraphQL contributors + commit 明细，每周聚合）

| 指标 | 值 | 解读 |
| --- | --- | --- |
| 总贡献者 | 2,300+ | 学术 + 工业混合社区 |
| 90 天活跃 | 320（月增 +180） | 加速期 |
| bus factor | 12（Top1 占比 8%） | 健康无人依赖 |
| PR 合并中位 / 首次响应 | 18h / 4h | 维护响应极快 |
| 组织分布 | 多公司共同维护（Red Hat、NVIDIA、AMD、Intel、Berkeley/UCSD 等硬件与学术背景） | 硬件厂商深度参与 → platforms 模块（模块 8）活跃可直接归因 |
| 分布形态 | Top 10% 贡献 60% commits | 正常开源长尾；无 bus factor 风险 |

增长趋势：近三季 +140 → +160 → +180/月。风险提示：无。

### A.9 页头动作（1 块）

**㉓ 订阅 / 收藏 / 分享 / 图表导出**

- 订阅：范围可选 = 全部事件 / 仅 breaking / 仅安全公告；渠道 = 站内 + 邮件 + RSS（渠道优先级见 §13-2）
- 收藏：入合集「推理引擎学习」（我的空间，V1）
- 分享：深链 `/repos/vllm-project/vllm?tab=arch&c=v0.12.0`（带 commit 的图状态可复现）
- 导出：架构图 SVG/PNG（免费层水印 `gitatlas.dev · vllm@v0.12.0`）；Mermaid 源码复制（46 节点 ≤60，可回贴 GitHub/Notion，`DIAGRAMS.md` §6）

### A.10 23 块 × 生产流水线对照（本实例是怎么被生产出来的）

| 信息块 | §7 小节 / 产线 | 生产组件 | 单块成本 |
| --- | --- | --- | --- |
| ① 介绍摘要 | L1 快读 | deepdive-worker（flash） | ≈$0.10（含 ⑲） |
| ② 场景 / ⑩ 深读章节 | DEEP-DIVE §1–§2 流水线 | deepdive-worker（flash×4 章 + pro×2 章） | ≈$0.06 |
| ③ 技术栈画像 | 纯规则 | collector manifest 解析 + EOL 表 | ≈$0 |
| ④ 可学习性 / ⑤ 健康度 | 纯规则 | metrics-rollup（每日） | ≈$0 |
| ⑥ 架构图 / ⑦ 模块卡 / ⑨ 调用链 | 7.2 / 7.4 | analyzer IR + diagram-builder + flash 标签 | ≈$0.01 |
| ⑧ 状态机 | 7.5 | ast-grep + flash 裁决（证据校验） | ≈$0.004 |
| ⑪⑫ 运行方案 | `ARCHITECTURE.md` §8.10 | runbook-worker + E2B 沙箱 | ≈$0.04 |
| ⑬ 时间轴 / ⑭ 事件流 | 7.6 | collector + diff-worker（flash/pro） | ≈$0.02 |
| ⑮⑯⑰ 生态安全 | 纯规则 | collector（OSV/ecosyste.ms） | ≈$0 |
| ⑱ 中文文档 | `I18N.md` §2 | translator | ≈$0.035 |
| ⑳ 问答 | 按需 | rag-worker | ~$0.002/次 |
| ㉑ 测验 / ㉒ 贡献者 | DEEP-DIVE §3 / contributors 任务 | deepdive-worker / collector | ≈$0.01 |
| ㉓ 页头动作 | CRUD + IR 重渲 | api + diagram-builder | ≈$0 |
| **合计（Tier A 单仓/季）** | | | **≈ $0.21**（预算线 $0.15 内的分析项 ≈$0.19，翻译/沙箱单列计量，见 §12 注） |

---

## 附录 B：「为什么上榜」完整计算实例（Trending·本周榜）

> **附录定位**：把 `METRICS.md` §3/§7 的公式代入两个真实榜单位逐项演算——收缩增长率给代入数字、子分给原始信号、防刷给逐项检查、最终给 score 与成品解释文案。数据为演示口径（与原型一致）；上线后由 `rankings-recompute` 每小时任务自动算出并写 `trend_entries.why_factors`（§10.2）。

### B.0 榜单、公式与输入

- 榜单：Trending·本周（`trending_d7`）；公式（`METRICS.md` §7）：
  `score = 0.5×growth_percentile + 0.2×commit_activity + 0.15×release_activity + 0.15×community_activity`（各项 = 同 cohort 百分位 0–100）
- 收缩增长率（`METRICS.md` §3.2）：`shrunk_growth = ΔS₇ ÷ (S(t−7) + k)^α`，参数 `k=500, α=0.6`；排名分 `rank_score_growth = shrunk_growth × C`
- cohort = 主语言 × star 桶；本例两仓均在 `>50k` 桶（vllm = Python，deepseek-harness = TypeScript）
- 输入：star 曲线（CH `star_history` 精确日增量）· commit（commits-stats）· release（releases 表）· 社区（issues-prs + contributors）· `as_of = 2026-12-13 14:00`

### B.1 实例一：vllm-project/vllm（本周榜 #3）

**第 1 步 · 收缩增长率（代入数字）**

| 量 | 代入 | 结果 |
| --- | --- | --- |
| S(t) / S(t−7) | 98,700 / 91,800 | ΔS₇ = 6,900；v₇ = 986/日 |
| 裸相对增长率 g₇ | 6,900 ÷ 91,800 | 7.51% |
| 分母压缩 | (91,800+500)^0.6 = 92,300^0.6 | ≈ 953 |
| shrunk_growth | 6,900 ÷ 953 | **7.24** |

**第 2 步 · 防刷检查与可信度 C**（`METRICS.md` §3.4）

| 检查 | 观测 | 处置 |
| --- | --- | --- |
| star 突发 | 日增量 max 1,180 < 历史 P99×5（≈3,400） | 通过 |
| 新账号（<30 天）占比 | 4%（低于基线 6%） | 不扣 |
| 空心账号占比 | 3% | −0.02 |
| star/fork 失衡 | fork/star = 13.2%（≥5%） | 通过 |
| 增长与 release 关联 | v0.11/v0.12 前后增量抬升，部分关联 | −0.03（保守折扣） |
| 互刷团伙 | 历史事件图分析无同批账号簇 | 通过 |
| **C** | clamp(1 − 0.05, 0.2, 1) | **0.95** |

**第 3 步 · 子分与合成**

| 因子 | 原始信号 | cohort 百分位 | 权重 |
| --- | --- | --- | --- |
| growth_percentile | rank_score_growth = 7.24×0.95 = 6.88，Python >50k 桶前 8% | 92 | 0.5 |
| commit_activity | 13/13 周有提交，周均 410 commits | 88 | 0.2 |
| release_activity | 近 12 月 14 个 release（双周节奏） | 96 | 0.15 |
| community_activity | 90 天去重参与 1,890 人；首响应 4h | 90 | 0.15 |

`score = 46.0 + 17.6 + 14.4 + 13.5 = 91.5` → Trending·本周 **#3**

落库的 `why_factors`（`trend_entries.why_factors` JSONB，取贡献最大 2 因子）：

```json
{
  "repo": "vllm-project/vllm", "board": "trending_d7",
  "as_of": "2026-12-13T14:00:00Z",
  "score": 91.5, "rank": 3, "confidence": 0.95,
  "why_factors": [
    { "factor_key": "release_activity", "label": "近 12 月 14 个 release（双周节奏稳定）", "value": 14, "percentile": 96, "formula_ref": "/methodology#release-cadence" },
    { "factor_key": "growth_percentile", "label": "7 日 +6.9k stars（Python >50k 桶 P92）", "value": 6900, "percentile": 92, "formula_ref": "/methodology#shrunk-growth" }
  ]
}
```

榜单行成品文案：
> ✔ 上榜理由：近 12 月 14 个 release、双周节奏稳定（同类前 4%），v0.11 默认 FP8 KV cache 后单卡吞吐 +18% 引发新一轮关注；7 日 +6.9k stars，居 Python 大型项目前 8%。可信度 C=0.95（空心账号占比 3%、增长与 release 部分关联，已按规则降权 5%）。数据截至 2026-12-13 14:00。

### B.2 实例二：deepseek-ai/deepseek-harness（本周榜 #1）

**第 1 步 · 收缩增长率**

| 量 | 代入 | 结果 |
| --- | --- | --- |
| S(t) / S(t−7) | 294,000 / 252,800 | ΔS₇ = 41,200；v₇ = 5,886/日 |
| 裸相对增长率 g₇ | 41,200 ÷ 252,800 | 16.30% |
| 分母压缩 | (252,800+500)^0.6 = 253,300^0.6 | ≈ 1,747 |
| shrunk_growth | 41,200 ÷ 1,747 | **23.6** |

**第 2 步 · 防刷检查与可信度 C**

| 检查 | 观测 | 处置 |
| --- | --- | --- |
| star 突发 | 日增量 max 6,410 < P99×5（≈20,500）；最大单日占总增量 15.6% < 30% | 通过 |
| 增长曲线阶跃 | 平滑上升，且与 3 个 MCP release 同期（非无事件尖峰） | 通过 |
| 新账号占比 | **11%（显著高于基线 6%）** | −0.05 |
| 空心账号占比 | 6% | −0.03 |
| star/fork 失衡 | fork/star = 7.1%（≥5%） | 通过 |
| 互刷团伙 | 同批账号 star 多仓的簇：未检出 | 通过 |
| **C** | clamp(1 − 0.08, 0.2, 1) | **0.92** |

**第 3 步 · 子分与合成**

| 因子 | 原始信号 | cohort 百分位 | 权重 |
| --- | --- | --- | --- |
| growth_percentile | rank_score_growth = 23.6×0.92 = 21.7，TS >50k 桶前 1% | 99 | 0.5 |
| commit_activity | 日更；90 天周周提交，周均 620 commits | 97 | 0.2 |
| release_activity | 30 天 3 个 release（MCP tool-calling / 多租户 / 网关路由） | 85 | 0.15 |
| community_activity | 贡献者 90 天 +220；首响应 4h；Discussions 周 340 帖 | 82 | 0.15 |

`score = 49.5 + 19.4 + 12.75 + 12.3 = 94.0` → Trending·本周 **#1**（#2 openclaw 本例不展开）

落库的 `why_factors`：

```json
{
  "repo": "deepseek-ai/deepseek-harness", "board": "trending_d7",
  "as_of": "2026-12-13T14:00:00Z",
  "score": 94.0, "rank": 1, "confidence": 0.92,
  "why_factors": [
    { "factor_key": "growth_percentile", "label": "7 日 +41.2k stars（TS >50k 桶 P99）", "value": 41200, "percentile": 99, "formula_ref": "/methodology#shrunk-growth" },
    { "factor_key": "commit_activity", "label": "日更（周均 620 commits，同类 P97）", "value": 620, "percentile": 97, "formula_ref": "/methodology#commit-activity" }
  ]
}
```

榜单行成品文案：
> ✔ 上榜理由：7 日 +41.2k stars，TypeScript 大型项目增速 P99；三个 MCP 生态 release（tool-calling / 多租户 / 网关路由）带动引用与讨论；commit 日更（周均 620）。可信度 C=0.92：增长期新账号占比 11% 高于基线，已按比例降权 8%；曲线平滑、无互刷团伙特征。数据截至 2026-12-13 14:00。

### B.3 为什么必须用收缩增长率（小仓对照）

| 仓库 | ΔS₇ | S(t−7) | 裸 g₇ | shrunk_growth | 若按裸 g₇ 排名 |
| --- | --- | --- | --- | --- | --- |
| fast-json-x（虚构小仓，演示） | +200 | 100 | 200% | 200 ÷ (600)^0.6 = **4.31** | 第 1（误导） |
| vllm | +6,900 | 91,800 | 7.51% | **7.24** | 第 3 |
| deepseek-harness | +41,200 | 252,800 | 16.30% | **23.6** | 第 2 |

裸相对增长率会让 100 star 的小仓霸榜（100→300 = +200%）；收缩口径下 4.31 < 7.24 < 23.6——大项目的高绝对增量仍领先，小项目需越过 `(S+k)^α` 分母门槛。这正是 `METRICS.md` §10 反指标 1/2 的机制化：同时展示绝对值与增长率、小基数不爆炸、大项目不被过度惩罚。

### B.4 因子可追溯（信任闭环）

榜单行的每个因子 chip 可点击 → `/methodology#<factor_ref>` 打开该因子的定义、公式（含 k/α 当次取值）、数据来源（star_history / commits-stats / releases）、时间窗口与 C 值。任何数字可复算：`trend_entries` 逐时快照保留 7 天（+每日 1 份永久），`rankings-recompute` 以 `board_key + as_of_hour` 为幂等键，重放可重现任一 `as_of` 的榜单（§9.1/§10.2）。数据缺口不臆造：如被依赖数源不可用，因子显示 `—` 并注明原因（`METRICS.md` §9）。
