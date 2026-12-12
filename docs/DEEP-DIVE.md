# GitAtlas（码图志）深读体系设计（Deep Dive）

- 版本：v0.1
- 日期：2026-12-12
- 状态：待评审
- 关联：`docs/AI.md`（模型路由与成本）、`docs/METRICS.md` §6（可学习性）、`docs/PRD.md` §4（功能地图 L 组）
- 定位：三层学习地图（5 分钟 / 30 分钟 / 扩展练习）回答「从哪读、读什么」；**深读是下一层教材**，回答「为什么这样设计」。目标深度：能讲清架构设计、技术方案、模块划分、抽象与原则、适用场景。只读不写，不涉及改代码。

---

## 1. 内容分类体系（7 类章节）

| ID | 章节 | 产出内容 | 主要信号源 |
| --- | --- | --- | --- |
| A1 | 架构总览 | C4 三视角：Context（外部依赖/用户）/ Container（进程、服务、存储）/ Component（模块），文字 + Mermaid 图规格 | 目录树、import 图、README/docs、manifest |
| A2 | 关键技术方案与权衡 | 从 ADR/commit/issue 反推「为什么这么设计、放弃了什么、替代方案是什么」；无 ADR 时标注「推断」 | ADR/RFC、commit message、PR 描述、代码注释 |
| A3 | 模块划分与边界 | 模块清单、职责一句话、依赖方向图、循环依赖、防腐层/端口-适配器识别（如 `adapters/`、`interface/`） | tree-sitter import 图、SCIP 符号、fan-in/out |
| A4 | 核心抽象与设计模式 | 抽象接口、注册表/插件机制、错误处理策略、并发模型；**每条必须带 file:line 证据**，fact/inference 分离 | SCIP 符号、模式规则库（先规则匹配再 LLM 确认） |
| A5 | 工程原则落地 | SOLID/DRY/关注点分离的**体现与违背点**（God file、循环依赖、重复实现）；违背点同样有价值，防止全说好话 | 目录度量、churn hotspot、lint/复杂度 |
| A6 | 适用/不适用场景 | 什么业务规模/团队适合抄；什么情况不要抄（如单机库别抄分布式架构） | 可学习性七维、依赖重量、部署形态 |
| A7 | 横向对比 | 同类项目差异（如 vllm vs sglang 调度器），复用项目对比证据包 | 主题/依赖聚类 + 两仓证据包 + pro |

> 巨型仓库不跑 A1 全仓版，只跑学习切片（Slice）的 A1–A7（对齐 PRD L9）。

**实施顺序**：V1 先做 A1/A3/A4（静态信号强、可校验）→ V1 后期 A2/A5 → V2 A6/A7 与 L3。

---

## 2. 生成流水线（按章节）

| 阶段 | 做法 | 模型 |
| --- | --- | --- |
| ① 静态画像 | tree-sitter import 图（L1 精度）、目录度量、git churn hotspot、SCIP（能构建才开）、入口点；**确定性结果不进 LLM** | 无 LLM |
| ② 选文件 | 入口 + PageRank top + hotspot top + 配置，≤120 个 | 无 LLM |
| ③ Map | 逐文件摘要（3k in / 200 out，复用架构报告缓存） | flash |
| ④ 分章 Reduce | A1/A3/A4：静态结果 + 摘要，flash 起步、失败升 pro；A2/A5/A7：权衡与判断类，**必须 pro** | flash / pro |
| ⑤ 定点取证 | 结论 → 混合检索（BM25+向量 RRF → rerank）取回代码段补证据 | flash |
| ⑥ 引用校验 | 行号在 chunk 内 + 文件在该 commit 存在 + 符号出现（复用 `validate_citation`）；失败重生成 ≤2 次 → 文件级引用 + 降置信度 | 无 LLM |
| ⑦ 人工抽审 | 新模板首月 100%，稳定后 A2/A5 抽 15%、其余 5%；不合格进 gold set 并回滚 prompt | 人 |

Prompt 遵循稳定 → 变化排列（系统提示 → 仓库概览 → 文件清单 → 章节上下文），前缀缓存命中率 >70%。

---

## 3. 结构化 Schema（模块化子文档）

报告 = 1 条主记录 + 7 个独立版本化章节文档（PG JSONB，键 `chapter_id + source_commit + content_hash`）：

```json
{
  "report_id": "dd_{repo_id}_{sha}",
  "tier": "A",
  "coverage": { "top_modules_total": 24, "covered": 21 },
  "chapters": [{
    "id": "A4_core_abstractions",
    "status": "final | partial | stale",
    "confidence": 0.82,
    "claims": [{
      "kind": "pattern | tradeoff | boundary | violation | scenario | comparison",
      "statement": "插件注册采用中心化注册表而非自动扫描",
      "evidence": [{
        "path": "src/core/plugin.ts",
        "lines": [142, 198],
        "symbol_path": "PluginManager.register",
        "commit_sha": "…"
      }],
      "fact_or_inference": "fact",
      "confidence": 0.9
    }],
    "figures": [{ "c4_level": "component", "format": "mermaid", "spec": "…" }],
    "quiz": [{ "question": "…", "answer_evidence": ["src/core/plugin.ts:142"] }],
    "model_usage": { "model": "deepseek-v4-pro", "cost_usd": 0.034 }
  }]
}
```

要点：

- `kind` 六类枚举让 UI 可按「模式 / 权衡 / 边界 / 违背 / 场景 / 对比」过滤渲染。
- `quiz` 每章 3 题，答案必须可从 `file:line` 证实（可证伪），答题结果计入学习进度（C3）。
- `figures` 输出图规格（IR）交给图表中心渲染（见 `docs/DIAGRAMS.md`），LLM 不直接产出最终图。

---

## 4. 深度分级

| 级 | 内容差异 | 单仓成本 | 触发条件 |
| --- | --- | --- | --- |
| L1 快读 | 现有架构报告（定位 / 抽象 / 数据流 / 阅读顺序） | ~$0.10 | Tier A 全量、B 轻量、C 按需（对齐 `docs/AI.md` §6.3） |
| L2 深读 | A1–A7 七章 + 每章测验题 + 覆盖率报告 | $0.15–0.8 | Tier A 全量；B 按需（访问/订阅触发）；C 仅用户触发、结果全局共享 |
| L3 专家级 | L2 + 演进史（release 时间轴回放、架构如何长成）+ 设计还原（反推历史 ADR）+ 维护者访谈位 | L2 + $0.3–0.6 | Tier A 前 500 + 用户投票申请 |

---

## 5. 成本估算（off-peak + 前缀缓存，±50% 误差）

以 15 万行仓为例：

| 步骤 | 估算 |
| --- | --- |
| Map 100 文件 | ≈ $0.057 |
| 5 章 flash reduce（30k in / 3k out） | ≈ $0.032 |
| 2 章 pro（A2/A7，40k in / 4k out） | ≈ $0.07 |
| 取证与重生成 | ≈ $0.05 |
| **合计** | **~$0.2/仓** |

5 万行降至 ~$0.15；50 万行选 150 文件 + 多轮取证，~$0.5–0.8（或切片后按单切片计）。**L2 区间：$0.15–0.8/仓**。

| Tier | 范围 | L2 策略 | 季度预算 |
| --- | --- | --- | --- |
| A | Top 5,000 | 全量 L2 + 10% L3，每季刷新 | ~$2.9k |
| B | 5k–50k | 默认 L1；L2 按需（按 20% 触发率） | ~$2.7k |
| C | 50k+ | 用户触发 + 结果共享缓存，预算硬上限 | ~$1.0k |

S+ 档（5 万仓）L2 总预算 ≈ **$7k/季**，超 80% 告警（对齐 `docs/AI.md` §10 预算机制）。

---

## 6. 增量更新（复用 learning_impact）

| 变更信号（`docs/AI.md` §7.3 白名单） | 失效章节 | 动作 |
| --- | --- | --- |
| 顶层目录重构 / 大量 rename | A1/A3/A4 | 全章重算 |
| 新增 / 删除模块 | A3、A1 Container 图 | 增量：只重算受影响章 |
| 公开 API 签名变更 | A4 相应 claim | 重算受影响抽象条目 |
| 依赖 / 构建重大变更 | A6 | 轻量复核（flash） |
| 普通文件改动 | 无章节失效 | **重锚定**：证据存 `symbol_path`，新 commit 用 tree-sitter 确定性重解析行号，不调 LLM |

关键设计：

- 失效判定看**证据 chunk 的 `content_hash`** 是否变化，而非文件 mtime。
- 重算任务进 BullMQ 低优先级队列，off-peak 执行。
- UI 对 stale 章节显示「内容基于 v某版本，已有更新」，与三层地图共享同一 `source_commit`。

---

## 7. 质量与验收

| 指标 | 目标 | 方法 |
| --- | --- | --- |
| 核心模块覆盖率 | Tier A ≥90%，B ≥80% | 深读引用模块 / PageRank top 模块 |
| 引用准确率 | ≥95%（抽 500 条） | 规则校验 + 人工抽检 |
| 盲测要点命中 | ≥85% | 开发者读 L2 后复述架构，对照 50 个人工参考答案（AI.md Gold Set） |
| 测验可证伪性 | 100% | 每章 3 题，答案必须可从 file:line 证实；用户答题正确率反哺内容质量分 |
| 违背点真实性 | A5 ≥3 条且静态度量可证实 | 防模型讨好，全正面报告判不合格 |
| 推断透明度 | confidence <0.5 一律标「推断」 | schema 强制 |

---

## 8. 与三层地图的衔接

| 关系 | 设计 |
| --- | --- |
| 地图 → 深读 | 30 分钟主链路每个节点挂深读锚链接（链路经过 `PluginManager` → 跳 A4 插件机制节）；扩展练习「改哪 3 个文件」→ 链 A3 边界 + A6 场景 |
| 深读 → 地图 | 每章头部放「回到 30 分钟主链路」入口，保持定位感 |
| 练习闭环 | 扩展练习完成后推送 A4 测验题，答题结果计入学习进度（C3） |
| 版本一致性 | 深读与地图共享 `source_commit`；任一侧 stale 时 UI 统一提示「内容基于 v某版本，已有更新」 |
