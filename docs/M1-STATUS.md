# M1 交付状态：趋势发现 + 采集闭环

- 日期：2026-12-13
- 范围：`PRODUCT-PLAN-v2.md` §12 的 M1（趋势发现 + 采集闭环）
- 结论：M1 主干已完成并通过验证；剩下 3 项属于 M1 尾巴（见 §6），不影响 M2 开工

---

## 1. 这一版能做什么

| 能力 | 入口 | 数据来源 | 状态 |
| --- | --- | --- | --- |
| 浏览 6 类榜单（今日热门 / 7 日热门 / 增长最快 30d / 使用最广 / 新项目 / 最活跃） | `/trending/:board` | `GET /v1/rankings` | ✅ |
| 语言 / 分类筛选、仅看高可信（C ≥ 0.8） | 同上，写进 URL 可分享 | 同上 | ✅ |
| 每条目「为什么上榜」：贡献最大的 2 个因子 + 同类百分位 + 进入条件 + C 值构成 | 同上，行内展开 | 与排序分同源计算 | ✅ |
| 首页：增长 Top5 + 组织雷达 + 三入口 + 新上榜 | `/` | `/v1/rankings/:board/movers`、`/v1/meta` | ✅ |
| 指标口径页 | `/methodology` | 静态（逐榜公式） | ✅ |
| 采集可观测看板：14 任务 / 成功率 / 积压 / 配额水位 / 新鲜度 / 死信重放 | `/collect` | `/v1/ops/*` | ✅ |
| 关注 / 订阅清单（匿名，仅本机） | `/watch` | localStorage + `/api/repos` 代理 | ✅ |
| AI 用量台账（v1 遗留） | `/ops` | `/v1/ops/usage` | ✅ 保留 |
| 空结果 / 接口不可达时的诚实降级 | 全站 | — | ✅ 缺失一律「—」，不补 0 |

---

## 2. 采集闭环

**任务注册表**（唯一真源：`packages/shared/src/collect.ts`）14 项，与计划 §9.1 对齐：
`repo-snapshot`、`star-history`、`releases`、`commits-stats`、`issues-prs`、`contributors`、`manifest-deps`、`dependents`、`pkg-downloads`、`advisories`、`hf-models`、`rankings-recompute`、`metrics-rollup`、`analyze`。
每项带优先级（P0/P1/P2）、cron、超时、最大尝试、幂等键。

| 机制 | 实现 | 验证 |
| --- | --- | --- |
| 调度 | 有 `REDIS_URL` 用 BullMQ repeatable；没有则进程内定时兜底（同一套 handler） | `scheduler.test.ts` |
| 执行 | 超时 + 指数退避（含抖动）重试 + 7 类错误分类，每次执行写 `collection_runs` | `runner.test.ts` |
| 条件请求 | ETag 落 `github_etags`，304 记为 `etagHit` 且**不消耗配额** | `etag.test.ts` |
| 配额 | DB 账本按「UTC 日 × 时间窗」记账；≥85% 只跑 P0/P1，≥95% 停非 P0 | `quota.test.ts` |
| 死信 | 终态失败写 `dead_letters`（保留原始 payload）；重放用条件认领保证幂等，失败回滚认领 | `replay.test.ts` |
| 看板 | `/v1/ops/*` 七个端点，无样本返回 `null`、空表返回 `hint`、DB 故障 503 | `routes-collect.test.ts` |

**已写真实 handler 的 5 个任务**：`repo-snapshot`、`star-history`、`releases`、`commits-stats`、`issues-prs`。
其余 9 个是「明确 skipped + TODO」的骨架——依赖 M2 才建的表（dependents / downloads / contributors 生命周期等），**不写假数据**。

---

## 3. 榜单引擎

- 唯一契约：`packages/shared/src/ranking.ts` + `scores.ts`（服务端与前端共用）
- 排序分逐榜不同，**公式也逐榜不同**（`BOARD_META[board].formula`），API 原样返回，页面直接展示：
  - `trending_d1/d7`：`0.5×P(增长) + 0.2×P(commits) + 0.15×P(releases) + 0.15×P(community)`（百分位复合分，0–100）
  - `fastest`：`ΔS30 / (S(t-30)+500)^0.6 × C`
  - `most_used`：`Σ wᵢ×P(log1p(xᵢ))`，要求 ≥2 个代理指标
  - `new`：`0.4×P(growth) + 0.3×learnability + 0.3×health`
  - `active`：90 天 commit/PR/issue/release 加权
- 硬规则：不按绝对增量排序；展示百分比是裸增长率；维度缺失按剩余权重归一；`C` 缺失视为不可排名（不是 0.5）；`C < 0.4` 不进主榜
- 快照快路径：命中当日 `ranking_snapshots` 直接读落盘分（`x-rankings-source: snapshot`），未命中实时算（`live`）

---

## 4. 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/v1/rankings?board=&limit=&lang=&category=&minConfidence=` | 榜单；非法 board → 400 + `validBoards` |
| GET | `/v1/rankings/:board/movers?limit=` | 首页「今日增长最快」（按 ΔS7/7 日均值） |
| GET | `/v1/repos/:owner/:repo` | 仓库详情 + `series`(≤30) + `scores{health,learn}` + `releases`(≤5) + `why` |
| GET | `/v1/meta` | 真实计数（空库返回 0 / `snapshotsAsOf: null`） |
| GET | `/v1/ops/tasks` | 14 任务状态、24h/7d 成功率、积压、ETag 命中、配额、下次运行 |
| GET | `/v1/ops/tasks/:name/runs` | 单任务运行记录 |
| GET | `/v1/ops/dlq` | 死信（默认只返回未解决） |
| POST | `/v1/ops/dlq/:id/replay` | 幂等重放；已重放返回 409 |
| GET | `/v1/ops/freshness` | 四条链路 P50/P95（无样本为 `null` + `available:false`） |
| GET | `/v1/ops/quota` | 当日各窗口水位 |

前端不直连后端地址：`/api/ops/*` 是同源代理（白名单路径 + 重放一个写动作）。

---

## 5. 验证记录

| 项 | 结果 |
| --- | --- |
| `pnpm --filter @gitatlas/shared test` | 36 passed |
| `pnpm --filter @gitatlas/rankings test` | 4 passed |
| `pnpm --filter @gitatlas/api test` | 70 passed |
| `pnpm --filter @gitatlas/collector test` | 47 passed |
| `pnpm --filter @gitatlas/web test` | 40 passed |
| `pnpm -r --if-present test` | 13 个包全绿 |
| `pnpm -r --if-present typecheck` | 全绿 |
| `pnpm -r --if-present build` | 全绿（Next 16.5.1） |
| 端到端（PGlite seed + api:4100 + web:3200） | 6 个榜单、语言/分类/高可信筛选、空态、为什么上榜展开、采集看板、方法论、对比、搜索、仓库页均渲染正常，零控制台错误 |

端到端跑法（无需 Docker）：

```bash
pnpm -r --if-present build
pnpm --filter @gitatlas/api dev:demo          # PGlite 内存库 + seed，监听 :4100（PORT 可改）
API_BASE=http://127.0.0.1:4100 pnpm --filter @gitatlas/web exec next start -p 3200
```

---

## 6. 已知边界（按优先级）

1. **`most_used` 榜目前为空**：`dependents / downloads / references` 三个代理指标尚无采集源，榜为空是正确行为（页面写明原因）。接入后即出榜。
2. **每小时重算已接线（2026-12-13）**：`rankings-recompute` 逐榜 `loadBoardData → computeBoard → persistBoard` 写当日 `ranking_snapshots`（同一天重复跑幂等、淘汰行自动删除）；空榜写空且任务仍为 ok，单榜失败不拖垮其它榜、终态失败进 DLQ。快路径 `x-rankings-source: snapshot` 已由重算数据驱动。
3. **关注 / `/watch` 已可匿名使用（2026-12-13）**：localStorage 订阅（`gitatlas.watch.v1`）、仓库页「☆ 关注」、`/watch` 列表逐仓取数（健康 / 可学 / 可信度 / 7 日增量，缺则「—」）；**通知投递仍留给 M3**，跨设备同步需账号。详情端点暂不返回 `confidence` / `starsDelta7d`，页面按 30 日序列推算并标注来源。
4. **Dev 环境 HMR**：dev server 默认只信 `localhost`，用 `127.0.0.1` 打开会阻止 HMR 导致整页不 hydrate（现象：按钮点了没反应）。已在 `next.config.mjs` 加 `allowedDevOrigins`。
5. **collector 的 `issues-prs`** 只刷新 `repos.open_issues`，issue/PR 生命周期表留 M2；`commits-stats` 用 REST 近 7 天最多 5 页替代 GraphQL，超限标 `truncated` 而不写 0。
6. **`DbQuotaLedger`** 是单写者读改写；多实例部署要改成原子条件 UPDATE。
7. **重放端点**要求 collector 已构建（动态 import `@gitatlas/collector`）。

---

## 7. 下一步（M1 尾巴 → M2）

1. ✅ `rankings-recompute` 已接入 worker：每小时写 `ranking_snapshots`，快路径已生效（2026-12-13 完成）
2. `most_used` 三个代理指标落到采集任务（`dependents`、`pkg-downloads`）
3. ✅ `/watch`（匿名 + localStorage 关注）已上线（2026-12-13）；通知投递与跨设备同步随 M3
4. 进入 M2：深读页 7 Tab + P0 四图 + analyzer 迁移门禁
