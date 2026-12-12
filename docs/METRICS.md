# GitAtlas（码图志）指标与榜单口径

> 所有指标必须可解释、可复现、可追溯。前端每个数字都应能点开看到：**定义、公式、数据来源、时间窗口、置信度**。

---

## 1. 数据基础

### 1.1 数据层级

| 层 | 内容 | 更新频率 | 存储 |
| --- | --- | --- | --- |
| L0 原始事件 | **GitHub App 轮询 + REST/GraphQL 为主**；GH Archive / OpenDigger 仅历史回填与发现 | 实时 / 每小时 | ClickHouse |
| L1 仓库快照 | stars/forks/watchers/issues/PR/contributors 等 | 每日 | Postgres + ClickHouse |
| L2 明细事实 | release、commit、贡献者、依赖、下载量 | 15 分钟–每日 | Postgres |
| L3 派生指标 | 增长、健康、使用度、可学习性、榜单分 | 每小时/每日 | Postgres 物化表 |
| L4 AI 产物 | 架构摘要、文件导读、diff 摘要、embedding | 按需/每周 | Postgres + 向量库 |

### 1.2 关键事实

- **GitHub 没有官方 Trending API**，Trending 页需自建口径。
- **star 历史可精确回填**：2026-09 上线的 `GET /repos/{o}/{r}/stargazers/history` 直接返回周聚合 + 每日 7 天增量，匿名可用；每页 30 周、最多 100 页，成本与 star 数无关。GH Archive 的 `WatchEvent` 作为交叉校验与身份级去噪。
- **star 名单 API 自 2026-07 起仅 repo admin 可见**，身份级刷星检测只能用 GH Archive 离线分析。
- **dependents 数没有官方 API**，可用 ecosyste.ms `dependents_count`（注意 CC BY-SA）、deps.dev 或网页间接获取。
- **traffic（views/clones）只对自有仓库可见**，第三方仓库拿不到，不做相关榜单。
- **Search API 最多 1000 条结果**，且 repo 排序没有 `created`；新项目发现必须按「天 × star 区间 × 语言」切片。
- 所有"使用人数"都是**代理指标**，必须标注口径，不能宣称是真实用户数。
- 所有时序表带 `metric_version` 与 `source`；PyPI 下载口径在 2026-08-24 断裂，UI 必须标注断点，不能直接算同比。

---

## 2. 基础指标

| 指标 | 字段 | 来源 | 说明 |
| --- | --- | --- | --- |
| Stars | `stargazers_count` | REST/GraphQL | 累计 star |
| Forks | `forks_count` | REST | 累计 fork |
| Watchers | `subscribers_count` | GraphQL | 真正订阅数（REST 的 watchers 实为 star） |
| Open Issues | `open_issues_count` | REST | 含 PR，需拆分 |
| Contributors | GraphQL `mentionableUsers`/`contributors` | GraphQL | 分页成本高，按周缓存 |
| Commits (52w) | GraphQL `history` 或 git log | GraphQL/git | 采样估算 |
| Releases | `/releases` | REST | 含 prerelease 标记 |
| License | `license.spdx_id` | REST | 缺失记为 `NOASSERTION` |
| Languages | `/languages` | REST | 字节占比 |
| Topics | `topics` | REST | 需 `mercy-preview` 时代已过，现直接返回 |
| Created/Pushed | `created_at`/`pushed_at` | REST | 年龄与活跃判断 |
| Archived | `archived` | REST | 归档项目不进主榜 |

---

## 3. 增长指标

### 3.1 定义

设仓库在日期 `t` 的 star 数为 `S(t)`，窗口 `n` 天：

```
绝对增长      ΔS_n   = S(t) - S(t-n)
日均速度      v_n    = ΔS_n / n
相对增长率    g_n    = ΔS_n / max(S(t-n), S_floor)
加速度        a_n    = v_7(t) - v_7(t-7)
```

- `S_floor`：分母下限，默认 **100**，避免小基数项目相对增长率爆炸。
- 所有增长率同时展示**绝对值**，防止"1→10 star = 900%"误导。

### 3.2 排名用收缩增长率（核心）

直接用 `g_n` 会被小项目与刷 star 污染。排名使用**贝叶斯收缩 + 对数压缩**：

```
shrunk_growth = ΔS_n / (S(t-n) + k)^α
```

推荐参数：`k = 500`，`α = 0.6`。含义：同等增量下，大项目不会被过度惩罚，小项目也不会因分母小而霸榜。

再叠加**可信度系数** `C ∈ [0,1]`（见 3.4）：

```
rank_score_growth = shrunk_growth × C
```

### 3.3 分位数标准化

为消除语言/规模偏差，最终分数转为**同 cohort 内的百分位**：

- cohort = 主语言 × star 桶（`<1k`, `1k–10k`, `10k–50k`, `>50k`）
- 输出 `0–100` 的 `growth_percentile`，用于榜单排序与展示。

### 3.4 防刷与可信度

| 信号 | 检测方法 | 惩罚 |
| --- | --- | --- |
| star 突发 | 小时级/日级 star 增量 > 历史 P99 的 5 倍 | 降权 / 标记 |
| 可疑账号（历史窗口） | GH Archive / OpenDigger `WatchEvent.actor` 中账号年龄 < 30 天占比（**2026-07 后名单接口仅 admin 可见，无法实时抽样**） | 按比例扣减 |
| 空心账号（历史窗口） | 历史 actor 中无头像/无 repo/无 follower 占比 | 扣减 |
| 增长曲线形态 | `stargazers/history` 单日尖峰、长期零增长后突变、与 release 无关联 | 降权 + 人工复核 |
| star/fork 失衡 | star 很高但 fork/issue/PR 极低 | 降权 |
| 增长曲线阶跃 | 单日增长 > 总 star 30% 且无 release 事件 | 人工复核 |
| 互刷团伙 | 历史事件中同一批账号 star 多个相同仓库 | 图分析，整批剔除 |

```
C = clamp(1 - Σ penalty_i, 0.2, 1)
```

榜单页对 `C < 0.6` 的项目显示"数据可信度低"标识；`C < 0.4` 不进主榜。

---

## 4. 使用度指标（Most Used）

没有真实"用户数"，使用**加权代理指标**：

| 代理指标 | 权重 | 来源 | 备注 |
| --- | --- | --- | --- |
| 包下载量（月） | 30% | npm / PyPI / crates.io / NuGet / Maven | 按包名映射到 repo |
| Dependents 数 | 25% | Libraries.io / deps.dev / ecosyste.ms | 无官方 API |
| Docker pulls | 10% | Docker Hub | 仅容器项目 |
| 贡献者活跃数（90d） | 15% | GitHub | 去重 commit 作者 |
| Issue/PR 活跃度（90d） | 10% | GitHub API / 自建事件流 | 反映真实使用 |
| Fork 活跃度 | 10% | GitHub | fork 后有 push 的比例（抽样） |

**归一化**：每项取 `log1p` 后在同 cohort 内做百分位，再按权重求和：

```
usage_score = Σ w_i × percentile(log1p(x_i))
```

输出 `0–100`，并展示各项原始值与来源。缺失项按剩余权重重新归一，同时降低置信度。

---

## 5. 健康度指标（Health）

面向"这个项目还值得投入吗"。

| 维度 | 指标 | 权重 | 计算 |
| --- | --- | --- | --- |
| 活跃度 | 近 90 天 commit 周数占比 | 20% | 有提交的周 / 13 |
| 维护响应 | issue 首次响应中位时长 | 15% | 近 90 天，取中位数 |
| 合并效率 | PR 合并中位时长 | 15% | 近 90 天 |
| 发布节奏 | 近 12 月 release 数 | 10% | 稳定发布加分 |
| 贡献者健康 | bus factor | 15% | 1 - Top1 贡献者 commit 占比 |
| 积压 | stale issue 占比（>180 天无活动） | 10% | 越低越好 |
| 安全 | 已知漏洞/安全公告 | 10% | OSV / GitHub Advisory |
| 社区 | 讨论/issue 参与人数 | 5% | 去重参与者 |

- 每项先在同 cohort 内转百分位，再加权 → `health_score 0–100`。
- 归档项目直接 `health = 0` 并打标。
- 单人项目不直接判低分，但展示"bus factor = 1"风险提示。

---

## 6. 可学习性指标（Learnability）

这是 GitAtlas 的差异化指标，回答"**适不适合拿来学**"。

### 6.1 七维评分（不要单一总分）

| 维度 | 权重 | 可计算信号 |
| --- | --- | --- |
| **文档** | 22% | README 是否有安装/用法/配置/贡献分节；`docs/` 规模；`ARCHITECTURE.md`/ADR/架构图；docstring 覆盖率；链接有效性 |
| **测试** | 18% | 测试文件密度；测试框架；CI 是否真跑测试；覆盖率配置；OpenSSF Scorecard（CI-Tests/SAST） |
| **结构** | 18% | 入口唯一性；顶层目录语义；模块数/文件数比；循环依赖数；God file；fan-in/fan-out |
| **贡献友好** | 12% | CONTRIBUTING / CODE_OF_CONDUCT / SECURITY / devcontainer / pre-commit / issue 模板 |
| **活跃度** | 10% | 近 90 天 commit/release；过低=死，过高=难跟（用倒 U 型映射） |
| **Agent 友好** | 10% | `AGENTS.md` / `CLAUDE.md` / `skills/` / 一键测试命令（2026 新信号） |
| **规模适配** | 10% | LOC 落在 5k–80k 最优；超大可切"学习切片"（Slice 分） |

- `Learnability = 100 × (0.22 Docs + 0.18 Tests + 0.18 Structure + 0.12 Contrib + 0.10 Churn + 0.10 AgentReady + 0.10 SizeFit)`
- **同时输出 Overall 与 Slice**：巨型 repo 整体分低，但 `vllm/core/` 这类切片分可能极高。
- **语言内百分位归一**：Python 注释率天然高于 Go，绝对分不可比。展示"在同类 Python 后端项目中处于前 20%"。
- **可运行性单独提级**：即使文档一般，只要"3 步跑起来 + 5 分钟出首页"，学习价值就高于"文档漂亮但跑不起来"。这是相对 DeepWiki 类产品的核心差异。
- **反面标注**：模型卡式 repo（只有推理脚本）、营销式 repo（无源码）、巨型单包（必须切片）、已归档/停滞，必须在 UI 显式标注，不能计入"A 级学习样本"。
- 输出 `learnability_score 0–100` + 雷达图 + **一句话结论** + **三层学习地图**（5 分钟地图 / 30 分钟主链路 / 扩展练习）。

### 6.2 置信度

每个结论必须带 evidence（`file:line`）与 confidence：

```
显式 manifest 0.95–1.0 → lockfile 0.9 → 配置文件名 0.8
→ 依赖传递 0.6 → 代码模式 0.5 → LLM 推断 ≤0.4（标注"推测"）
```

UI 上"确定/推测"必须可区分；LLM 推断不能作为技术栈或架构的主标签。

### 6.3 运行可执行度（独立展示）

| 等级 | 含义 |
| --- | --- |
| **A** | 一键/三步内跑起来，已通过 HTTP 探活 + 截图验证（含 commit hash 与时间） |
| **B** | 可跑起来，但需手动配置（密钥/外部服务/种子数据） |
| **C** | 静态可识别，未验证或部分步骤失败 |
| **D** | 识别失败，或依赖私有服务/GPU/特殊硬件 |

失败必须给出原因分类：缺系统库、运行时版本、私有 registry、monorepo 子包、需要 GPU、需要 Docker socket、需要 license key。

---

## 7. 榜单口径

| 榜单 | 公式/规则 | 过滤 |
| --- | --- | --- |
| **Trending（今日/本周）** | `0.5×growth_percentile + 0.2×commit_activity + 0.15×release_activity + 0.15×community_activity` | 排除归档、`C<0.4`、创建 < 7 天 |
| **Fastest Growing** | `rank_score_growth`（30 天窗口） | star ≥ 500，排除 `C<0.5` |
| **Most Used** | `usage_score` | 至少 2 个代理指标可用 |
| **New & Noteworthy** | `0.4×growth + 0.3×learnability + 0.3×health` | 创建 ≤ 180 天，star ≥ 100 |
| **Most Active** | commit + PR + issue + release 的 90 天加权 | 排除归档 |
| **Hidden Gems** | `0.6×learnability + 0.4×health` | star 100–5000，`C≥0.7`，无商业推广痕迹 |
| **AI Radar** | 重点组织的新 repo / release / 模型发布 | 组织白名单 |
| **Topic 榜** | 同榜单公式 + topic 过滤 | topic 至少 3 个项目 |

所有榜单：
- 每小时重算，展示 `as_of` 时间。
- 同一仓库最多出现在 3 个主榜，避免刷屏。
- 提供"为什么上榜"解释（贡献最大的 2 个因子）。

---

## 8. 趋势与对比

- **排名变化**：记录每日榜单快照，展示 `↑3 / ↓5 / NEW`。
- **增长曲线**：日/周/月三档，支持对数坐标。
- **异常标注**：release、模型发布、Hacker News 爆火等事件打在时间轴上。
- **对比视图**：2–4 个项目，统一时间窗口，指标对齐；AI 生成"选型建议"并注明依据。

---

## 9. 置信度与数据质量

每个仓库计算 `data_confidence`：

```
confidence = 0.4×指标完整度 + 0.3×快照连续性 + 0.3×可信度C
```

- 展示为"高/中/低"，低置信度时隐藏精确排名，显示区间。
- 数据缺口（如无 dependents）不臆造，显示 `—` 并说明原因。
- 所有 AI 生成结论标注模型、时间与引用。

---

## 10. 反指标（必须避免）

1. 只用 star 绝对值排序 → 老项目永远霸榜。
2. 只用相对增长率 → 小项目/刷星霸榜。
3. 把 star 当用户数 → 误导。
4. 用 fork 数当使用度 → fork 多为收藏行为。
5. 隐藏数据时间与口径 → 失去信任。
6. AI 无引用地回答指标问题 → 幻觉。
