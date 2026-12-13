import { defineConfig } from "vitest/config";

/**
 * 本包的测试会加载 TypeScript Compiler API（几 MB 语法树/符号表）。
 * Node 26 的 threads 池在小内存环境里会触发 `Zone Allocation failed`，
 * 因此固定用 forks 单进程；分析单仓只需数秒，串行反而更稳。
 */
export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
  },
});
