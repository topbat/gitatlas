# M2 交付状态：单项目深读页

- 日期：2026-12-13
- 范围：`PRODUCT-PLAN-v2.md` §12 的 M2（单项目深读页）+ §10.4–10.5 新增表
- 结论：M2.1（深读页 7 Tab + 四个采集源 + `most_used` 接线）已完成并通过验证；analyzer TS 重写与沙箱验证按计划留到 M2.2，M3 项（翻译/问答/通知）未动。

---

## 1. 这一版能做什么

| 能力 | 入口 | 数据来源 | 状态 |
| --- | --- | --- | --- |
| 7 Tab 深读页（概览/架构/运行/时间轴/生态/文档/学习），`?tab=` 独立 URL + 独立 metadata | `/repo/:owner/:repo` | `GET /v1/repos/:owner/:repo/tabs/:tab` | ✅ |
| 页头指标条：Stars / Forks / Issues / 贡献者 / 健康 / 可学 / 可信度 C / 可运行度 | 同上 | `GET /v1/repos/:owner/:repo` | ✅ |
| AI 摘要与定位（带 model + commit + 时间角标；未生成时明确说「未生成」） | 概览 | `analysis_artifacts` | ✅ |
| 模块划分、循环依赖告警、调用链（带 `file:line` 证据）、P0 图（c4_component/module_dep/sequence） | 架构 | `analysis_artifacts` + `diagram_ir` + `deep_dive_chapters` | ✅ |
| 运行方案：A–D 评级 + static/verified 依据 + 步骤/环境变量/外部服务/验证状态 | 运行 | `runbooks` + `runbook_verifications` | ✅ |
| 版本时间轴：release 人话摘要 + breaking + 性能/迁移说明 + 事件流 | 时间轴 | `releases` + `release_summaries` + `repo_events` | ✅ |
| 生态：被依赖数（带来源与许可）、30 日下载量、依赖清单、安全公告（影响区间/修复版本） | 生态 | `dependents_count` + `package_metrics` + `repo_deps` + `advisories` | ✅ |
| 文档原文 / 译文 / 双语三态（M2 无译文时禁用后两态） | 文档 | `doc_blocks` + `translations` | ✅ 原文，译文待 M3 |
| 关键文件、阅读顺序、章节测验（本地判分 + `file:line` 证据） | 学习 | `analysis_artifacts` + `deep_dive_chapters` | ✅ |
| 空/部分数据诚实降级：`state=ready/partial/empty` + `notes` 说明缺什么，缺值一律 `null` → 「—」 | 全站 | 接口 | ✅ |
| 匿名收藏 / 关注（沿用 M1 localStorage） | 页头 | 本地 | ✅ |

---

## 2. 新增数据层（`packages/db`，迁移 `0005`）

`repo_deps`、`dependents_count`、`package_metrics`、`advisories`、`repo_advisories`、`contributors`、`contributor_stats`、`runbooks`、`release_summaries`、`analysis_artifacts`。

- 每张表只存「采集/规则/AI 真实产出」；取不到就是没有行，读取层返回 `null`，不写 0。
- `analysis_artifacts.kind` 是开放集合（summary / positioning / tech_stack / modules / flow / key_files），按 `(repoId, commitSha, kind, version)` 版本化，analyze 完成整体替换。
- 读契约在 `packages/shared/src/dossier.ts`：`TabEnvelope<T>` + 七个 Tab 的数据形状 + `TAB_META`；前端与服务端共用，避免两处漂移。

---

## 3. 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/v1/repos/:owner/:repo` | 增量补 `contributorsCount`、`usage:{dependents,downloads}`、`runbookRating`；原有字段语义未变 |
| GET | `/v1/repos/:owner/:repo/tabs/:tab` | `tab ∈ overview\|arch\|run\|timeline\|eco\|docs\|learn`；非法 400（附合法值），未收录 404 |

状态判定：主信息块齐全 = `ready`；有缺项 = `partial`（`notes` 逐条写缺什么）；全无 = `empty` + `data:null`。`asOf` 取该 Tab 数据里最新时间。

---

## 4. 采集（M2 新增 4 个真实 handler）

| 任务 | 数据源 | 落点 | 无数据语义 |
| --- | --- | --- | --- |
| `contributors` | GitHub REST `/contributors?per_page=100&anon=1`（复用身份/配额/ETag） | `contributors` + 周窗口 `contributor_stats`（bus factor = 累计 commit 达到 50% 所需人数） | 空仓库不多写；分页截断标 `partial`，`total_contributors` 留 `null` |
| `dependents` | ecosyste.ms `repos.ecosyste.ms/api/v1/usage/{eco}/{pkg}`（计划里的 `dependents_count` 路由实测 404） | `dependents_count`（source + CC BY-SA 4.0 许可说明） | 404/无数据 → `skipped`，不写 0 |
| `pkg-downloads` | npm `downloads/point/last-month` + pypistats `recent` | `package_metrics`（30 日下载量 + raw） | 包坐标推断不出或归属校验失败 → `skipped` |
| `advisories` | GitHub Global Advisories `/advisories?ecosystem=&affects=` | `advisories` + `repo_advisories`（精确版本区间求交）+ `repo_events(advisory)` | 无法判定 → `status=unknown, affected=false`，不猜 |

`most_used` 榜接线：`loadBoardData` 读 `dependents_count`（同仓取最新 `fetchedAt`）与 `package_metrics`（同仓取最大 `downloads30d`）；**仍要求 ≥2 个可用代理指标**才进榜，没有放宽到 1 个；`references` 无可靠源保持 `null`。

---

## 5. 验证记录

| 项 | 结果 |
| --- | --- |
| 全仓构建（dist 全删后重建） | ✅ `pnpm -r --if-present build` 退出 0 |
| 全仓 typecheck | ✅ 退出 0 |
| 全仓测试 | ✅ shared 36 / db 1 / rankings 8 / collector 74 / api 86 / web 63，其余 worker 包全绿，退出 0 |
| 契约回归 `verify_tabs.py`（真实 demo API） | ✅ 4 个 demo 仓 × 7 Tab 全过：state/asOf/notes 合法；empty 必 `data:null`；arch 图无悬空边；docs 译文全 `null` 且 note 提到 M3；非法 tab 400、未收录 404 |
| 浏览器 7 Tab（生产构建） | ✅ 逐 Tab 零控制台错误；架构图 5 节点 / 4 连线全部来自 IR |
| 测验交互 | ✅ 选项 → 「答对」+ `file:line` 证据，不请求后端 |
| 降级（API 停止 / 未收录仓库 / partial 仓） | ✅ 「接口未连接」「仓库未收录」错误卡；partial 显示缺项说明，不回落演示数据 |
| 页头时间 | ✅ 详情接口不返回 `asOf` 时回落到 `metrics_daily` 最后一天（真实数据日期），不显示「—」也不编造时间 |

本轮顺带修掉的三个真实缺陷：

1. **CI 全新环境构建失败**：`apps/web` 运行时 import `@gitatlas/shared` 却没声明依赖，pnpm 并行构建时 Turbopack 找不到模块 → 已在 `package.json` 声明，拓扑排序生效。
2. **SVG 水合不一致（React #418）**：`<title>` 被 React 19 当作文档元数据提升到 `<head>`，服务端不在原位输出 → 改用 SVG `<desc>`。
3. **页签栏竖向滚动条**：`overflow-x:auto` 联动 `overflow-y:auto`，1px 边框差触发多余滚动条 → 页签与表格容器显式 `overflow-y:hidden`。

---

## 6. 已知边界（刻意保留）

1. **analyzer Python → TS 重写**：M2 验收门之一，属于独立工程（100 仓 IR diff 一致率 ≥90% 的迁移门禁），留 M2.2 单独做，先固定契约与数据，避免返工。
2. **沙箱执行验证（E2B）**：运行 Tab 现在支持 A–D 评级与 `static/verified` 两种依据；真实沙箱跑通验证排 M2.2，因此 `RunVerify.status=timeout` 目前不会产出。
3. **`ArchData.cycles` 无入库通道**：analyzer 只在 IR 内算 Tarjan SCC；接口返回 `[]` + `notes` 说明，不谎报「无循环」。
4. **测验选项不在 `ChapterDocSchema`**：`QuizQuestion` 需要 `options[]` + `answer` 下标，而 schema 只有 `question/answerEvidence`；seed 在 jsonb 多存两个键，读取层丢弃缺选项的题（不编造选项）。建议 M3 收进 schema。
5. **`translatedRatio` 为 `null`**：M2 无译文行，没有可靠分母，不用 0 冒充。
6. **`references` 指标仍为 `null`**：没有可靠「被引用」源；`most_used` 只靠 dependents + downloads 两个代理指标。
7. **contributors 的 first/last commit 时间**与由此得到的 `active90d` 需 GraphQL 才能补齐；当前 REST 只给 commit 计数。
8. **semver 区间只支持 `>= > <= < =` 与逗号合取**：`^`/`~`/`||`/通配一律判 `unknown`（宁可不说，也不误报 affected）。
9. **翻译、仓库问答、站内通知**按计划属于 M3，文档 Tab 已禁用译文/双语两态并写明「中文翻译在 M3 提供」。

---

## 7. 下一步（M2.2 / M3）

- M2.2：analyzer TS 重写 + 迁移门禁；沙箱验证；`manifest-deps` 接上（advisories 依赖它才有完整依赖清单）。
- M3：translator 三态、rag-worker 问答（引用校验）、站内通知、GitHub OAuth。
