import { defineConfig } from "vitest/config";

/**
 * PGlite 每个用例都要跑全部 drizzle 迁移（0005 之后建表更多），
 * 单文件在空闲时约 2s，但全仓 `pnpm -r test` 并行时会到 6–7s；
 * 默认 5s 会随机误杀。这里只放宽超时阈值，不改断言或用例语义。
 */
export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
