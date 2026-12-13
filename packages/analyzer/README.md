# @gitatlas/analyzer

GitAtlas 的静态分析器（TypeScript 移植版）。输入仓库根目录与 commit，输出冻结契约
`AnalyzerResult`：模块依赖、环、核心调用链、关键文件、技术栈与三种 `DiagramIr`。

```ts
import { analyzeRepository } from "@gitatlas/analyzer";

const result = await analyzeRepository({
  root: "/abs/path/to/repo",
  commitSha: "deadbeef000",
  repoId: 1,
});
```

- TS/JS 用 TypeScript Compiler API 解析显式 import；
- Python / Go / Rust / Ruby 是确定性正则降级，`warnings` 会写
  `regex-only adapter: <lang>`，置信度 0.6；
- 产物无时间戳、排序稳定，同一仓库两次运行 JSON 深相等。

## 构建与测试

```bash
pnpm --filter @gitatlas/shared build   # 首次需要（本包依赖其 dist）
pnpm --filter @gitatlas/analyzer build
pnpm --filter @gitatlas/analyzer test
```

## 迁移门禁（parity）

```bash
pnpm --filter @gitatlas/analyzer build
node packages/analyzer/scripts/parity.mjs              # 默认语料
node packages/analyzer/scripts/parity.mjs <repo> [...] # 指定仓库
```

脚本对每个仓库跑 Python CLI（`--out -`，stdout JSON）与 TS 分析器，用
`parityScore` 比较 `module_dep` / `c4_component` / `sequence` 三种图。平均分低于
`ANALYZER_PARITY_MIN`（0.9）退出码 1；本机没有 Python 时打印 `PARITY_SKIPPED`
并退出 0。设计说明与已知差异见 `docs/ANALYZER.md`。
