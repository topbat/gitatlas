/**
 * 学习教练（V2 A5）：规则为主生成个性化学习计划，确定性可测。
 * 输入：深读章节摘要 + 用户水平/目标天数；输出：按天计划 + 里程碑 + 复习安排。
 */
import { z } from "zod";
import { DEEP_DIVE_CHAPTERS, type ChapterDoc, type DeepDiveChapterId } from "@gitatlas/shared";

export const UserLevel = z.enum(["new", "mid", "senior"]);
export type UserLevel = z.infer<typeof UserLevel>;

export const CoachPlanSchema = z.object({
  repo: z.string(),
  days: z.array(
    z.object({
      day: z.number().int().positive(),
      chapters: z.array(z.string()),
      practice: z.string(),
      minutes: z.number().int().positive(),
    }),
  ),
  milestones: z.array(z.string()),
  reviewDay: z.number().int().positive(),
});
export type CoachPlan = z.infer<typeof CoachPlanSchema>;

/** 水平 → 每日章节量与单日分钟 */
const PACING: Record<UserLevel, { chaptersPerDay: number; minutes: number }> = {
  new: { chaptersPerDay: 1, minutes: 45 },
  mid: { chaptersPerDay: 2, minutes: 60 },
  senior: { chaptersPerDay: 3, minutes: 90 },
};

/** 章节教学顺序：先结构后权衡，对比放最后 */
const TEACH_ORDER = [
  "A1_architecture",
  "A3_modules",
  "A4_abstractions",
  "A2_tradeoffs",
  "A5_principles",
  "A6_scenarios",
  "A7_comparison",
] as const satisfies readonly DeepDiveChapterId[];

const PRACTICE: Record<string, string> = {
  A1_architecture: "画出 Context 图，标注 3 个外部依赖",
  A3_modules: "写出一个模块的职责边界，找出 1 处防腐层",
  A4_abstractions: "阅读 registry 实现并口述注册流程",
  A2_tradeoffs: "为一个权衡写出替代方案与放弃理由",
  A5_principles: "验证 1 条违背点：用度量工具复测",
  A6_scenarios: "写 100 字：你的项目该不该抄这个架构",
  A7_comparison: "列出同类项目在调度上的 2 处差异",
};

export function buildCoachPlan(
  repo: string,
  chapters: ReadonlyArray<Pick<ChapterDoc, "id">>,
  level: UserLevel,
  goalDays?: number,
): CoachPlan {
  const have = new Set(chapters.map((c) => c.id));
  const ordered = TEACH_ORDER.filter((id) => have.has(id));
  const { chaptersPerDay, minutes } = PACING[level];

  const days: CoachPlan["days"] = [];
  let day = 1;
  for (let i = 0; i < ordered.length; i += chaptersPerDay) {
    const slice = ordered.slice(i, i + chaptersPerDay);
    days.push({
      day,
      chapters: slice,
      practice: PRACTICE[slice[0]!] ?? "通读本章并复述要点",
      minutes,
    });
    day += 1;
  }
  // 复习日：全部 quiz
  const reviewDay = day;
  days.push({ day: reviewDay, chapters: [], practice: "完成全部章节 quiz 并复述主链路", minutes: Math.round(minutes * 0.6) });

  const milestones: string[] = [];
  if (have.has("A1_architecture")) milestones.push("能画出 C4 上下文图");
  if (have.has("A4_abstractions")) milestones.push("能口述核心抽象与注册机制");
  if (have.has("A5_principles")) milestones.push("能说出 3 条工程原则违背点及证据");
  if (have.has("A6_scenarios")) milestones.push("能判断本仓库架构是否适用于你的场景");
  if (milestones.length === 0) milestones.push("完成全部章节学习");

  const plan: CoachPlan = { repo, days, milestones, reviewDay };
  // goalDays 约束：超出则合并章节
  if (goalDays && days.length > goalDays) {
    const merged = days.slice(0, goalDays - 1);
    const overflow = days.slice(goalDays - 1, -1).flatMap((d) => d.chapters);
    merged.push({
      day: goalDays,
      chapters: overflow,
      practice: "集中完成剩余章节",
      minutes: Math.min(180, overflow.length * minutes),
    });
    return { ...plan, days: merged, reviewDay: goalDays };
  }
  return plan;
}

/** 可用章节幂等导出（给 api 组装用） */
export const KNOWN_CHAPTERS = DEEP_DIVE_CHAPTERS;
