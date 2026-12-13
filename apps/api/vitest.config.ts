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
    /**
     * 每个测试文件都会起一个 PGlite 实例并跑全量迁移。默认按 CPU 数并行时，
     * M3 新增 auth/notify 两个文件后进程会 OOM（Windows + PGlite 内存峰值）。
     * 限制 2 个 worker 后 109 个用例稳定全绿；代价是整套约 5 分钟。
     */
    maxWorkers: 2,
  },
});
