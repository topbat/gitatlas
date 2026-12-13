# M2.2 + M3 交付状态：分析器 TS 化 / 翻译与验证落库 / 账号与通知

- 日期：2026-12-13
- 范围：`PRODUCT-PLAN-v2.md` §12 的 M2.2（analyzer TS 重写、manifest-deps、沙箱前置）与 M3（翻译、问答、站内通知、GitHub OAuth）
- 结论：M2.2 的静态分析链路与 M3 的账号/通知/问答主链路已完成并通过验证；真实沙箱执行（E2B）、邮件/RSS、会话滑动续期留待后续。

---

## 1. 这一版新增什么

| 能力 | 入口 | 数据来源 | 状态 |
| --- | --- | --- | --- |
| 静态分析器 TS 版（模块划分 / 依赖边 / 分层 / 环 / 调用链 / 关键文件 / 技术栈 / 三种图 IR） | `packages/analyzer` + `analyze` 采集任务 | 本地 checkout（`GITATLAS_REPO_CACHE`）或按需 `git clone` | ✅ |
| Python ↔ TS 迁移门禁 | `packages/analyzer/scripts/parity.mjs` | 两侧分别跑同一仓库，按 `parityScore` 比对 | ✅ 27 图对比 1.0000 |
| 依赖清单真实采集 | `manifest-deps` 任务 | GitHub contents / trees：npm、pyproject、Cargo、go.mod、requirements | ✅ |
| 翻译落库（增量 + 术语 + 代码零改动） | `services/translator/src/store.ts` | `doc_blocks` / `translations` / `terms` | ✅ 管线，demo 无译文数据 |
| 运行验证落库 | `services/runbook-worker/src/verify-store.ts` | `runbook_verifications` | ✅ 落库，沙箱未跑 |
| GitHub OAuth 登录 | `/v1/auth/github/start`、`/callback` | `users` / `sessions` | ✅（未配置时明确 503） |
| 站内通知 | `/notifications`、`/v1/me/notifications` | `subscriptions` + `repo_events` → `notifications` | ✅ |
| 仓库问答 | 深读页概览底部「问这个仓库」 | `/v1/repos/:id/ask` + `citation_checks` | ✅ |
| 关注 → 服务端订阅 | 关注按钮（本机 + best-effort 同步） | `subscriptions` | ✅ |

---

## 2. 分析器迁移（M2.2）

`packages/analyzer`（`@gitatlas/analyzer`）只导出 `analyzeRepository(input): Promise<AnalyzerResult>`，形状由 `packages/shared/src/analyzer.ts` 冻结（与 Python 版共用同一份判定口径）。

**适配器能力矩阵**

| 语言 | 解析方式 | 置信度 | 说明 |
| --- | --- | --- | --- |
| TypeScript / JavaScript | TypeScript Compiler API（完整 AST） | 高 | 支持相对路径与 `index`/扩展名补全 |
| Python | 确定性正则（import / from import） | 中 | `warnings` 明示 `regex-only adapter: python` |
| Go / Rust / Ruby | 确定性正则 | 中 | 同上；不解析宏/条件编译 |
| 其他 | 仅文件与 LOC 统计 | 低 | 不产生依赖边 |

**迁移门禁**：`node packages/analyzer/scripts/parity.mjs` 对 11 棵真实源码树（fixtures + `apps/api/src`、`apps/web/src`、`packages/*/src`、`services/*/src`）各跑 3 种图型，实测 **27 次对比全部 1.0000**，汇总 ≥ `ANALYZER_PARITY_MIN=0.9`。无 Python 时打印 `PARITY_SKIPPED` 并退出 0（CI 不假装通过，也不因环境缺 Python 变红）。

**`analyze` 采集任务**：优先读 `GITATLAS_REPO_CACHE/<owner>__<name>`；缺失则 `git clone --depth 1 --filter=blob:none`（可用 `GITHUB_TOKEN`）。写入 6 类 `analysis_artifacts`（`tech_stack/modules/flow/key_files/cycles/metrics`，版本递增）与 3 张 `diagram_ir`（原地 upsert）。**不写 `summary` / `positioning`**（LLM 产物），clone 失败返回 `skipped` 且零写入。

---

## 3. 翻译与验证落库

**翻译**（`services/translator/src/store.ts`）

- `collectDocBlocks` 切块：标题、段落、列表项、引用块；**跳过**代码块、HTML、表格、链接定义、分隔线（不占 `blockIndex`）。
- `blockHash` = 规范化文本（CRLF→LF、去行尾空白）的 sha256；同输入结果完全确定。
- `translateRepo` 按 `blockHash` 复用已 `ok` 的译文，二次执行 `calls=0`；`doc_blocks` 以 `(repoId,path,commitSha,blockIndex)` upsert 并清理多余旧块；空 README 不写库。
- 质量门禁：`codeIntact=false` 的块强制 `status=partial`；返回 `codeIntactRate` 与 `termViolationRate`；术语支持 `machine → reviewed → locked` 升级。

**运行验证**（`services/runbook-worker/src/verify-store.ts`）

- 按 `(repoId, commitSha)` upsert，幂等；`steps` 归一化为 `{order,title,status,durationMs,output}`。
- 不伪造 `pass/fail/timeout` 或退出码：`status` 保留沙箱原文，缺失耗时写 `null`。

**manifest-deps**

- 生态矩阵：npm（prod/dev/optional/peer、pnpm workspace 子包）、pyproject（PEP 621 / optional / dependency-groups / Poetry）、Cargo（dependencies/dev/build/optional/子表）、go.mod（require 块与单行）、requirements.txt。
- 幂等：快照式（同一 repo 的依赖整体替换；唯一键是 `repoId+ecosystem+name+depKind`，表里**没有 tree_sha 列**，本次 tree sha 记在任务 `details`）。无 manifest / 解析失败返回 `skipped` 且不动旧行；304 复用缓存；`encoding=none` 的大文件报错而不是当零依赖。

---

## 4. 账号与通知

**会话**：`users.id` 用 GitHub 稳定数字 id；`sessions` 只存 `sha256(token)`；cookie `HttpOnly; SameSite=Lax`，HTTPS 下加 `Secure`，30 天。未配置 `GITHUB_CLIENT_ID/SECRET` 时 `authEnabled=false`，登录入口返回 503，前端**完全不渲染**登录按钮。

**身份解析顺序**：有效会话 cookie →（仅当 OAuth 未开启、且形状合法 `^[A-Za-z0-9_-]{1,64}$`）`x-user-id` → `anonymous`。**开启 OAuth 后忽略 `x-user-id`**，杜绝 header 冒充他人身份（有回归测试）。

**通知**：`GET /v1/me/notifications` 读取时按订阅做一次幂等扇出（`(userId,eventId)` 唯一 + `onConflictDoNothing`），重复读取不会产生重复通知；`unread` 不受分页影响；空态 `notes` 区分「没有订阅 / 有订阅但无事件 / 本页为空但有历史」。`POST /v1/me/notifications/read` 支持 `ids[]` 或 `all`，且只作用于当前 userId。

**关注按钮**：本机 localStorage 仍是 UI 事实来源（离线可用），同时 best-effort 同步 `/api/subscriptions` → `/v1/repos/:id/subscribe`；请求在会话内串行化，避免快速「取消→关注」乱序。`/watch` 页移除也会同步退订。

---

## 5. 问答

- 响应契约见 `packages/shared/src/qa.ts`：`answer / citations[] / confidence / degraded / attempts / citationStats / queryId`。
- 每次成功回答把逐条引用写入 `citation_checks`（`artifactKind=answer`，`artifactId=queryId`）；降级响应返回完整契约（`citations: []`、`citationStats` 全 0），**不写伪造台账**。
- UI：概览底部「问这个仓库」，答案固定带「AI 生成 · 可能出错」，`degraded` 显示「未证实 / 降级」，引用统计如「引用 1 条：1 条核实」，引用链接到 GitHub blob 行号。

---

## 6. Web 新增

| 路由 | 说明 |
| --- | --- |
| `/notifications` | 通知中心：按天分组（只写真实日期，首组标「最新」）、类型徽标、全部已读、空态按后端 notes 分类 |
| `/api/me/[...path]` | 通知列表 / 已读的同源代理（精确路径白名单） |
| `/api/auth/[...path]` | OAuth status / logout / start / callback 代理，**逐条透传 Set-Cookie 与 302** |
| `/api/ask` | 问答同源入口（fullName → repoId → `/v1/repos/:id/ask`） |
| `/api/subscriptions` | 关注按钮的服务端订阅（POST / DELETE） |
| 深读页概览 | 新增问答面板；文档 Tab 无译文时文案改为「该仓库暂无中文译文（翻译任务尚未运行）」 |

---

## 7. 验证记录

| 项 | 结果 |
| --- | --- |
| 全仓构建（删空 dist 重建） | ✅ `pnpm -r --if-present build` 退出 0 |
| 全仓 typecheck | ✅ 退出 0 |
| 全仓测试 | ✅ 461 通过：shared 55 / web 80 / analyzer 14 / db 1 / coach 4 / ai-gateway 4 / diagram-builder 20 / diff 4 / deepdive 5 / rag 7 / runbook 18 / rankings 8 / translator 31 / collector 97 / api 113 |
| 分析器 parity | ✅ 11 棵源码树 × 3 图型 = 27 次对比，全部 1.0000 |
| 7 Tab 契约回归 `verify_tabs.py` | ✅ 4 个 demo 仓 × 7 Tab 全过 |
| M3 契约回归 `verify_m3.py` | ✅ 25/25：auth 未配置时 `authEnabled=false`、通知幂等与已读一致、问答契约与降级 |
| 浏览器验收（生产构建） | ✅ `/notifications` 10 条真实事件、零控制台错误；问答提交返回引用 `scheduler.py:1-26`；关注按钮点击后服务端订阅表同步；趋势/架构/方法论零控制台错误 |

**集成时抓到并修掉的问题**

1. **通知日期标签错位**：原实现以响应 `asOf` 当「今天」，昨天的事件被标成「今天 · 12-12」。改为只写真实日期并给首组标「最新」。
2. **身份穿越**：OAuth 开启后仍接受 `x-user-id`，可冒充他人 userId。改为仅在 OAuth 未开启时接受，并校验形状。
3. **关注与通知断开**：关注按钮只写 localStorage，服务端 `subscriptions` 收不到，通知永远不会来。补 BFF 订阅代理并 best-effort 同步（含串行化）。
4. **deepdive-worker 测试被默认 5s 超时误杀**：PGlite 建库 + 7 章持久化本机约 20s，补 60s 配置。
5. 合并冲突（`tasks.ts` / `skeleton.ts` / `vitest.config.ts` / `mkdocs.yml`）按「两个 handler 都保留、骨架只剩 2 个任务」解决。
6. **`lastRun` 不确定（CI 抓到的真 bug）**：`DISTINCT ON (task)` 只按 `startedAt DESC` 排序，同一毫秒入库的多次运行顺序由查询计划决定，CI 上「最近一次运行」随机变成 `failed`。补 `id DESC` 兜底并加同毫秒回归用例。
7. **文案还停留在「等 M3」**：文档 Tab 的 note 无条件写「translations 无行，等 M3 翻译流水线接入」——既过期，又在有译文时撒谎。改为按实际译出块数陈述（`n/m 块` 或「缺译文的块只显示原文」），测试断言文案不再出现 M3、也不暗示有译文。

---

## 8. 已知边界（刻意保留）

1. **真实沙箱执行（E2B）未跑**：`runbook_verifications` 已有落库通道与 A–D 评级，但 `status=timeout` 等真实结果需等沙箱接入；运行 Tab 仍按 `ratingBasis=static` 标注。
2. **Python / Go / Rust / Ruby 为 regex 适配器**：与 Python 版同源降级，`warnings` 明示；置信度 0.6，不解析宏与条件编译。
3. **路径别名未解析**：`@/lib/*`、`~/` 等 alias 在两侧都算 unresolved（`apps/web/src` 的 module_dep 因此只有目录级节点）。解析 alias 需要读 tsconfig paths，留待后续。
4. **AI 摘要 / 定位仍由 seed 提供**：`runDeepDive` 写 `deep_dive_reports` / `deep_dive_chapters`，但未回写 `analysis_artifacts.summary|positioning`；真实链路要等 analyze → deepdive 的编排任务。
5. **翻译没有端到端产物**：管线与持久化已测通，但 demo 未运行翻译任务，文档 Tab 仍只有原文；`translatedRatio` 保持 `null`。
6. **会话不滑动续期**：固定 30 天，过期需重新登录。
7. **匿名 → 登录的通知不合并**：`merge-anonymous` 只迁订阅/收藏/笔记，通知按 `(userId,eventId)` 属于匿名身份。
8. **manifest 历史不留档**：`repo_deps` 是当前快照（无 `tree_sha` 列），升级后旧依赖不保留；`details` 里记录本次 tree sha。
9. **requirements extras / Cargo target 依赖不展开**；`references` 指标仍为 `null`（无可靠源）。
10. **邮件 / RSS 渠道未做**（决策 §13-2 明确 M3 只做站内）。

---

## 9. 下一步

- 编排 `analyze → deepdive → translate` 的仓库级流水线（Tier A 预生成），把 AI 摘要、译文真正写进 `analysis_artifacts` / `translations`。
- 接入 E2B 沙箱，让 `runbook_verifications.steps` 出现 `pass/fail/timeout` 的真实结果。
- 会话滑动续期与 GitHub `/user/emails` 兜底；匿名数据的一键合并扩展到通知。
