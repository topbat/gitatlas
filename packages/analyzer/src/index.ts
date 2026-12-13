/**
 * @gitatlas/analyzer —— GitAtlas 静态分析器（TypeScript 移植版）。
 *
 * 公开面只有 `analyzeRepository`：输入仓库根目录 + commit，输出冻结契约
 * `AnalyzerResult`（见 `@gitatlas/shared` 的 analyzer.ts）。
 *
 * 能力边界（docs/ANALYZER.md 有完整矩阵）：
 * - TS/JS：TypeScript Compiler API 真实语法树；
 * - Python / Go / Rust / Ruby：确定性正则降级，warnings 明写
 *   `regex-only adapter: <lang>`，绝不冒充精确解析。
 */

export { analyzeRepository } from "./analyze.js";
export type { AnalyzeOptions } from "./analyze.js";
export { ANALYZER_VERSION } from "@gitatlas/shared";
