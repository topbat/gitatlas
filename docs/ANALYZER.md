# 静态分析器（`@gitatlas/analyzer`）

本页记录 Python 版 `services/analyzer` 向 TypeScript 包 `packages/analyzer` 的迁移状态、
能力边界与迁移门禁。目标不是「再写一个差不多的分析器」，而是**同一份仓库、同一份
`AnalyzerResult`**：产物可逐字段比较，读不到就明说，不用假数据过关。

## 1. 迁移状态

| 能力 | Python 参考实现 | TypeScript 包 | 状态 |
| --- | --- | --- | --- |
| 仓库扫描 / 模块归并 / LOC / 符号数 | `scan.py` | `src/scan.ts` | 已迁移 |
| import 解析 | `resolve.py` | `src/resolve-imports.ts` | 已迁移（按语言分适配器） |
| 分层启发式 | `layers.py` | `src/layers.ts` | 规则逐字对齐 |
| 模块依赖图 / 环 | `build.py` + Tarjan | `src/modules.ts` + `src/cycles.ts` | 已迁移 |
| 组件图 / 时序图 | `component.py` / `sequence.py` | `src/diagrams.ts` / `src/flow.ts` | 已迁移 |
| 关键文件排序 | PageRank + role | `src/key-files.ts` | 已迁移 |
| 技术栈 | manifest 推断 | `src/tech-stack.ts` | 已迁移 |
| CLI | `gitatlas_analyzer.cli` | `analyzeRepository()` + collector handler | 由任务调用，不再起子进程 |

公开面只有：

```ts
import { analyzeRepository } from "@gitatlas/analyzer";

const result = await analyzeRepository({
  root: "/path/to/repo",
  commitSha: "deadbeef000",
  repoId: 1,
});
```

返回冻结契约 `AnalyzerResult`（`packages/shared/src/analyzer.ts`），含 `modules`、`cycles`、
`flow`、`keyFiles`、`techStack`、三种 `diagrams`、`metrics`、`warnings`。

产物确定性：所有集合稳定排序、无时间戳、无随机 id；同一仓库连续两次调用 JSON 深相等
（`test/analyze.test.ts` 有守卫）。

## 2. 适配器能力矩阵

| 语言 | 实现方式 | mode | 显式 import 置信度 | 说明 |
| --- | --- | --- | --- | --- |
| TypeScript / JavaScript | TypeScript Compiler API | `ast` | 0.9 | `import` / `export from` / `require()` / 动态 `import()` / `import =` |
| Python | 确定性正则 | `regex` | 0.6 | `import a.b`、`from .x import y`（含相对层级） |
| Go | 确定性正则 | `regex` | 0.6 | 单行与 `import (...)` 块 |
| Rust | 确定性正则 | `regex` | 0.6 | `use a::b`、`mod x` |
| Ruby | 确定性正则 | `regex` | 0.6 | `require` / `require_relative` |

纪律：

- 只有 TS/JS 是真实语法树；其余语言一律在 `warnings` 里写
  `regex-only adapter: <lang>`，不静默冒充精确解析。
- 外部依赖（`react`、`fastapi` 等）**不建内部边**，也不计入
  `metrics.unresolvedImports`；只有「看起来指向仓库内部」却解析不到的 import 才计数，
  并在 warnings 给出 `file:line spec` 样例。
- 连线 `origin` 恒为 `static`，本包不调 LLM、不联网。

## 3. 迁移门禁（parity gate）

同一仓库分别跑 Python CLI 与 TS 分析器，逐图型用
`parityScore`（`@gitatlas/shared`）打分：节点比 `id + layer`，边比 `src + dst + type`。

```bash
# 1) 先构建（脚本读 dist）
pnpm --filter @gitatlas/analyzer build

# 2) 默认语料：services/analyzer/tests/fixtures + apps/api/src
node packages/analyzer/scripts/parity.mjs

# 3) 也可指定任意仓库列表
node packages/analyzer/scripts/parity.mjs path/to/repo-a path/to/repo-b
```

- 每个仓库比较 `module_dep`、`c4_component`、`sequence` 三种图；
- 平均分低于 `ANALYZER_PARITY_MIN`（`packages/shared` 中定义，当前 `0.9`）→ 退出码 1；
- 本机没有 Python → 打印 `PARITY_SKIPPED` 并以 0 退出（明确跳过，不假装通过）；
- Python 侧走 `PYTHONPATH=services/analyzer/src python -m gitatlas_analyzer.cli <repo> --out -`。
  `--out -` 是本次迁移新增的 stdout 模式：JSON 走 stdout，人读日志走 stderr。

最近一次本机结果（demo fixture 与 `apps/api/src`，共 6 个图型比较）：

```text
1.0000  module_dep   services/analyzer/tests/fixtures
1.0000  c4_component services/analyzer/tests/fixtures
1.0000  sequence     services/analyzer/tests/fixtures
1.0000  module_dep   apps/api/src
1.0000  c4_component apps/api/src
1.0000  sequence     apps/api/src
PARITY 1.0000 (min 0.9, 6 diagram comparisons)
```

门禁只证明「这三个仓库、这三种图」一致，不能外推成「所有仓库都 100% 一致」；
新增语料应直接加到命令参数里持续跑。

## 4. 采集任务接入

`services/collector/src/handlers/analyze.ts` 是 `analyze` 任务的真实实现：

1. **工作副本**：优先读 `GITATLAS_REPO_CACHE`（默认 `os.tmpdir()/gitatlas-repos`）下的
   `<owner>__<name>`；没有才 `git clone --depth 1 --filter=blob:none`
   （有 `GITHUB_TOKEN` 时带上，日志里会脱敏）。
2. **失败即跳过**：clone 失败返回 `{ skipped: true, reason: "仓库未 checkout：…" }`，
   零写入；commit SHA 也拿不到时同样跳过，绝不分析空目录。
3. **落库**：
   - `analysis_artifacts` 写 6 个 kind：`tech_stack` / `modules` / `flow` /
     `key_files` / `cycles` / `metrics`；每个 `(repo_id, commit_sha, kind)` 版本号 +1，
     唯一键兜底 upsert；
   - `diagram_ir` 写 3 行 `module_dep` / `c4_component` / `sequence`，
     `(repo_id, commit_sha, diagram_type)` 重复跑原地 upsert；
   - **不写** `summary` / `positioning`：那两类需要 LLM，属于深读流水线。

## 5. 已知差异（诚实清单）

- Python / Go / Rust / Ruby 在 TS 侧是正则适配器：字符串/注释里的 import、动态拼接路径、
  复杂别名可能漏判或误判；置信度固定 0.6，且 warnings 明示。
- TS 侧不运行 `tsc` 语义检查：只解析语法树中的显式模块说明符；`require(variable)`、
  运行期拼接的路径解析不到（不会硬猜）。
- 时序图是「入口 + 路由指纹 + import 图 BFS」，不是运行期链路；异步回调、依赖注入、
  反射调用不在覆盖范围内。
- 分层是命名启发式（目录/文件名词表）；命名不规范的仓库可能被归到兜底 `svc`。
- `cycles` 是模块级强连通分量，返回模块相对路径数组；与 Python 的模块节点 id
  （`mod:` 前缀）在表示层不同，但指向同一组模块。
- parity 只比较 `id/layer` 与边三元组，不比较 label、`pagerank`、`evidence` 文案；
  这些字段的措辞差异不影响门禁结论。

## 6. 非目标

- 不在这里做 LLM 摘要、定位、问答或向量化（见深读 / RAG 流水线）。
- 不把 Go/Rust/Ruby 的正则适配器包装成「精确解析」；需要 AST 时应单独引入对应 parser，
  并同步更新能力矩阵与门禁语料。
