import { defineConfig } from "vitest/config";

/**
 * deepdive-worker 的持久化用例会新建 PGlite（WASM）内存库并跑迁移。
 * 本机建库 + 7 章生成约 20s，默认 5s 会直接误杀；与 api / collector 保持同一口径。
 * 只影响本包测试，不改生产代码。
 */
export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: "forks",
    maxWorkers: 1,
  },
});
