import { describe, expect, it } from "vitest";
import { COLLECT_TASKS, nextCronTime, nextRunForCrons } from "@gitatlas/shared";
import {
  COLLECTOR_TASKS,
  COLLECTOR_TASK_COUNT,
  assertCollectTaskCatalog,
  getCollectTask,
} from "../src/tasks.js";

/** 计划 §9.1 的顺序（看板顺序也依赖它）。 */
const EXPECTED_NAMES = [
  "repo-snapshot",
  "star-history",
  "releases",
  "commits-stats",
  "issues-prs",
  "contributors",
  "manifest-deps",
  "dependents",
  "pkg-downloads",
  "advisories",
  "hf-models",
  "rankings-recompute",
  "metrics-rollup",
  "analyze",
];

describe("采集任务注册表", () => {
  it("14 个任务齐全，名字与计划 §9.1 一致且顺序稳定", () => {
    expect(COLLECTOR_TASK_COUNT).toBe(14);
    expect(COLLECTOR_TASKS.map((task) => task.name)).toEqual(EXPECTED_NAMES);
    // 看板与调度器共用 shared 的元数据，不能各维护一份
    expect(COLLECT_TASKS.map((task) => task.name)).toEqual(EXPECTED_NAMES);
  });

  it("每个任务都有可解析的 cron、超时、投递上限与 handler", () => {
    assertCollectTaskCatalog();
    for (const task of COLLECTOR_TASKS) {
      expect(task.crons.length).toBeGreaterThan(0);
      expect(task.timeoutMs).toBeGreaterThan(0);
      expect(task.maxAttempts).toBeGreaterThanOrEqual(1);
      expect(typeof task.handler).toBe("function");
      expect(["P0", "P1", "P2"]).toContain(task.priority);
      // 幂等键口径必须写明，否则重放时没人知道该按什么去重
      expect(task.idempotencyKey.length).toBeGreaterThan(0);
    }
  });

  it("纯计算任务不需要仓库上下文，其余任务必须有", () => {
    const noRepo = COLLECTOR_TASKS.filter((task) => !task.requiresRepo).map((task) => task.name);
    expect(noRepo).toEqual(["rankings-recompute", "metrics-rollup"]);
    expect(getCollectTask("releases")?.requiresRepo).toBe(true);
    expect(getCollectTask("nope")).toBeUndefined();
  });

  it("配额降级时必须有 P0 任务可跑，且 P0/P1/P2 都存在", () => {
    const priorities = new Set(COLLECTOR_TASKS.map((task) => task.priority));
    expect(priorities).toEqual(new Set(["P0", "P1", "P2"]));
    expect(COLLECTOR_TASKS.filter((task) => task.priority === "P0").length).toBeGreaterThan(0);
  });

  it("注册表自检能发现名字重复与非法 cron", () => {
    // 保持 14 项不变，但把第二个任务改名成第一个的名字
    const duplicate = [
      COLLECTOR_TASKS[0],
      { ...COLLECTOR_TASKS[1], name: COLLECTOR_TASKS[0].name },
      ...COLLECTOR_TASKS.slice(2),
    ];
    expect(() => assertCollectTaskCatalog(duplicate)).toThrow(/任务名重复/);
    const broken = [
      { ...COLLECTOR_TASKS[0], crons: ["not a cron"] },
      ...COLLECTOR_TASKS.slice(1),
    ];
    expect(() => assertCollectTaskCatalog(broken)).toThrow(/cron 非法/);
  });
});

describe("cron 下一次触发（UTC）", () => {
  it("*/15 从 10:07 推到 10:15", () => {
    const next = nextCronTime("*/15 * * * *", new Date("2026-12-13T10:07:00Z"));
    expect(next?.toISOString()).toBe("2026-12-13T10:15:00.000Z");
  });

  it("每周一 05:00：周日 2026-12-13 的下一次是 12-14", () => {
    const next = nextCronTime("0 5 * * 1", new Date("2026-12-13T23:59:00Z"));
    expect(next?.toISOString()).toBe("2026-12-14T05:00:00.000Z");
  });

  it("多条 cron 取最早：repo-snapshot 的 03:00 优先于 06:00", () => {
    const next = nextRunForCrons(["0 3 * * *", "0 */6 * * *"], new Date("2026-12-13T04:00:00Z"));
    // 04:00 之后，6 小时制下一次是 06:00，每日制是次日 03:00
    expect(next?.toISOString()).toBe("2026-12-13T06:00:00.000Z");
  });

  it("非法表达式返回 null，而不是静默当成 *", () => {
    expect(nextCronTime("61 * * * *", new Date())).toBeNull();
    expect(nextCronTime("* * *", new Date())).toBeNull();
  });
});
