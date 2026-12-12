# 更新日志（Changelog）

本项目的所有显著变更都记录在本文件中。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本 2.0.0](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added

- **MVP/V1/V2 全量实现（Phase 4/5）**：
  - `services/rag-worker`：BM25+向量+RRF 混合检索（identifier 命中语义修复）、ask 引用校验（未知文件重试→行号漂移钳制→降级），7/7。
  - `services/runbook-worker`：6 栈识别运行方案 + MockSandbox A/B/C/D 评级 + DevContainer 生成（key 存在性判定修复），10/10。
  - `services/coach-worker`（V2 学习教练）：水平分档计划 + goalDays 合并 + 复习日，4/4。
  - `services/diff-worker`：变更集 → DiffSummary（breaking/major→pro 路由、learning_impact），4/4。
  - `apps/api`：+16 端点（search/ask/subscribe/collections/notes/compare/similar/path/skills/ops/analyze/runbook/devcontainer）+ CORS + dev:demo（PGlite seed）+ seed 扩充（chunks/skills×10）；**33/33**。
  - `apps/web` 全站 UX 改版：设计 token 体系、AppShell 导航、ui 组件库（Badge/StatCard/Skeleton/EmptyState/ErrorBanner/Toast/Tabs 键盘可达）、9 路由（+search/compare/skills/ops/docs）、详情 7 Tab（+问答/学习路径/笔记）、三态完备 + 演示兜底永不白屏、移动端折叠；9 路由 200 实测 + 浏览器截图逐页核对。
  - 网关：语义缓存（同请求二发 cost=0）、`/usage` 台账。
  - 基础设施：`infra/k8s/gitatlas.yaml`（V2）、`docker-compose.dev.yml`、`pnpm dev:all` 全栈启动器、`pnpm analyze` 编排 CLI、code-ci workflow。
  - 文档：`docs/SECURITY-COMPLIANCE.md`（V2 合规章程）。
  - analyzer 增量：component/sequence 图 IR + IR diff 工具（49 pytest）。
- 全仓最终回归：**TYPECHECK=0 / BUILD=0 / 11 套件 113 测试全绿**；5 端口全栈起服 + 浏览器逐页 UX 验收（榜单/详情 7 Tab/技能目录/运维看板/对比页）。
- **工程底座（Phase 1）**：pnpm monorepo。`packages/shared`（图 IR/深读/翻译/变更 zod 契约与红线函数）、`packages/db`（Drizzle schema + PGlite 进程内测试库）、`apps/api` 基础端点、`services/ai-gateway`（flash/pro 路由、Mock+DeepSeek Provider、按任务计量）。
- **Phase 2/3 实现**：analyzer（tree-sitter 6 语言 + Python ast 依赖 IR/PageRank/SCC）、collector（ETag/QuotaPool/stargazers history 回填）、diagram-builder（ELK 布局/top-K 降维/Mermaid 导出 + LLM 假连线红线测试）、translator（mdast 占位回填/术语 lint/块级增量）、deepdive-worker（七章流水线/A5 红线/幂等落库）；`pnpm e2e` 全链路 PASS。
- **CI**：`.github/workflows/ci.yml` — push/PR 时以 mkdocs strict 模式校验文档（导航、内链、语法）。
- **CD**：`.github/workflows/deploy-pages.yml` — master 推送自动构建并部署 GitHub Pages 文档站点。
- **Release**：`.github/workflows/release.yml` — 推送 `v*.*.*` tag 自动创建 GitHub Release。
- **文档站点**：MkDocs Material 配置（`mkdocs.yml`、`requirements.txt`）、站点首页 `docs/index.md`、深浅色自适应 logo。
- **品牌资产站点副本**：`docs/assets/logo/`（站点内引用，避免外链）。
- **深读体系设计**（`docs/DEEP-DIVE.md`）：七章深读、L1/L2/L3 分级与 Tier 预算、证据 content_hash 失效判定、盲测验收。
- **图表中心设计**（`docs/DIAGRAMS.md`）：12 类学习图矩阵、统一图 IR（LLM 禁止连线）、三档渲染、图 diff 与导出回贴 GitHub。
- **一键翻译设计**（`docs/I18N.md`）：mdast 结构保护管线、三级术语库、块级增量、代码块零改动 100% 红线。
- **开发方案**（`docs/DEV-PLAN.md`）：三大能力集成排期、模块/队列/数据模型/API 增量、预算、新风险 R11–R15。

### Changed

- LICENSE 由专有占位协议改为 **Apache License 2.0**；README 徽章、许可章节与 CONTRIBUTING 贡献条款同步更新。
- PRD 功能地图新增 L10 深读 / L11 图表中心 / L12 一键翻译，V1 范围相应扩充。
- ARCHITECTURE 关键决策新增 D15 图表体系 / D16 深读分级 / D17 翻译体系。
- ROADMAP V1 周计划与验收清单扩充；README 与 mkdocs 导航更新（11 份文档）。
- **修复 analyzer 压测发现的真实代码环**：ai-gateway index↔providers 经 types.ts 拆分解耦。
- translator/diagram-builder/api 全线启用 CORS（浏览器跨端口直连）。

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
