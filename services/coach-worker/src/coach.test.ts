import { describe, it, expect } from "vitest";
import { buildCoachPlan } from "./coach.js";

const all = [
  { id: "A1_architecture" },
  { id: "A2_tradeoffs" },
  { id: "A3_modules" },
  { id: "A4_abstractions" },
  { id: "A5_principles" },
  { id: "A6_scenarios" },
  { id: "A7_comparison" },
] as const;

describe("coach", () => {
  it("new learner: 1 chapter/day + review day", () => {
    const plan = buildCoachPlan("vllm-project/vllm", all, "new");
    expect(plan.days.length).toBe(8); // 7 章 + 1 复习
    expect(plan.days[0]!.chapters).toEqual(["A1_architecture"]);
    expect(plan.days.at(-1)!.practice).toContain("quiz");
    expect(plan.milestones.length).toBeGreaterThanOrEqual(3);
  });

  it("senior: 3 chapters/day + review day", () => {
    const plan = buildCoachPlan("demo", all, "senior");
    expect(plan.days.length).toBe(4); // 3+3+1 教学 + 复习
    expect(plan.days[0]!.minutes).toBe(90);
    expect(plan.days.at(-1)!.practice).toContain("quiz");
  });

  it("goalDays constraint merges overflow into last goal day", () => {
    const plan = buildCoachPlan("demo", all, "new", 3);
    expect(plan.days.length).toBe(3);
    expect(plan.reviewDay).toBe(3);
    expect(plan.days[2]!.chapters.length).toBeGreaterThan(1); // 溢出章节并入 day3
  });

  it("partial chapters keep teach order", () => {
    const plan = buildCoachPlan("demo", [{ id: "A7_comparison" }, { id: "A1_architecture" }] as const, "mid");
    expect(plan.days[0]!.chapters).toEqual(["A1_architecture", "A7_comparison"]);
  });
});
