---
title: 首页
---

# GitAtlas · 码图志

<p align="center">
  <img src="assets/logo/gitatlas-wordmark-light.svg" alt="GitAtlas · 码图志" class="light-mode-only" width="420">
  <img src="assets/logo/gitatlas-wordmark-dark.svg" alt="GitAtlas · 码图志" class="dark-mode-only" width="420">
</p>

**读懂 GitHub：从「发现」到「跑起来」的开发者学习与研究平台。**

GitAtlas 不是又一个 Trending 榜单。它把 GitHub 上的明星项目、AI 公司代码库、Skill 与 MCP 生态组织成一条完整的学习闭环：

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

## 当前状态

**方案设计阶段（Phase 0）**，暂无代码实现。本文档集是实施前的评审基线。

| 项 | 状态 |
|---|---|
| 版本 | v0.1.0 |
| 阶段 | Phase 0 · 方案设计与评审 |
| 开源协议 | Apache-2.0 |
| 下一步 | M0 三项验证（100 仓静态索引 / 真实运行 / DeepSeek 单仓成本实测） |

## 文档索引

| 文档 | 内容 |
|---|---|
| [产品需求 (PRD)](PRD.md) | 定位、功能地图 D/M/L/R/A/W/C/P、MVP 验收 |
| [调研报告](RESEARCH.md) | 竞品、数据源、代码分析、本地运行、AI 公司仓库与 MCP/Skill 生态 |
| [技术架构](ARCHITECTURE.md) | 14 条关键决策、采集/存储/LLM/部署与成本 |
| [AI 能力设计](AI.md) | DeepSeek 路由与降级、RAG、Diff 摘要、引用校验、评测体系 |
| [指标口径](METRICS.md) | 增长、使用度、健康度、七维可学习性、可运行度、防刷 |
| [路线图](ROADMAP.md) | 90 天验证、MVP/V1/V2、预算、风险、KPI、商业化 |
| [品牌](BRAND.md) | 命名决策、Logo 使用规范、商标与域名清单 |

## 参与贡献

欢迎对文档提出纠错与补充（数据源事实、指标口径、成本测算）。流程见
[CONTRIBUTING](https://github.com/topbat/gitatlas/blob/master/CONTRIBUTING.md)，
行为准则见 [CODE_OF_CONDUCT](https://github.com/topbat/gitatlas/blob/master/CODE_OF_CONDUCT.md)，
安全问题请勿公开提交，见 [SECURITY](https://github.com/topbat/gitatlas/blob/master/SECURITY.md)。

## 许可

本项目以 [Apache License 2.0](https://github.com/topbat/gitatlas/blob/master/LICENSE) 开源发布。
