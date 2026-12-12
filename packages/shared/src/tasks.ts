import { z } from "zod";

/** 采集与任务的分层刷新策略（docs/ARCHITECTURE.md §4.3） */
export const TIERS = ["A", "B", "C"] as const;
export type Tier = (typeof TIERS)[number];

/** 队列拓扑（docs/ARCHITECTURE.md §6.4 + DEV-PLAN §2） */
export const QUEUES = {
  collectHigh: "collect:high",
  collectBulk: "collect:bulk",
  analyzeCode: "analyze:code",
  analyzeIr: "analyze:ir",
  renderDiagram: "render:diagram",
  translateBulk: "translate:bulk",
  translateLive: "translate:live",
  deepdiveChapter: "deepdive:chapter",
  verifySandbox: "verify:sandbox",
} as const;

/** 任务名：网关按此计量与路由（docs/AI.md §10.3） */
export const TASKS = {
  fileSummary: "file_summary",
  archReport: "arch_report",
  deepdiveChapter: "deepdive.chapter",
  diagramLabel: "diagram.label",
  translate: "translate",
  translateTermMine: "translate.term_mine",
  diffSummary: "diff_summary",
  ragAnswer: "rag_answer",
} as const;
export type TaskName = (typeof TASKS)[keyof typeof TASKS];

/** 路由：哪些任务必须用深度模型（docs/AI.md §2.2、DEEP-DIVE §2 ④） */
export const PRO_ONLY_TASKS: readonly TaskName[] = [
  TASKS.deepdiveChapter, // A2/A5/A7 由调用方带 flag 指定，这里提供默认
];

/** 深读章节 ID（docs/DEEP-DIVE.md §1） */
export const DEEP_DIVE_CHAPTERS = [
  "A1_architecture",
  "A2_tradeoffs",
  "A3_modules",
  "A4_abstractions",
  "A5_principles",
  "A6_scenarios",
  "A7_comparison",
] as const;
export type DeepDiveChapterId = (typeof DEEP_DIVE_CHAPTERS)[number];

/** 图类型（docs/DIAGRAMS.md §1） */
export const DIAGRAM_TYPES = [
  "c4_context",
  "c4_container",
  "c4_component",
  "module_dep",
  "sequence",
  "callchain",
  "dfd",
  "state",
  "tree",
  "timeline",
  "evolution",
  "skill_mcp",
] as const;
export type DiagramType = (typeof DIAGRAM_TYPES)[number];
