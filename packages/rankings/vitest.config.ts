import { defineConfig } from "vitest/config";

/**
 * 每个用例都新建一个 PGlite 内存库（约 1.8s），默认 5s 超时在多文件/CI 慢机上会误杀。
 * 这里只放宽超时，不改其它默认行为。
 */
export default defineConfig({
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
