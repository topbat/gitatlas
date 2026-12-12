/** 测试与演示用模型替身：确定性段级映射，绝无网络（docs/I18N.md §6 测试策略）。 */
import { TermSchema, type Term } from "@gitatlas/shared";
import type { TranslateFnRequest } from "./pipeline.js";

/** README 样例：含代码块 + 行内 code + 链接（覆盖红线三要素） */
export const README_SAMPLE = [
  "# Sample Project",
  "",
  "A tool for [plugin registry](https://example.com/docs) integration.",
  "",
  "## Quick Start",
  "",
  "Install with `pnpm add sample` and run `sample init`.",
  "",
  "```bash",
  "npm install -g sample",
  "sample init --force",
  "```",
  "",
  "See the [documentation](https://example.com/guide) for details.",
  "",
].join("\n");

/** locked 术语样例 */
export function lockedTerms(): Term[] {
  return [TermSchema.parse({ termEn: "plugin registry", termZh: "插件注册表", status: "locked" })];
}

/** 各块可译段的正确中文译法（占位符原样保留） */
export const GOOD_PAIRS: Array<[string, string]> = [
  ["# Sample Project", "# 示例项目"],
  ["A tool for [plugin registry](«T0») integration.", "一个用于 [插件注册表](«T0») 集成的工具。"],
  ["## Quick Start", "## 快速开始"],
  ["Install with «T0» and run «T1».", "使用 «T0» 安装并运行 «T1»。"],
  ["See the [documentation](«T2») for details.", "详情参见 [文档](«T2»)。"],
];

/** 增量测试文档的译法 */
export const INC_PAIRS: Array<[string, string]> = [
  ["# Inc Doc", "# 增量文档"],
  ["## Alpha", "## 甲区"],
  ["Alpha content one.", "甲区内容一。"],
  ["Alpha content edited.", "甲区内容已修改。"],
  ["## Beta", "## 乙区"],
  ["Beta content two.", "乙区内容二。"],
];

/** 从请求消息中取出段落数组（从后往前找，兼容带校验反馈的重试消息） */
export function segmentsOf(req: TranslateFnRequest): string[] {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    try {
      const obj = JSON.parse(req.messages[i]!.content) as { segments?: unknown };
      if (Array.isArray(obj.segments) && obj.segments.every((s) => typeof s === "string")) {
        return obj.segments as string[];
      }
    } catch {
      /* 继续向前找 */
    }
  }
  throw new Error("messages 中不存在 segments JSON");
}

/** 段级映射替身：命中映射用译文，未命中原样透传（透传即占位符保全）。 */
export function makeMapFn(pairs: Array<[string, string]>, model = "mock-zh") {
  const map = new Map(pairs);
  return async (req: TranslateFnRequest) => {
    const segments = segmentsOf(req);
    const translations = segments.map((s) => map.get(s) ?? s);
    return { content: JSON.stringify({ translations }), model };
  };
}
