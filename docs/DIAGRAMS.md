# GitAtlas（码图志）图表中心设计（Diagram Hub）

- 版本：v0.1
- 日期：2026-12-12
- 状态：待评审
- 关联：`docs/PRD.md` §4.3 Learn（L1/L2/L5/L6/L7）、`docs/ARCHITECTURE.md` §10（前端）、`docs/RESEARCH.md` §10（代码分析）、`docs/DEEP-DIVE.md`（深读章节挂图）
- 定位：把「学习内容多用图、少用文字」落成 **图类型矩阵 → 统一 IR → 渲染/交互/导出** 的完整链路
- 三条铁律（继承既有口径）：
  1. **连线必须来自确定性分析**；
  2. **一切结论带 evidence（file:line）+ confidence**；
  3. **LLM 只做选节点、分组命名、写标签，不做连线与布局**（布局用确定性 ELK）。

---

## 1. 图类型矩阵（核心交付）

| # | 图类型 | 回答的学习问题 | 数据来源（静态分析信号） | 生成方式 | 精度与风险 | 优先级 |
|---|---|---|---|---|---|---|
| 1 | C4 上下文图 | 系统边界、用户与外部依赖 | manifest、deps.dev/SBOM、`docker-compose`/config、README 提及 | 确定性骨架（外部系统来自显式声明）+ LLM 选名/取舍（≤15 节点） | 高（显式声明 0.95）；隐式依赖缺失→标 confidence 0.5–0.7 | P0 |
| 2 | C4 容器图 | 部署单元：服务/DB/队列/网关 | compose、k8s、Dockerfile、入口点识别 | 确定性为主 | 高；无容器化仓库→空图降级隐藏 | P2 |
| 3 | C4 组件图 | 模块内组件职责与协作 | tree-sitter L1 import 图 + Leiden 分簇 + PageRank | 确定性连线 + LLM 分组命名/标签 | 中高；分组命名主观，须引用校验 | P0 |
| 4 | 模块依赖图（循环高亮） | 模块间依赖方向、哪里有环 | dependency-cruiser（JS/TS）/ grimp（Py）；**madge 已停更禁用** | 全确定性；Tarjan SCC 折环并红环高亮 | 高（JS/TS ≈0.8–0.9）；动态 import 漏边→confidence 标注 | P0 |
| 5 | 核心时序图（一次请求 / 一次 agent turn） | 从入口到落库的完整链路 | 入口点 + L1 调用链 + 框架指纹（route→handler→service→repo→DB/外部 API/MCP tool） | 确定性路径提取 + LLM 只写步骤标签 | 中（L1 ≈80%）；异步/事件链易断→断点标「推测」样式 | P0 |
| 6 | 调用链图（函数级） | 某函数的上/下游是谁 | tree-sitter tags + 符号解析（L1）；SCIP/L2 为 V1 增强 | 确定性；每边带 confidence + evidence | **L1 ≈80%**：实线 ≥0.9 / 虚线 0.6–0.9 / 点线+⚠ <0.6（默认折叠） | P1 |
| 7 | 数据流图 | 输入→处理→存储→输出 | IR 边类型（http/sql/mq/config）+ ast-grep 指纹（ORM 调用、队列 publish/consume） | 确定性 + LLM 阶段命名 | 中高；跨进程/离线任务流不可见→标「不可见边界」 | P1 |
| 8 | 状态机图 | 任务生命周期、连接状态如何流转 | ast-grep 匹配状态枚举 + 迁移调用点（`state = X` / `transition(`） | 规则产候选 → **LLM 在候选集内裁决**（输出带 file:line 证据，校验不过即弃） | 中；漏迁移边是主要风险，宁缺毋滥 | P2 |
| 9 | 目录树 + 职责标注（5 分钟地图） | 「我从哪开始读」 | 文件树 + L1 + L2 文件摘要块（已有） | 确定性树 + LLM 逐目录一句话职责（≤80 个前缀，复用 map 阶段） | 高；职责泛化需引用校验兜底 | P0 |
| 10 | 变更时间线 | 最近哪些 release/重构影响学习 | release/commit 事件 + 公开 API 签名 diff（griffe / api-extractor） | 确定性事件轴 + LLM 事件标签（**复用 A 组变更摘要**，含 learning_impact） | 高；漏标 breaking → 白名单触发 | P1 |
| 11 | 架构演进图（图 diff） | 结构怎么变的（对应差异化策略②） | 两 commit 的 IR 差集（节点/边 added/removed/moved） | 全确定性 diff；rename 按 content hash 匹配；LLM 写 changelog 标签 | 高；移动误判风险由 hash 匹配压低 | P1 |
| 12 | Skill/MCP 工具调用图 | agent→tool→resource 边界与安全面 | SKILL.md frontmatter、MCP server.json（2026-07 稳定版）、tool 注册调用点 | 确定性（配置解析 + ast-grep 调用点）+ LLM 标签 | 中高；动态注册漏边；节点须挂安全评级徽章 | P1 |

---

## 2. 统一图 IR（先定 IR，渲染器只消费）

```json
{
  "version": "ir/v1",
  "repo_id": 123,
  "commit_sha": "abc",
  "diagram_type": "dep|component|seq|dfd|state|tree|timeline|skill",
  "nodes": [{
    "id": "mod:core",
    "kind": "module|file|class|fn|service|db|queue|external|tool",
    "layer": "entry|api|svc|domain|infra|external",
    "label": "插件管理器",
    "path": "src/core/plugin.ts",
    "line": 142,
    "group": "g1",
    "pagerank": 0.03,
    "confidence": 0.95,
    "summary_ref": "sum_1023"
  }],
  "edges": [{
    "src": "a", "dst": "b",
    "type": "import|call|inherit|http|sql|mq|config|tool_call",
    "evidence": { "file": "src/api/users.py", "line": 12 },
    "confidence": 0.8,
    "origin": "static"
  }],
  "groups": [{ "id": "g1", "label": "核心编排", "confidence": 0.7, "evidence": ["src/core/*"] }]
}
```

**硬规则**：

1. `edges.origin` 仅允许 `static/derived`，**禁止 LLM 来源连线**；
2. LLM 只产 `groups`、`nodes[].label`、`edges[].label`；
3. 渲染前校验：引用的节点/文件必须存在、label 不得引入新 id（同引用校验口径）；
4. confidence 基线：显式声明 0.95 / tree-sitter L1 0.8 / SCIP L2 0.95（V1）/ LLM 推断 ≤0.4 且强制「推测」标记；
5. 渲染前降维：Tarjan 折环 → Leiden 分簇 → PageRank 取 top-K → 下钻。

---

## 3. 渲染栈选型（2026-12 已联网核实）

| 库 | 维护状态（核实） | 角色 |
|---|---|---|
| Mermaid **12.4.1** | 活跃（2026-11 仍在发版） | 小图与**导出交换格式**（可回贴 GitHub） |
| D2（terrastruct） | 活跃（2026 年持续发版，Go 单二进制） | 备选导出格式，不进主链 |
| React Flow（@xyflow/react **13**） | 活跃（2026-11-16 GA；MIT；v12 起支持 SSR/SSG） | 中图交互画布 |
| ELK.js（Eclipse ELK JS 移植） | 活跃 | **唯一布局器**：纯 JS 无 DOM，服务端可预布局 |
| Cytoscape.js **3.35** | 活跃（持续发版） | 千级节点画布、邻域聚焦 |
| cosmos.gl | 活跃（已入 OpenJS 基金会，WebGL，1M 节点级） | >2000 节点总览 |

**三档组合与性能预算**：

| 档 | 规模 | 组合 | 预算 |
|---|---|---|---|
| 小 | ≤60 | IR → Mermaid **服务端预渲染 SVG**（worker 离屏）落 CDN | 首屏 <300ms |
| 中 | 61–500 | ELK.js **服务端预布局** → layout JSON 缓存 + React Flow 13 客户端渲染 | 首帧 <1s（≤500 节点） |
| 大 | 501–2000 | ELK 预布局 + Cytoscape 聚合/邻域模式 | 首帧 <1s（默认只渲 PageRank top 200 + 聚合外壳） |
| 超大 | >2000 | cosmos.gl 总览 + 切片下钻（见 §5） | 骨架 <1.5s |

**SSR / 水印 / 导出**：Mermaid SVG 预渲染在生成期完成，详情页 LCP 不受影响（图在折叠区懒加载）；React Flow 定死节点宽高支持 SSR；cosmos.gl 仅客户端 → 首屏给静态截图再接管。导出统一由 IR 服务端重渲保证一致性；免费层 PNG/SVG 右下角水印 `gitatlas.dev · repo@sha`，Pro 去水印。

> **对「Mermaid ≤60 节点」约束的升级说明**：原约束针对「正文内嵌单画布」。本设计改为 IR → 渲染器分层后，交互画布（React Flow / Cytoscape）无此上限；Mermaid ≤60 仅保留在**导出通道**（超限自动降维成 top-K 子图）。约束被局部化而非违反。

---

## 4. 交互规范

| 交互 | 行为 | 实现 |
|---|---|---|
| 点击节点 | 高亮 k-hop 上游（蓝）/ 下游（绿），其余淡出；侧栏展示 kind/layer/confidence/**file:line**，点击跳代码查看器 | 邻接索引预计算；高亮 <100ms |
| 筛选 | 按 layer、模块组、边类型多选；低置信边默认隐藏并显示「推测 n 条」徽标 | URL query 持久化 |
| 搜索 | symbol/label 模糊搜索（复用 PG 符号倒排），定位并居中 | 现有索引 |
| 图对比 | 选两 commit：新增边绿 / 删除边红 / 移动边黄（content hash 匹配 rename）；默认只看 changed | IR diff 确定性计算 |
| 移动端 | >150 节点降级为预渲染 SVG + 只读缩放；禁拖拽/力导；双击代替 hover | 响应式分支 |

---

## 5. 大仓库降级策略

| 节点数 | 策略 |
|---|---|
| ≤500 | 全图直接渲染 |
| 500–2000 | Leiden 聚合成模块超节点（默认聚合视图，点击展开）；搜索/入口驱动的 2-hop 邻域模式 |
| >2000 | cosmos.gl 总览 + 按 PRD L9 学习切片返回子 IR；服务端 ELK 预布局结果缓存；边 >3000 只显示跨组边 |

通用：骨架 → 细节渐进加载；Tier C 冷仓库懒生成（同架构分析分档策略）；巨仓（transformers 类）只生成切片图，与「整仓不可读」口径一致。

---

## 6. 导出与分享

- **PNG/SVG**：服务端从 IR 重渲（SVG 无限缩放、PNG 2x），免费层带水印。
- **Mermaid 源码复制**：≤60 节点子图自动降维生成 flowchart/sequence 语法，可回贴 GitHub markdown / Notion——学习内容外溢的核心传播路径。
- **分享链接**：`?d=seq&c=sha1..sha2&layer=api,svc&q=`，筛选/commit/聚焦节点全进 URL（<1.8k）；公开仓库未登录可看。

---

## 7. 生成 Pipeline

| 阶段 | 触发 | 产物与存储 |
|---|---|---|
| IR 构建 | analyze worker 静态分析完成时 | IR JSON → S3 + PG `diagram_ir` 元数据表，key=(repo_id, commit_sha, diagram_type) |
| 布局预计算 | IR 构建后同 worker | ELK.js 服务端跑（与前端同包保证一致），layout JSON 随 IR 缓存 |
| 小图预渲染 | 布局后 | Mermaid SVG → CDN |
| 版本化 | — | 旧 sha 永久保留（支撑架构演进图回看与图 diff） |
| 增量更新 | Merkle tree（RESEARCH §10.6）识别变更文件 | 只重算受影响模块子图与局部 layout；IR diff 为空则整图复用 |
| 调度 | Tier A/B 随分析全量；Tier C 首访触发 + 缓存 | off-peak 窗口跑（省 50%） |

---

## 8. 验收标准与成本

| 维度 | 指标 |
|---|---|
| LLM 成本（仅标签部分，flash off-peak） | 组件图 ≈$0.005/仓、时序图 ≈$0.003、状态机裁决 ≈$0.004、目录职责 ≈$0.004；**合计 <$0.02/仓**（Tier B 5k 仓 ≈$100/季，与 AI 分级预算相容） |
| 渲染性能 | 中图首帧 <1s（P75）；大图骨架 <1.5s；交互高亮 <100ms；cosmos.gl 2000+ 节点 <2s |
| 覆盖率 | 入口→存储路径在数据流图可达率 ≥90%（Tier A）；PageRank top 10% 模块在组件图可达率 ≥95%；时序图 ≥1 条主链路；循环依赖结果与 dependency-cruiser 对齐 100% |
| 正确性 | 边 evidence 抽检通过率 ≥95%（同引用校验口径）；LLM 标签零新增连线（schema 校验 100%）；低置信边默认隐藏率 100% |

**实施顺序**：P0 四图（目录树 / 组件 / 依赖 / 时序）→ 图 diff + 时间线（差异化）→ 调用链 / 数据流 → 状态机 / 容器图 / Skill-MCP 图。
