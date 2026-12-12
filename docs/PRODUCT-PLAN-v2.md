# GitAtlas（码图志）产品方案 v2

- 版本：v2.0（用户推翻 v1 实现观感后的重梳理稿）
- 日期：2026-12-13
- 状态：待用户确认，确认后才进入开发
- 关系：本文取代 `docs/PRD.md` §5/§6 作为范围基线；`METRICS/DEEP-DIVE/DIAGRAMS/I18N/ARCHITECTURE` 继续作为领域设计引用源，不在此复述
- 三条硬诉求：①趋势发现（含"为什么上榜"）②单项目深度学习页（产品核心）③全 Node 单语言栈 + 可靠采集闭环

---

## 1. 需求重述（诉求 → 验收口径）

| # | 用户诉求 | 方案落点 | 验收口径 |
| --- | --- | --- | --- |
| 1 | **趋势发现**：最近受欢迎 / stars 增长最快 / fork、issue、PR、贡献者、release 频率、首次响应、依赖数等关键指标；**"为什么上榜"透明解释** | 榜单矩阵页（§3）+ 指标公式沿用 `METRICS.md` §3–§5、榜单口径 §7；新增 `why_on_list` 因子数据结构与 UI | 5 类榜单（Trending / Fastest / Most-Used / New / Most-Active）每小时重算并显示 `as_of`；每条目展示贡献最大的 2 个因子 + 可信度 C + 数据截至时间；`C<0.4` 不进主榜；点击因子可看定义/公式/来源（对齐 `METRICS.md` §9） |
| 2 | **单项目深度学习页**：介绍、问题、场景、技术栈、模块、状态、架构图、数据流/调用链、本地部署（含中间件）、依赖/被依赖、时间轴（人话摘要+breaking）、中文文档、问答、关键文件导读、贡献者洞察、安全公告——聚合一页 | §5 信息蓝图：Tab 化单页，全部信息块标注数据来源 | Tier A 仓库单页覆盖 16 类信息块（§5 表）≥14 块非空；AI 结论全部带 `file:line` 引用可跳转；首屏 LCP < 2.5s；stale 内容显示"基于 v某版本"（对齐 `DEEP-DIVE.md` §6） |
| 3 | **全 Node 单语言栈 + 采集可靠闭环** | §6 技术栈决策（Python analyzer → web-tree-sitter 迁移）；§7 采集闭环（BullMQ repeatable + cron、ETag、配额池、退避重试、死信队列、状态看板） | 仓库内产品运行时零 Python（仅文档构建 mkdocs 例外）；采集任务成功率 ≥99%、失败 100% 进 DLQ 可重放；看板展示每任务成功率/下次刷新/积压深度/最近错误；订阅 release 后 15 分钟内产生通知事件 |

---

## 2. 用户与场景（3 类画像）

| 画像 | 特征 | 主场景 | 首要入口 | 对应诉求 |
| --- | --- | --- | --- | --- |
| **P1 成长型开发者**（主力） | 1–5 年经验，想提升架构能力 | 每周看榜单挑项目 → 进深读页看懂架构 → 本地跑起来 → 追问细节 | 榜单 / 深读页 | 1 + 2 |
| **P2 AI 工程师** | 做 Agent / RAG / 模型应用 | 订阅 DeepSeek / Anthropic 等组织仓库，只看 release 人话摘要与 breaking，读中文文档 | 深读页时间轴 Tab / 通知 | 1 + 2 |
| **P3 技术选型者 / TL** | 为团队选型 | 看健康度、安全公告、依赖生态、贡献者 bus factor，判断"还值不值得投入" | 深读页概览 + 生态 Tab | 1 + 2 |

> PRD §3.1 的 P4 贡献者 / P5 创作者降为 V2 边缘场景，v2 不为其做专门功能。

---

## 3. 信息架构：站点地图

| 路由 | 页面 | 回答什么问题 | 阶段 | 沿用/重做/新增 |
| --- | --- | --- | --- | --- |
| `/` | 首页 | 现在什么值得看？今日趋势 Top + AI 雷达摘要 | MVP | 重做（v1 观感粗糙） |
| `/trending` | 榜单矩阵 | 最近受欢迎/增长最快/使用最广/新项目/最活跃；每条"为什么上榜" | MVP | **新增** |
| `/trending/[board]` | 单榜单详情 | 这一类里排名、趋势曲线、因子解释 | MVP | **新增** |
| `/repos/[owner]/[repo]` | **单项目深读页（核心）** | §5 全部 16 类信息块 | MVP 起骨架，逐 Tab 补齐 | 重做（v1 详情页推倒） |
| `/repos/[owner]/[repo]/docs/[path]` | 中文文档阅读器 | 这篇英文文档说了什么（三态切换） | M3 | 沿用 `I18N.md` §1 |
| `/compare` | 项目对比 | 两个同类项目选哪个 | V1 | 沿用 PRD M7 |
| `/watch` | 订阅与通知中心 | 我关注的项目发生了什么；通知渠道管理 | M3 | 沿用 PRD W1–W4 |
| `/library` | 收藏 / 笔记 | 我学过什么、记了什么 | V1 | 沿用 PRD C1/C2 |
| `/methodology` | 口径说明 | 每个数字怎么算的（SEO + 信任页） | MVP | **新增**（内容取自 `METRICS.md`） |
| `/admin/pipeline` | 采集可观测看板 | 每个采集任务成功率/下次刷新/积压/死信 | MVP | **新增** |
| `/admin` | 管理后台 | 数据源、AI 任务、内容审核 | MVP | 沿用 PRD P6 |

---

## 4. 功能总清单（合并现有资产 + 新增，按阶段）

标注：沿用=直接引用已有设计；重做=v1 有实现但需推翻重写；新增=v1 无。

| 功能组 | 功能 | 设计引用 | 阶段 | 标注 |
| --- | --- | --- | --- | --- |
| 趋势发现 | 5 类榜单 + 多维筛选 | `PRD.md` D1/D2、`METRICS.md` §7 榜单口径 | MVP | 新增（v1 无榜单） |
| 趋势发现 | **"为什么上榜"因子解释** | `METRICS.md` §7（原则已有） | MVP | **新增**（因子结构化落库 + UI） |
| 趋势发现 | 榜单防刷与可信度 C | `METRICS.md` §3.4 | MVP | 沿用公式，新增实现 |
| 趋势发现 | star 历史精确回填 | `METRICS.md` §1.2（stargazers/history） | MVP | 新增实现 |
| 趋势发现 | AI 组织雷达、归档/successor 追踪 | `PRD.md` D3/D9 | V1 | 沿用设计 |
| 趋势发现 | Topic 聚合页、相似推荐 | `PRD.md` D4/D5 | V1/V2 | 沿用 |
| 项目页 | 指标卡 + 趋势图 | `PRD.md` M1–M3 | MVP | 重做 UI |
| 项目页 | 健康度评分 | `METRICS.md` §5（公式全量） | MVP | 沿用公式，新增实现 |
| 项目页 | 可学习性七维评分 | `METRICS.md` §6 | MVP | 沿用公式，新增实现 |
| 项目页 | 架构图（C4/依赖/时序/状态机） | `DIAGRAMS.md` §1 P0 四图 + §2 IR | M2 | 沿用 IR，渲染栈不变 |
| 项目页 | 数据流/调用链路 | `DIAGRAMS.md` §1 #5/#7 | M2 | 沿用 |
| 项目页 | 本地部署步骤（含中间件） | `PRD.md` R1/R2、`METRICS.md` §6.3 可运行度 | M2 | 沿用 runbook-worker（TS 已有） |
| 项目页 | **安全公告追踪**（OSV / GH Advisory） | `PRD.md` W2、`METRICS.md` §5 安全维度 | MVP 简版→M2 完整 | **新增** |
| 项目页 | **贡献者洞察**（bus factor、活跃分布、增长） | `PRD.md` V2 项提前 | M2 | **新增** |
| 项目页 | **依赖/被依赖生态** | `PRD.md` M5、`METRICS.md` §4 | M2 | **新增**（ecosyste.ms + manifest） |
| 项目页 | 版本时间轴（人话摘要+breaking） | `PRD.md` A3 | M2 | 沿用 diff-worker 设计 |
| 项目页 | 关键文件导读 + 学习路径 | `PRD.md` L4/L5 | M2 | 沿用 |
| 项目页 | 仓库问答（带引用） | `PRD.md` A1/A2 | M3 | 沿用 rag-worker（TS 已有） |
| 项目页 | 深读七章 A1–A7 + 测验 | `DEEP-DIVE.md` §1–§3 | M2 起按 DEEP-DIVE 实施顺序 | 沿用 |
| 项目页 | 中文文档（三态 + 术语库） | `I18N.md` §1–§3 | M3 | 沿用 translator（TS 已有） |
| 追踪 | 订阅 + 更新事件流 | `PRD.md` W1/W2 | MVP（事件入库）→ M3（通知渠道） | 沿用 |
| 追踪 | **通知渠道**（站内 / 邮件 / RSS，优先级见开放问题） | `PRD.md` W3/W4 | M3 | **新增** |
| 个人 | 收藏 / 笔记 | `PRD.md` C1/C2 | V1 | 沿用 |
| 平台 | 账号（GitHub OAuth）、中文界面 | `PRD.md` P1/P2 | MVP | 沿用 |
| 平台 | **采集可观测看板** | `PRD.md` §7.6 原则 | MVP | **新增** |
| 平台 | 管理后台、搜索 | `PRD.md` P6/P3 | MVP | 沿用 |

---

## 5. 单项目深读页信息蓝图（产品核心）

页头固定：名称/组织/一句话定位 + 指标条（star/fork/贡献者/健康度/可学习性/可信度 C，全部可点开看口径）+ "数据截至时间"。以下按 Tab 展开。

| Tab | 信息块 | 回答的问题 | 数据来源 | 阶段 |
| --- | --- | --- | --- | --- |
| **概览** | 基本介绍 + AI 一句话摘要 | 这是什么？ | README + L1 快读（`DEEP-DIVE.md` §4） | MVP |
| | 解决什么问题 / 适用场景 / **不适用场景** | 适不适合我？ | 深读 A6（`DEEP-DIVE.md` §1） | M2 |
| | 技术栈画像（语言/框架/构建/运行时 EOL） | 用什么写的？ | manifest + `METRICS.md` §6.1 文档维度 | MVP |
| | 可学习性雷达 + 一句话结论 | 值不值得学？ | `METRICS.md` §6 | MVP |
| | 健康度评分 + 维度拆解 | 还活着吗？维护响应多快？ | `METRICS.md` §5（issue 首次响应中位时长在此） | MVP |
| **架构** | 整体架构图（C4 Context/Component） | 大概怎么分层？ | `DIAGRAMS.md` §1 #1/#3，IR 沿用 | M2 |
| | 模块划分 + 依赖方向（循环高亮） | 代码怎么组织的？ | `DIAGRAMS.md` §1 #4，tree-sitter import 图 | M2 |
| | **状态设计**（任务/连接生命周期状态机） | 状态怎么流转？ | `DIAGRAMS.md` §1 #8（宁缺毋滥） | M2 |
| | 数据流 / 核心调用链路 | 一次请求经过哪些模块？ | `DIAGRAMS.md` §1 #5/#7 | M2 |
| | 深读章节（A1–A7，按其文档实施顺序逐步点亮） | 为什么这样设计？ | `DEEP-DIVE.md` §1 | M2 起 |
| **运行** | 可运行度评级 A/B/C/D + 失败原因 | 能跑吗？ | `METRICS.md` §6.3 | M2 |
| | 本地部署步骤 + 依赖中间件（DB/队列/缓存） + 环境变量 + 端口 + 就绪判断 | 怎么跑起来？ | runbook-worker（compose/devcontainer/Makefile/package scripts 解析） | M2 |
| **时间轴** | 版本发布记录（每版人话摘要 + breaking 标注） | 最近变了什么？影响我吗？ | `/releases` + diff-worker 摘要（`PRD.md` A3） | M2 |
| | 更新事件流（release/commit/归档/迁移） | 项目动态 | 采集事件表（§7） | MVP |
| **生态** | 依赖清单 + 依赖健康（是否停滞/有漏洞） | 我引用它安全吗？ | manifest + OSV + ecosyste.ms | M2 |
| | 被依赖数（dependents） | 多少人在用？ | ecosyste.ms（`METRICS.md` §1.2：无官方 API，标注口径） | M2 |
| | **安全公告列表**（advisory、影响版本、修复版本） | 有已知漏洞吗？ | GH Advisory Database + OSV | MVP 简版 |
| **文档** | 翻译后中文文档（原文/译文/双语三态 + 术语悬浮 + 机器翻译标注） | 中文资料有吗？ | `I18N.md` §1–§2 | M3 |
| **学习** | 关键文件导读（入口/核心/配置 + 阅读顺序） | 从哪个文件开始读？ | `PRD.md` L4 | M2 |
| | 问答（带 `file:line` 引用，可追问） | 还有哪里不懂？ | rag-worker | M3 |
| | 深读测验（每章 3 题，可证伪） | 我学会了吗？ | `DEEP-DIVE.md` §3 quiz | M2 后期 |
| **贡献者** | 贡献者洞察：总数、90 天活跃、bus factor、Top 贡献者画像、增长趋势 | 谁在维护？靠一个人吗？ | GraphQL contributors + commit 明细 | M2 |
| **页头动作** | 订阅 / 收藏 / 分享 / 图表导出 | 怎么持续跟进？ | `DIAGRAMS.md` §6 导出 | M3 |

> 首屏三问（3 秒内）：这是什么（介绍）→ 值不值得学（可学习性+健康度）→ 怎么跑（评级）。与 `PRD.md` §5 口径一致，v2 只重做视觉与交互。

---

## 6. 全 Node 技术栈决策

### 6.1 选型总表

| 层 | 选型 | 标注 |
| --- | --- | --- |
| 前端 | Next.js 15（App Router）+ Tailwind + shadcn/ui + React Flow / Cytoscape（渲染栈沿用 `DIAGRAMS.md` §3） | 沿用框架，**UI 设计系统重做**（v1 观感差的主因） |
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

## 7. 数据采集闭环设计（采集→入库→指标→榜单→详情→订阅通知）

### 7.1 采集任务清单（BullMQ repeatable）

| 任务 | 频率（cron） | 数据源 | 说明 |
| --- | --- | --- | --- |
| repo-snapshot | 每日 03:00 + Top 5k 每 6h | REST repo | star/fork/issue/PR 基础快照（L1，`METRICS.md` §1.1） |
| star-history | 每日增量 + 新仓回填 | stargazers/history | 精确 star 曲线（`METRICS.md` §1.2） |
| releases | 15 分钟 | REST /releases | 驱动时间轴 + 通知 |
| commits-stats | 每小时 | GraphQL history | 52 周活跃度 |
| issues-prs | 每小时 | REST/GraphQL | 首次响应时长、合并时长（健康度输入） |
| contributors | 每周 | GraphQL | 贡献者洞察 |
| manifest-deps | push 触发 + 每周 | git trees | 依赖清单（生态 Tab） |
| dependents | 每日 | ecosyste.ms | 被依赖数（标注 CC BY-SA） |
| pkg-downloads | 每日 | npm/PyPI/crates 等 | 使用度代理指标（`METRICS.md` §4） |
| advisories | 每日 | GH Advisory + OSV | 安全公告 |
| hf-models | 每小时 | Hugging Face | AI 雷达双源（`PRD.md` D3） |
| rankings-recompute | 每小时 | 内部 | 榜单物化 + why 因子 |
| metrics-rollup | 每日 | 内部 | L3 派生指标（增长/健康/使用度/可学习性） |
| analyze（代码分析） | 事件驱动 + 每周刷新 | git worktree | tree-sitter → IR → 触发图/深读/翻译派生任务 |

### 7.2 可靠性机制

| 机制 | 设计 | 标注 |
| --- | --- | --- |
| 条件请求 | 全部 REST 调用带 ETag / `If-None-Match`，304 不计配额 | 沿用 `ARCHITECTURE.md` §4.3 |
| 配额池 | 多 token 池 + 轮询 + 触限冷却；预算按任务名计量 | 沿用现 `collector/quota.ts`，升级为常驻服务 |
| 退避重试 | 指数退避 + 抖动，最多 5 次；429/5xx/网络分类处理 | **新增** |
| 死信队列 | 5 次失败进 `dlq`，保留原始 payload + 错误分类；管理台一键重放 | **新增** |
| 幂等 | 任务键 = `task + repo_id + 窗口`，重复投递安全（`ARCHITECTURE.md` §6.3 口径） | 沿用原则 |
| 状态落库 | 每次运行写 `task_runs`（状态/耗时/配额消耗/错误），看板与告警数据源 | **新增** |
| 闭环链路 | releases 入库 → diff-worker 摘要 → 时间轴更新 → 匹配订阅 → 通知渠道投递，全链路事件驱动（BullMQ flow） | **新增** |

### 7.3 状态可观测（`/admin/pipeline` 看板）

| 看板元素 | 口径 |
| --- | --- |
| 每任务成功率 | 24h / 7d 窗口，按任务名聚合 `task_runs`；红线 <99% 告警（`PRD.md` §7.6 SLO） |
| 下次刷新 | BullMQ repeatable job 的 next run 时间直读 |
| 积压深度 | 每队列 waiting/active/failed 实时计数 |
| 死信 | DLQ 条数 + 错误分类 Top 5 + 重放按钮 |
| 配额水位 | token 池 remaining/limit，按小时曲线 |
| 端到端新鲜度 | "release 事件 → 详情页可见" 与 "release → 通知投递" 的 P95 时延 |

---

## 8. 数据模型概要（`packages/db/src/schema.ts` 现状为基础）

| 表 | 用途 | 标注 |
| --- | --- | --- |
| `repos` / `metricsDaily` / `subscriptions` | 仓库主档 / 日指标 / 订阅 | 沿用 |
| `deepDiveReports` / `deepDiveChapters` / `diagramIr` | 深读与图 IR | 沿用（`DEEP-DIVE.md` §3、`DIAGRAMS.md` §7） |
| `docBlocks` / `chunks` / `translations` / `terms` | 文档、RAG chunk、翻译、术语库 | 沿用（`I18N.md` §3） |
| `notes` / `collections` / `skills` | 笔记 / 收藏 / Skill 目录 | 沿用 |
| `trendBoards` + `trendEntries`（含 `why_factors` JSONB、`confidence`、`as_of`） | 榜单物化 + **为什么上榜**因子 | **新增** |
| `releases` + `releaseSummaries` | 版本 + 人话摘要/breaking | **新增** |
| `events` | 仓库更新事件流（release/commit/归档/迁移/advisory） | **新增** |
| `contributors` + `contributorStats` | 贡献者洞察 | **新增** |
| `repoDeps`（依赖）+ `dependentsCount` | 依赖生态 | **新增** |
| `advisories` + `repoAdvisories` | 安全公告 | **新增** |
| `runbooks` | 运行方案 + 评级 | **新增**（runbook-worker 已有逻辑，表缺） |
| `taskRuns` + `deadLetters` + `quotaUsage` | 采集可观测 | **新增** |
| `notificationChannels` + `notifications` | 通知渠道与投递记录 | **新增** |
| `starHistory`（ClickHouse） | star 精确曲线 | **新增** |

---

## 9. 与 v1 实现的差异清单

| 模块 | v1 现状（仓库实测） | v2 处置 |
| --- | --- | --- |
| `apps/web`（Next.js） | 组件+lib，观感粗糙，无完整页面体系 | **重做**：设计系统 + §3 站点地图全部页面 |
| `apps/api`（Fastify/tRPC） | routes/rag/orchestrate 已有雏形 | **保留骨架**，按 §5 蓝图补 API |
| `services/collector` | CLI 式一次性脚本（cli/client/quota/transport） | **重做**：常驻 worker + BullMQ repeatable + §7.2 全套可靠性 + 看板 |
| `services/analyzer` | Python + tree-sitter bindings，6 语言，产出 IR | **重写为 TS（web-tree-sitter）**，IR schema 不变；Python 版废弃 |
| `services/ai-gateway` / `rag-worker` / `translator` / `deepdive-worker` / `diagram-builder` / `diff-worker` / `runbook-worker` | TS 已有 | **沿用**，接口不动；随里程碑接入真实数据 |
| `packages/shared`（ir/i18n/deepdive/diff/tasks） | TS 类型与 schema | **沿用**（是全 Node 迁移低成本的关键资产） |
| `packages/db`（Drizzle schema，13 表） | 领域表已有 | **沿用 + §8 新增表** |
| 榜单 / 趋势 / 指标管道 | 无 | **新增**（M1 核心） |
| 采集可观测 / DLQ / 通知 | 无 | **新增** |
| 文档（PRD/METRICS/DEEP-DIVE/DIAGRAMS/I18N/ARCHITECTURE） | 完整 | **沿用为领域设计引用源**；范围与排期以本文为准 |

---

## 10. 里程碑与验收（每阶段结束有明确验收门）

| 里程碑 | 周期 | 范围 | 验收标准 |
| --- | --- | --- | --- |
| **M1 趋势发现 + 采集闭环** | 6 周 | 采集闭环（§7 全部任务 + 可靠性 + 看板）、指标管道、5 类榜单 + why 解释、首页/榜单页重做、`/admin`、账号与中文界面 | ① 收录 ≥5 万仓且快照日更；② 每任务成功率 ≥99%，DLQ 可重放，看板四元素齐全；③ 榜单每小时重算，每条目 2 因子解释 + `as_of`；④ 前缀缓存/ETag 命中率可观测；⑤ 仓库运行时零 Python |
| **M2 单项目深读页** | 6–8 周 | §5 蓝图：概览/架构/运行/时间轴/生态/学习 Tab + P0 四图 + runbook + 健康度/可学习性/贡献者/依赖/安全公告落地 + analyzer TS 重写完成 | ① Tier A 仓库 16 信息块 ≥14 非空；② AI 结论引用可跳转、抽检准确率 ≥90%；③ 图 LLM 标签零新增连线 100%（`DIAGRAMS.md` §8）；④ 运行方案静态可执行率 ≥70%；⑤ analyzer 迁移门禁：100 仓 IR diff 一致率 ≥90% |
| **M3 翻译 + 问答 + 通知** | 4–6 周 | 中文文档三态 + 术语库（`I18N.md`）、仓库问答（引用校验）、订阅通知（站内/邮件/RSS）、收藏笔记 | ① 代码块零改动 100%、术语一致率 ≥98%（`I18N.md` §9）；② 问答引用准确率 ≥90%、首 token <2s；③ release 事件 → 通知 P95 <15 分钟；④ 订阅→时间线→深读页 stale 标注全链路贯通 |

> 预算与假设沿 `ROADMAP.md` §7（S 档 ~$355/月 + AI 成本），AI 单仓预算线 ≤$0.15 不变；深读/翻译/图表成本各按其文档分列计量。

---

## 11. 开放问题（需用户确认的决策点）

| # | 决策点 | 选项与建议 |
| --- | --- | --- |
| 1 | **数据范围** | 建议 v2 仅公开仓库（对齐 `PRD.md` §2.3）；私有仓是否列入 V2 需重新评估合规 |
| 2 | **通知渠道优先级** | 建议 MVP+M3 只做站内 + 邮件 + RSS；Webhook / Telegram / 飞书 / 企业微信是否进 V1 排队？ |
| 3 | **是否要登录体系** | 未登录可浏览全部公开内容（SEO 优先）；登录仅解锁收藏/订阅/笔记。是否接受"无登录也能订阅（邮件裸订阅）"以降低门槛？ |
| 4 | **收录规模起点** | 1 万仓（省钱、快）vs 5 万仓（对齐 `PRD.md` §11 验收）。影响 M1 周期与基础设施档位 |
| 5 | **榜单初始范围** | 全语言 vs 首批只做 TS/JS/Python/Go/Rust + AI topic（中文开发者浓度高）；影响采集与可学习性评分覆盖 |
| 6 | **AI 摘要生成时机** | 全量预生成（快但烧钱）vs 首访触发 + 全局共享缓存（对齐 Tier C 策略）。建议 Tier A 预生成、其余触发 |
| 7 | **深读页 Tab 拆分粒度** | §5 的 7 Tab 方案 vs 单页长滚动（SEO 友好但加载重）；建议 Tab + 每 Tab 独立 URL（可分享可 SEO） |
| 8 | **通知的 AI 摘要成本** | 每条通知都带人话摘要 vs 只对 starred release / breaking 生成；建议后者 + 免费层限额 |

---

### 需要用户确认后进入开发

以上 §11 的 8 个决策点逐条批复（接受建议/给出替代），即冻结 v2 范围并启动 M1。
