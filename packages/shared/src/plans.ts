import { z } from "zod";

/** 付费层契约（docs/ROADMAP.md §10.3）：entitlement 判定是代码，不是营销文案 */

export const PLANS = ["free", "pro", "team"] as const;
export type Plan = (typeof PLANS)[number];

export const PLAN_LIMITS: Record<
  Plan,
  {
    askPerDay: number;
    deepdiveTiers: Array<"A" | "B" | "C">;
    watermark: boolean;
    teamSeats: number;
    priceUsd: number;
  }
> = {
  free: { askPerDay: 10, deepdiveTiers: ["A"], watermark: true, teamSeats: 0, priceUsd: 0 },
  pro: { askPerDay: 200, deepdiveTiers: ["A", "B"], watermark: false, teamSeats: 0, priceUsd: 12 },
  team: { askPerDay: 1000, deepdiveTiers: ["A", "B", "C"], watermark: false, teamSeats: 10, priceUsd: 49 },
};

export function entitled(plan: Plan, action: "ask" | "deepdive" | "exportClean", fact: { askedToday?: number; tier?: "A" | "B" | "C" }): boolean {
  const limits = PLAN_LIMITS[plan];
  switch (action) {
    case "ask":
      return (fact.askedToday ?? 0) < limits.askPerDay;
    case "deepdive":
      return limits.deepdiveTiers.includes(fact.tier ?? "A");
    case "exportClean":
      return !limits.watermark;
  }
}
