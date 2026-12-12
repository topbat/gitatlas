# GitAtlas（码图志）开发方案（Dev Plan）

- 版本：v0.1
- 日期：2026-12-12
- 状态：待评审
- 关联：`docs/ROADMAP.md`（总路线）、`docs/ARCHITECTURE.md`（系统架构）、`docs/DEEP-DIVE.md`、`docs/DIAGRAMS.md`、`docs/I18N.md`（本期三大能力设计）
- 范围：在既有 MVP/V1 计划上，集成「深读体系、图表中心、一键翻译」三大核心能力的**工程实施方案**：模块划分、数据模型增量、服务与队列、API 清单、排期、测试、预算与风险。

---

## 1. 总体排期（与 ROADMAP 对齐）

```text
M0 验证（W1–W3，不变）
   └─ 三项验证 + 新增 D0 图表 spike（ELK/React Flow 服务端布局可行性）
M1 MVP（W4–W9，不变范围）
   └─ 榜单/详情/代码地图(L1 快读)/RAG/运行方案/订阅
M2 V1（W10–W17，范围扩充）
   ├─ W10–W11 沙箱验证（不变）
   ├─ W12 图表中心 P0 四图 + IR 基础设施        ← 新
   ├─ W13 深读 L2（A1/A3/A4）+ 变更摘要（不变）  ← 新
   ├─ W14 一键翻译（README + 术语库 + 三态 UI）  ← 新
   ├─ W15 学习路径/对比 + 深读 A2/A5            ← 扩充
   ├─ W16 Dagster/语义缓存/防刷（不变）+ 图 diff ← 扩充
   └─ W17 运营/压测 + 翻译 docs 镜像全量         ← 扩充
M3 V2：深读 L3 与 A6/A7、图矩阵 P1/P2 全量、翻译术语开放 API
```

**原则**：三大能力不进 MVP（W4–W9）——MVP 先验证「信息与检索」价值；V1 集中上「深度与体验」，避免 MVP 范围失控（守住 ROADMAP §4 明确不做清单）。

---

## 2. 系统模块划分（增量）

```text
services/
├─ collector/        # 不变：GitHub App 采集、配额池
├─ analyzer/         # 扩：ir-builder（图 IR）、pattern-rules（A4 规则库）、
│                    #     doc-parser（mdast 解析、块 hash）、term-miner（术语抽取）
├─ diagram-builder/  # 新：IR→ELK 布局→Mermaid 预渲染→S3/CDN（Node，与前端同构 ELK 包）
├─ translator/       # 新：分块调度、术语注入、校验（代码 hash/lint）、增量重译
└─ ai-gateway/       # 扩：任务类型注册 deepdive/diagram_label/translate（独立计量与预算）
packages/
└─ shared/           # 扩：diagram-ir 类型、术语 lint 规则、deep-dive schema（zod）
apps/
└─ web/              # 扩：DeepDive 阅读器、DiagramHub 画布（React Flow 13/Cytoscape/cosmos.gl）、
                     #     DocReader 三态翻译视图
```

**队列拓扑增量**（沿用 `docs/ARCHITECTURE.md` §6.4 隔离原则）：

```text
analyze:ir        # IR 构建 + ELK 预布局（CPU 密集，= 核数）
render:diagram    # Mermaid 离屏渲染（Puppeteer，独立 worker，防内存泄漏隔离）
translate:bulk    # 镜像预翻译（off-peak 批）
translate:live    # 用户点击的按需翻译（高优先、SSE 流式）
deepdive:chapter  # 分章生成（A1–A7，按章幂等）
```

---

## 3. 数据模型增量（PG migrations）

| 表 | 关键列 | 说明 |
| --- | --- | --- |
| `deep_dive_reports` | `repo_id, source_commit, tier, coverage, status` | 主记录 |
| `deep_dive_chapters` | `report_id, chapter_id(A1–A7), content_hash, confidence, doc JSONB, status(final/partial/stale)` | 每章独立版本化（DEEP-DIVE §3） |
| `diagram_ir` | `repo_id, commit_sha, diagram_type, ir JSONB, layout JSONB, s3_key, svg_key` | IR + 预布局 + 预渲染指针；旧 sha 永久保留 |
| `doc_blocks` | `repo_id, path, commit_sha, block_hash(blake3), ast_meta JSONB` | 翻译增量单元 |
| `translations` | `block_hash, lang, text, model, pipeline_version, status(ok/partial), quality JSONB` | 译文按块存储，全局共享 |
| `terms` | `term_en, term_zh, domain, status(machine/reviewed/locked), source, aliases, do_not_translate` | 术语库（I18N §3） |
| `term_audit` | `term_id, proposal, voter, decision` | 术语冲突仲裁队列 |

幂等纪律不变：全部 `ON CONFLICT DO UPDATE`；`analyzer_version` / `pipeline_version` 字段齐备，支持精准重算。

---

## 4. API 清单（增量，tRPC + REST 对外）

| 端点 | 方法 | 说明 |
| --- | --- | --- |
| `/v1/repos/:id/deepdive` | GET | 深读目录（章节状态/覆盖率/stale 标注） |
| `/v1/repos/:id/deepdive/:chapter` | GET | 单章内容（claims + evidence + quiz） |
| `/v1/repos/:id/deepdive/request` | POST | Tier B/C 触发按需生成（进预算池） |
| `/v1/repos/:id/diagrams` | GET | 图清单（类型/commit/规模档位） |
| `/v1/repos/:id/diagrams/:type` | GET | IR + layout（`?c=sha`、`?diff=sha1..sha2`） |
| `/v1/repos/:id/diagrams/:type/export` | GET | svg/png/mermaid（`?format=`，水印策略） |
| `/v1/repos/:id/docs/:path/translate` | POST | 按需翻译（SSE 流式返回块序列） |
| `/v1/repos/:id/docs/:path` | GET | `?lang=zh&mode=dual` 三态读取 |
| `/v1/terms` | GET/POST | 术语查询 / 反馈纠错（公开 API P4 的一部分） |

---

## 5. 任务与调度（新增 pipeline 任务）

| 任务 | 触发 | 幂等键 | 队列 |
| --- | --- | --- | --- |
| `analyze.ir` | analyze.structure 完成 | `repo+sha+type` | analyze:ir |
| `render.diagram` | analyze.ir 完成 | `repo+sha+type` | render:diagram |
| `deepdive.chapter` | L2 触发（Tier 策略/用户） | `repo+sha+chapter` | deepdive:chapter |
| `deepdive.reeval` | 变更白名单信号 | `repo+sha+chapter`（content_hash 判定） | deepdive:chapter(low) |
| `translate.mirror` | Tier A/B 入库 | `repo+sha+block_hash` | translate:bulk |
| `translate.live` | 用户点击 | `repo+sha+block_hash` | translate:live |
| `terms.mine` | 每周 | `week` | translate:bulk(low) |

---

## 6. 排期细则（V1 增量周计划）

| 周 | 交付 | 验收 |
| --- | --- | --- |
| W12 | `diagram_ir` 表 + ir-builder（组件/依赖/目录树/时序四图）；ELK 服务端布局；React Flow 画布 + 点击高亮 | P0 四图在 50 个 Tier A 仓可达率达标；中图首帧 <1s |
| W13 | deep-dive schema + A1/A3/A4 生成流水线 + 引用校验 + 阅读器 UI | 核心模块覆盖率 ≥90%（Tier A）；引用准确率 ≥95% |
| W14 | translator 管线 + `terms` 冷启动（从 4 家中文官方仓库抽取）+ 三态 DocReader | 代码块零改动 100%；术语一致率 ≥98%；单页 P75 <8s |
| W15 | A2/A5（pro 路由）+ 图 diff + 变更时间线 | 盲测要点命中 ≥85%；A5 违背点 ≥3 条 |
| W16 | Merkle 增量（IR/翻译/深读共用）+ 语义缓存 + 图 diff 交互 | 增量重算成本 <全量 20% |
| W17 | docs 镜像全量（Tier A/B）+ 压测 + 水印/导出 | 1 万仓翻译预算 ≤$250；全站压测达标 |

MVP（W4–W9）不动，仅两处提前量：
- **W1 spike 增加**：ELK 服务端布局 + mdast 解析器选型 spike（与 tree-sitter spike 并列）。
- **W6 交付升级**：代码地图从「Mermaid ≤60」升级为「IR 原型（仅目录树 + 依赖两图，静态预渲染）」，为 W12 铺路（约束升级理由见 `DIAGRAMS.md` §3）。

---

## 7. 测试与验收（汇总三大能力红线）

| 能力 | 红线指标 | 来源 |
| --- | --- | --- |
| 深读 | 覆盖率 ≥90%（Tier A）；引用 ≥95%；盲测命中 ≥85%；A5 违背点 ≥3 | DEEP-DIVE §7 |
| 图表 | LLM 标签零新增连线 100%；evidence 抽检 ≥95%；中图首帧 <1s；循环依赖与 dependency-cruiser 对齐 100% | DIAGRAMS §8 |
| 翻译 | 代码块零改动 100%；术语一致 ≥98%；锚点保留 ≥99.5%；盲测可用 ≥85% | I18N §9 |
| 既有 | 引用准确率 ≥95%、单仓成本 ≤$0.15、运行验证 ≥85% | ROADMAP §5 |

Gold Set 扩充：+50 个「架构复述」参考答案（深读）、+50 页双语对照（翻译）、+20 个「手工布局答案」（图正确性）。

---

## 8. 预算增量（AI 成本）

| 项 | 量级 | 周期 |
| --- | --- | --- |
| 深读 L2（Tier A 全量 + B 按需 + C 触发） | ~$7k | /季 |
| 深读 L3（前 500） | ~$0.3–0.6/仓 | 按投票 |
| 图表标签（<$0.02/仓 × Tier A/B 1 万仓） | ~$100 | /季 |
| 翻译冷启动（1 万仓分级） | ~$185 | 一次性 |
| 翻译增量 | ~$20–40 | /月 |
| 既有分析预算线（单仓 ≤$0.15） | 不变；翻译/图表单列任务名计量 | — |

**合计增量 ≈ $8k/季**（S+ 档），网关按 `task` 维度日聚合告警（对齐 `docs/AI.md` §10.3）。

---

## 9. 风险增量（并入 ROADMAP §9 风险登记）

| # | 风险 | 概率 | 影响 | 缓解 | 触发信号 |
| --- | --- | --- | --- | --- | --- |
| R11 | 翻译版权/DMCA | 中 | 中 | License 分级策略；不打包分发；原文优先标注 | 收到下架请求 |
| R12 | 大图渲染性能不达标 | 中 | 中 | 三档降级 + 预布局缓存；cosmos.gl 兜底 | 首帧 P75 >1s |
| R13 | 深读「深度不足/讨好性输出」 | 中 | 高 | A5 违背点强制；盲测复述验证；不合格回滚 prompt | 盲测命中 <85% |
| R14 | 术语分叉引发用户信任问题 | 低 | 中 | `locked` 强制一致 + lint；仲裁周度 | lint 违规率 >2% |
| R15 | Puppeteer 渲染 worker 内存泄漏 | 中 | 低 | 独立队列/进程、单任务最大页数、定时重启 | RSS 增长曲线 |

---

## 10. 团队与分工影响

| 角色 | 增量职责 |
| --- | --- |
| 前端 | +DiagramHub 画布（React Flow/Cytoscape）、DocReader 三态视图（约 +0.5 人力/6 周） |
| 后端/数据 | +ir-builder、translator 管线、增量 Merkle（复用人力） |
| AI | +深读 prompt 与评测、术语库冷启动（复用人力） |
| 新增 | 中文技术编辑 0.2 人力（术语仲裁、翻译抽审，可外包/兼职） |
