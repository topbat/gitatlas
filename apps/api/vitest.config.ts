import { defineConfig } from "vitest/config";

/**
 * PGlite 每个测试文件都要跑全部 drizzle 迁移（Windows 机器上单文件 2–4s），
 * 默认 5s 的 testTimeout 会让「建库 + seed」的用例随机超时；这里放宽到 60s，
 * 只影响超时阈值，不改用例语义。
 */
export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
