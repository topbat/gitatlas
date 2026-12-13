import { describe, expect, it } from "vitest";
import { createTestDb } from "@gitatlas/db";
import {
  DbQuotaLedger,
  quotaGate,
  quotaRatio,
  utcDate,
} from "../src/quota.js";

describe("配额水位降级（纯函数）", () => {
  it("85% 以下全部放行", () => {
    expect(quotaGate({ used: 4249, limit: 5000, priority: "P2" })).toMatchObject({
      allowed: true,
      level: "ok",
    });
  });

  it("≥85% 暂停 P2，P0/P1 继续", () => {
    const decision = quotaGate({ used: 4250, limit: 5000, priority: "P2" });
    expect(decision.allowed).toBe(false);
    expect(decision.level).toBe("warn");
    expect(decision.reason).toContain("P2");
    expect(quotaGate({ used: 4250, limit: 5000, priority: "P1" }).allowed).toBe(true);
  });

  it("≥95% 只放行 P0", () => {
    expect(quotaGate({ used: 4750, limit: 5000, priority: "P1" })).toMatchObject({
      allowed: false,
      level: "critical",
    });
    expect(quotaGate({ used: 4750, limit: 5000, priority: "P0" }).allowed).toBe(true);
  });

  it("限额未知时放行（没有观测不等于停摆）", () => {
    expect(quotaGate({ used: 100, limit: null, priority: "P2" })).toMatchObject({
      allowed: true,
      ratio: null,
    });
    expect(quotaRatio(1, 0)).toBeNull();
  });

  it("阈值可注入（口径调整不需要改代码路径）", () => {
    const decision = quotaGate({
      used: 500,
      limit: 1000,
      priority: "P2",
      thresholds: { warnAt: 0.5, stopAt: 0.9 },
    });
    expect(decision.allowed).toBe(false);
  });
});

describe("DbQuotaLedger（PGlite）", () => {
  it("consume 同一天同一窗口只累计一行；剩余额度单调下降", async () => {
    const { db } = await createTestDb();
    const now = new Date("2026-12-13T08:00:00Z");
    const ledger = new DbQuotaLedger(db, { now: () => now });

    expect(await ledger.usage("core")).toMatchObject({ used: 0, limit: 5000 });
    await ledger.consume("core", 10);
    await ledger.consume("core", 5);
    const usage = await ledger.usage("core");
    expect(usage.used).toBe(15);
    expect(await ledger.remaining("core")).toBe(4985);
    expect(utcDate(now)).toBe("2026-12-13");

    // 窗口独立：search 仍有完整预算
    expect((await ledger.usage("search")).used).toBe(0);
    expect((await ledger.snapshot()).length).toBe(1);
  });

  it("reserve 在额度不足时拒绝且不写库", async () => {
    const { db } = await createTestDb();
    const ledger = new DbQuotaLedger(db, { now: () => new Date("2026-12-13T08:00:00Z") });
    const granted = await ledger.reserve("core", 4999);
    expect(granted.granted).toBe(true);
    expect(granted.usage.used).toBe(4999);

    const denied = await ledger.reserve("core", 2);
    expect(denied.granted).toBe(false);
    expect(denied.usage.used).toBe(4999);
    expect((await ledger.usage("core")).used).toBe(4999);
  });
});
