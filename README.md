<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/gitatlas-wordmark-dark.svg">
    <img src="assets/logo/gitatlas-wordmark-light.svg" alt="GitAtlas · 码图志" width="480">
  </picture>
</p>

<h1 align="center">GitAtlas · 码图志</h1>

<p align="center"><strong>读懂 GitHub：从「发现」到「跑起来」的开发者学习与研究平台</strong></p>

<p align="center">
  <img alt="status" src="https://img.shields.io/badge/status-%E6%96%B9%E6%A1%88%E8%AE%BE%E8%AE%A1%E9%98%B6%E6%AE%B5-0B1220?style=flat-square">
  <img alt="version" src="https://img.shields.io/badge/version-0.1.0-2DD4BF?style=flat-square">
  <img alt="docs" src="https://img.shields.io/badge/docs-11%20documents-38BDF8?style=flat-square">
  <img alt="ai" src="https://img.shields.io/badge/AI-DeepSeek--flash%20%2B%20v4--pro-4D6BFE?style=flat-square">
  <img alt="license" src="https://img.shields.io/badge/license-Apache--2.0-94A3B8?style=flat-square">
</p>

---

GitAtlas（码图志）不是又一个 Trending 榜单。它把 GitHub 上的明星项目、AI 公司代码库、Skill 与 MCP 生态组织成一条完整的学习闭环：

```mermaid
flowchart LR
  A[发现] --> B[评估] --> C[理解] --> D[运行] --> E[追踪]
  E -- 新变化 --> A
```

- **发现**：新项目、增长最快、最受欢迎、使用最广、AI 组织动态
- **评估**：star 增长、活跃度、健康度、可学习性、技术栈画像
- **理解**：代码地图、架构说明、三层学习地图（5 分钟 / 30 分钟 / 扩展练习）
- **深读**：七章深读报告——架构 C4、方案权衡、模块边界、核心抽象、原则与违背点、适用场景、横向对比
- **图表**：12 类学习图（时序 / 依赖 / 数据流 / 状态机 / 演进 diff…），点击节点直达 `file:line`
- **运行**：A/B/C/D 可运行度评级 +「卡在哪、怎么修」的诊断
- **追踪**：release、breaking change、license 变更、归档迁移（successor_of）
- **翻译**：英文 doc 一键中文——原文 / 译文 / 双语对照，术语悬浮，代码块零改动

---

## 为什么不是「又一个 AI 仓库 Wiki」

DeepWiki 已索引 140 万仓库、Google Code Wiki 免费、Zread 占据中文阅读场景。GitAtlas 的差异化不在「生成文档」，而在三件别人没做的事：

| 差异点 | 做法 | 对手空白 |
| --- | --- | --- |
| **Verified Run** | 3 分钟内告诉你能否跑、卡在哪、怎么修；A/B/C/D 评级 | 多数产品只给安装命令，不验证 |
| **Architecture Diff** | 「这个仓库这周变了什么」；变更摘要带 `learning_impact`（哪节课/哪张架构图过期了） | changelog 工具不懂学习内容 |
| **Cited & Cheap** | tree-sitter/SCIP 确定性索引 + DeepSeek 只做语义层；结论带 `file:line` 与置信度 | 纯 LLM 生成易幻觉、成本高 |

**明确不做**：免费 AI 仓库 Wiki、PR 评审、纯榜单主营、安全/依赖治理、自动改代码的 coding agent。

---

## 关键决策速览

| 决策 | 结论 | 一句话理由 |
| --- | --- | --- |
| 事件数据主源 | GitHub App + REST/GraphQL 按仓轮询 | GH Archive 自 2025-10 起 payload 裁剪、事件量崩塌 |
| star 历史 | `GET /stargazers/history` 回填 + 每日快照校准 | 2026-09 上线，成本与 star 数无关 |
| 事务存储 | PostgreSQL 18 + pgvector + pg_search | 元数据/向量/全文一体，避免过早引入独立组件 |
| 分析存储 | ClickHouse 26.11 | 榜单本质是宽表聚合扫描 |
| AI | DeepSeek `flash` 默认 + `v4-pro` 兜底 | 价差 4.4 倍；off-peak + 前缀缓存省 50 倍 |
| Embedding | Voyage `voyage-code-3`（托管）/ `Qwen3-Embedding`（自托管） | DeepSeek 无 embedding 端点 |
| 沙箱 | Firecracker / Kata | gVisor 需 ≥ `release-20261130.0`（2026-12 公开漏洞链） |

> 完整 14 条决策见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §0.1。

---

## 路线图

| 阶段 | 周期 | 目标 | 关键验收 |
| --- | --- | --- | --- |
| M0 验证 | 第 1–3 周 | 100 仓三项实验：索引 / 运行 / AI 成本 | 符号提取 ≥95%；运行成功率 ≥25%；单仓 AI <$0.30 |
| M1 MVP | 第 4–9 周 | 5 万仓：榜单、详情、代码地图、RAG、静态运行方案 | 详情页 3 秒；引用准确率 ≥90%；静态可执行率 ≥70% |
| M2 V1 | 第 10–17 周 | 10 万仓：沙箱验证、变更摘要、对比、学习路径 | 实跑成功率 ≥85%；引用准确率 ≥95% |
| M3 V2 | +3–4 月 | 100 万仓：分级索引、团队空间、个性化、商业化 | 付费转化 ≥3% |

任一 M0 假设不通过即调整定位，不硬做。详见 [docs/ROADMAP.md](docs/ROADMAP.md)。

---

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | 产品需求：定位、用户、功能地图、优先级、非功能需求、MVP 验收 |
| [docs/RESEARCH.md](docs/RESEARCH.md) | 调研报告：竞品、数据源、代码分析、本地运行、AI 生态（MCP/Skill） |
| [docs/METRICS.md](docs/METRICS.md) | 指标口径：增长、使用度、健康度、可学习性、可运行度、防刷 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 技术架构：分层、数据模型、采集管道、LLM 层、部署与成本 |
| [docs/AI.md](docs/AI.md) | AI 能力：DeepSeek 路由与降级、RAG、Diff 摘要、引用校验、评测 |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 路线图：90 天验证、里程碑、团队、预算、风险、KPI、商业化 |
| [docs/DEV-PLAN.md](docs/DEV-PLAN.md) | 开发方案：三大能力集成排期、模块划分、数据模型增量、API 清单、预算与风险 |
| [docs/DEEP-DIVE.md](docs/DEEP-DIVE.md) | 深读体系：七章深读（架构/权衡/边界/抽象/原则/场景/对比）、L1/L2/L3 分级、增量失效、验收 |
| [docs/DIAGRAMS.md](docs/DIAGRAMS.md) | 图表中心：12 类学习图矩阵、统一图 IR、渲染栈选型、交互规范、大图降级 |
| [docs/I18N.md](docs/I18N.md) | 一键翻译：mdast 保护管线、三级术语库、块级增量、合规边界、成本与验收 |
| [docs/BRAND.md](docs/BRAND.md) | 品牌指南：命名故事、Logo 使用、色彩字体、文案语气 |

**只有 10 分钟？** 读本页 + `ARCHITECTURE.md` §0.1 + `ROADMAP.md` §13。

---

## 仓库结构（实施阶段目标）

```text
gitatlas/
├─ apps/
│  ├─ web/                 # Next.js 16 前端（RSC + Cache Components）
│  └─ api/                 # Fastify 5 + tRPC v11 业务 API
├─ services/
│  ├─ collector/           # GitHub / 第三方数据采集
│  ├─ analyzer/            # Python：tree-sitter、git、架构分析
│  └─ ai-gateway/          # LLM 路由、缓存、限额、审计
├─ packages/
│  ├─ db/                  # Drizzle schema + migrations
│  ├─ shared/              # 类型、常量、指标公式（单一真相源）
│  └─ ui/                  # 组件库
├─ infra/                  # docker / k8s / terraform
├─ assets/logo/            # 品牌资产（见 assets/logo/README.md）
└─ docs/                   # 全部设计文档
```

---

## 当前状态

**方案设计阶段（Phase 0）**，暂无代码实现。本文档集是实施前的评审基线。

下一步：

1. 评审 PRD 范围与架构决策（重点：D1 数据源、D2 存储、D9 LLM 路由）。
2. 启动 M0 三项验证（100 仓静态索引 / 真实运行 / DeepSeek 成本）。
3. 验证通过后按 `ROADMAP.md` 进入 MVP 开发。

## 开发

```bash
pnpm install                 # 依赖（pnpm 12，allowBuilds 已配置）
pnpm -r build                # 全量构建
pnpm -r test                 # 全量测试（PGlite 进程内 Postgres，无需 Docker）
pnpm dev:api                 # Fastify API :4000
pnpm dev:web                 # Next.js :3000
docker compose -f docker-compose.dev.yml up -d   # 真实 PG/Redis（可选）
```

服务矩阵与 V1 开发排期见 [docs/DEV-PLAN.md](docs/DEV-PLAN.md)。

## 贡献

当前处于设计评审期，欢迎对文档提出纠错与补充（数据源事实、指标口径、成本测算）。流程与规范见 [CONTRIBUTING.md](CONTRIBUTING.md)；行为准则见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)；安全问题请勿公开提交，见 [SECURITY.md](SECURITY.md)。

## 许可

本项目采用 [Apache License 2.0](LICENSE) 开源协议发布。设计文档、品牌资产与后续代码均可自由使用、修改与再分发，须保留版权与许可声明。文档站点：https://topbat.github.io/gitatlas/ 。
