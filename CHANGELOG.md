# 更新日志（Changelog）

本项目的所有显著变更都记录在本文件中。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本 2.0.0](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added

- **工程底座（Phase 1）**：pnpm monorepo（apps/api、apps/web、services/collector|analyzer|ai-gateway|diagram-builder|translator、packages/shared|db）。
  - `packages/shared`：图 IR zod schema（LLM 禁止连线的 `validateDiagramContribution`）、深读 claim/chapter schema（含 A5 违背点红线校验）、翻译块/术语 schema 与 lint。
  - `packages/db`：Drizzle schema 10 张表 + 迁移 SQL；PGlite 进程内测试库（自动执行迁移，无需 Docker）。
  - `apps/api`：Fastify REST `/v1/rankings|repos|deepdive|diagrams|terms` + 演示种子数据；4/4 测试。
  - `services/ai-gateway`：任务路由（flash 默认 / requirePro→v4-pro）、Mock 与 DeepSeek Provider（off-peak 计价、前缀缓存命中）、按任务计量；3/3 测试。
- **Phase 2/3 实现（V1 代码完成主体）**：
  - `services/analyzer`（Python）：tree-sitter 6 语言 wheel 全装（无降级）+ Python ast；模块依赖 IR、PageRank、Tarjan SCC 循环检测；29 pytest 全绿；在本仓压测发现并修复 `ai-gateway` 真实循环引用。
  - `services/collector`：GitHub 客户端（ETag 304 缓存含 Link 翻页、QuotaPool、429/5xx 退避）、`stargazers/history` 日粒度回填累减聚合；MockTransport + PGlite 零网络测试 7/7。
  - `services/diagram-builder`：ELK 确定性布局、top-K 降维（PageRank→度数兜底）、Mermaid 导出（id 白名单清洗、≤60 自动降维）；红线测试证明 LLM 假连线被拒；20/20。
  - `services/translator`：remark mdast 分块 + `«Tn»` 占位回填（行内 code 逐字节不变）+ 锚点/术语 lint + 块级 hash 增量（改 1/3 段仅调模型 1 次）；18/18。
  - `services/deepdive-worker`：七章生成流水线（flash/pro 路由、引用校验失败重试 ≤3、A5 违背点红线重试后 partial 降级）、PGlite 幂等落库；5/5。
  - `services/diff-worker`：结构化变更集 → DiffSummary（breaking/major 检测路由 pro，learning_impact 贯通）；4/4。
  - `services/runbook-worker`：确定性运行方案生成（compose/docker/node/python/rust/go 栈识别）+ SandboxProvider 接口（Mock）+ A/B/C/D 评级（`.env`→B、步骤失败→C、unknown→D）；7/7。
  - `apps/web`：榜单 / 详情四 Tab（深读 claims 渲染、证据直达 GitHub blob#L）/ React Flow 图视图 / 文档三态占位；API 宕机演示兜底；build 绿 + 路由 200 实测。
  - **E2E**：`pnpm e2e` — Python analyzer(6 nodes/6 edges/1 cycle) → zod 校验 → ELK 6/6 → Mermaid → 深读 7/7 落库，全链路 PASS。
  - 全仓 `pnpm build` exit 0；9 包测试 **69/69 全绿**。
- **CI**：`.github/workflows/ci.yml` — push/PR 时以 mkdocs strict 模式校验文档（导航、内链、语法）。
- **CD**：`.github/workflows/deploy-pages.yml` — master 推送自动构建并部署 GitHub Pages 文档站点。
- **Release**：`.github/workflows/release.yml` — 推送 `v*.*.*` tag 自动创建 GitHub Release。
- **文档站点**：MkDocs Material 配置（`mkdocs.yml`、`requirements.txt`）、站点首页 `docs/index.md`、深浅色自适应 logo。
- **品牌资产站点副本**：`docs/assets/logo/`（站点内引用，避免外链）。
- **深读体系设计**（`docs/DEEP-DIVE.md`）：七章深读（架构 C4 / 方案权衡 / 模块边界 / 核心抽象 / 原则与违背点 / 适用场景 / 横向对比）、L1/L2/L3 分级与 Tier 预算（~$0.2/仓）、证据 content_hash 失效判定、盲测验收。
- **图表中心设计**（`docs/DIAGRAMS.md`）：12 类学习图矩阵、统一图 IR（LLM 禁止连线）、ELK 确定性布局 + Mermaid / React Flow 13 / Cytoscape / cosmos.gl 三档渲染、图 diff 与导出回贴 GitHub。
- **一键翻译设计**（`docs/I18N.md`）：mdast 结构保护管线、三级术语库（machine/reviewed/locked）、块级 blake3 增量、代码块零改动 100% 红线、1 万仓冷启动 ≈$185。
- **开发方案**（`docs/DEV-PLAN.md`）：三大能力集成排期（V1 W12–W17）、模块/队列/数据模型/API 增量、预算增量（≈$8k/季）、新风险 R11–R15。

### Changed

- LICENSE 由专有占位协议改为 **Apache License 2.0**；README 徽章、许可章节与 CONTRIBUTING 贡献条款同步更新。
- PRD 功能地图新增 L10 深读 / L11 图表中心 / L12 一键翻译，V1 范围相应扩充。
- ARCHITECTURE 关键决策新增 D15 图表体系 / D16 深读分级 / D17 翻译体系。
- ROADMAP V1 周计划与验收清单扩充；README 与 mkdocs 导航更新（11 份文档）。

### 计划中

- M0 三项验证：100 仓静态索引、100 仓真实运行、DeepSeek 单仓成本实测（见 `docs/ROADMAP.md` §3）。
- 商标与域名检索：gitatlas.dev、@gitatlas handle（见 `docs/BRAND.md` §1.3）。
- Logo PNG/ICO 构建脚本与 GitHub Social preview 上传。

## [0.1.0] - 2026-12-12

### Added

- **品牌**：确定项目名 GitAtlas（中文名「码图志」）及命名决策记录（`docs/BRAND.md`）。
- **Logo**：折叠地图主标、单色标、深/浅组合标、社交分享卡、favicon（`assets/logo/`）。
- **文档**：
  - `docs/PRD.md` 产品需求（定位、功能地图 D/M/L/R/A/W/C/P、MVP 验收）。
  - `docs/RESEARCH.md` 调研报告（竞品、数据源、代码分析、本地运行、AI 公司仓库与 MCP/Skill 生态）。
  - `docs/METRICS.md` 指标口径（增长、使用度、健康度、七维可学习性、可运行度、防刷）。
  - `docs/ARCHITECTURE.md` 技术架构（14 条关键决策、采集/存储/LLM/部署与成本）。
  - `docs/AI.md` AI 能力设计（DeepSeek 路由与降级、RAG、Diff 摘要、引用校验、评测体系）。
  - `docs/ROADMAP.md` 路线图（90 天验证、MVP/V1/V2、预算、风险、KPI、商业化）。
- **社区文件**：README、CHANGELOG、CONTRIBUTING、CODE_OF_CONDUCT、SECURITY、LICENSE。
- **仓库卫生**：`.gitignore`、`.editorconfig`、GitHub Issue/PR 模板。

### Changed

- README 全面改写：品牌头图、学习闭环 Mermaid、关键决策速览、路线图、文档索引。
- 统一各文档口径：
  - 数据源：GitHub App + ETag 轮询为主，GH Archive/OpenDigger 仅回填与发现。
  - star 历史：采用 2026-09 上线的 `stargazers/history`（分页 30 周/页、至多 100 页）+ 每日快照校准。
  - 可学习性评分：统一为七维公式（Docs 22 / Tests 18 / Structure 18 / Contrib 12 / Churn 10 / AgentReady 10 / SizeFit 10），Overall 与 Slice 双输出。
  - 引用准确率：MVP ≥ 90%，V1 ≥ 95%（不再混用单一目标）。
  - 里程碑：验证 3 周 + MVP 6 周 + V1 8 周，各文档对齐。

### Fixed

- 修正「GitHub 不提供历史 star 曲线」的过时结论（2026-09 已有官方聚合端点）。
- 修正防刷方案：`stargazers` 名单接口 2026-07 起仅 admin 可见，账号层检测改用历史事件 + 曲线形态。
- 修正 MVP 运行方案验收口径：MVP 为静态可执行率 ≥70%（沙箱实跑属 V1）。

[Unreleased]: https://github.com/topbat/gitatlas/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/topbat/gitatlas/releases/tag/v0.1.0
