import { defineConfig } from "vitest/config";

/**
 * 每个用例都新建一个 PGlite（WASM）内存库，默认并行度下多个 worker 同时加载
 * WASM 会触发 Node OOM（"Zone Allocation failed"）。这里：
 * - 放宽超时：建库本身约 2~12s，5s 默认值在慢机上会误杀；analyze 用例还要加载
 *   TypeScript Compiler API，rankings-recompute 要跑两遍迁移 + 计算，统一放到 60s；
 * - 用独立进程池 + 限制并发：PGlite 的内存随进程退出释放，跑多少轮都稳定。
 * 只影响本包测试，不改生产代码或其它包。
 */
export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: "forks",
    maxWorkers: 2,
  },
});
