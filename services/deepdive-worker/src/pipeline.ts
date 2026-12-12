/**
 * 深读章节生成流水线（docs/DEEP-DIVE.md §2）
 *
 * 铁律：
 * 1. 结论必须带 file:line 证据，引用校验不过 → 降级 partial；
 * 2. A5 违背点红线：全正面报告不合格（checkViolationRedLine）；
 * 3. prompt 稳定→变化排列，最大化前缀缓存；
 * 4. A2/A5/A7 走 pro（requirePro），其余 flash。
 */
import type { Db } from "@gitatlas/db";
import { deepDiveReports, deepDiveChapters } from "@gitatlas/db";
import {
  ChapterDocSchema,
  checkViolationRedLine,
  DEEP_DIVE_CHAPTERS,
  type ChapterDoc,
  type DeepDiveReport,
  type Tier,
} from "@gitatlas/shared";

export type GatewayClient = (req: {
  task: string;
  requirePro?: boolean;
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  jsonMode?: boolean;
  mockResponse?: string;
}) => Promise<{ content: string; model: string; usage: { costUsd: number } }>;

export type StaticContext = {
  repoId: number;
  fullName: string;
  commitSha: string;
  tier: Tier;
  /** 模块清单：id/label/path（来自 analyzer IR） */
  modules: Array<{ id: string; label: string; path: string }>;
  /** 文件摘要（map 阶段产物，≤120 个） */
  fileSummaries: Array<{ path: string; summary: string }>;
  /** 静态度量（churn/fan-in-out/pagerank 摘要文本） */
  metricsText?: string;
  /** 已知文件路径全集（引用校验用） */
  knownPaths: Set<string>;
};

/** 每章模型路由（DEEP-DIVE §2 ④：判断类必须 pro） */
const PRO_CHAPTERS = new Set(["A2_tradeoffs", "A5_principles", "A7_comparison"]);

const SYSTEM_PROMPT = `你是 GitAtlas 的代码架构分析助手，为资深开发者撰写"深读"章节。
规则：
1. 只依据提供的模块清单与文件摘要回答；无法证实的内容标 factOrInference="inference"。
2. 每条 claim 必须给出 evidence：{path, lines:[起,止], commitSha}，path 必须来自提供的文件清单。
3. 输出严格符合给定 JSON schema，不添加额外字段。
4. A5 章节必须包含至少 3 条 kind="violation" 且 factOrInference="fact" 的工程原则违背点（基于提供的度量和摘要），不允许全正面评价。
5. 中文输出；术语保留英文。`;

const CHAPTER_TITLES: Record<string, string> = {
  A1_architecture: "架构总览（C4）",
  A2_tradeoffs: "关键技术方案与权衡",
  A3_modules: "模块划分与边界",
  A4_abstractions: "核心抽象与设计模式",
  A5_principles: "工程原则落地与违背点",
  A6_scenarios: "适用与不适用场景",
  A7_comparison: "与同类项目对比",
};

function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max) + "\n…(truncated)";
}

function buildChapterPrompt(ctx: StaticContext, chapterId: string): string {
  const moduleList = ctx.modules
    .map((m) => `- ${m.id} [${m.label}] ${m.path}`)
    .join("\n");
  const fileSummaries = ctx.fileSummaries
    .map((f) => `- ${f.path}: ${f.summary}`)
    .join("\n");
  const knownPaths = [...ctx.knownPaths].slice(0, 300).join("\n");

  return truncate(
    [
      `仓库：${ctx.fullName}（commit ${ctx.commitSha}，Tier ${ctx.tier}）`,
      `章节：${chapterId} ${CHAPTER_TITLES[chapterId] ?? ""}`,
      "",
      "## 模块清单",
      moduleList,
      "",
      "## 文件摘要",
      fileSummaries,
      "",
      ctx.metricsText ? `## 静态度量\n${ctx.metricsText}\n` : "",
      "## 允许引用的文件路径（evidence.path 只能从中取）",
      knownPaths,
    ].join("\n"),
    60_000,
  );
}

const CHAPTER_JSON_INSTRUCTION = `输出 JSON（chapter document），结构：
{"id":"<章节ID>","title":"<标题>","status":"final","confidence":0.0-1.0,
 "claims":[{"kind":"pattern|tradeoff|boundary|violation|scenario|comparison",
   "statement":"…","evidence":[{"path":"…","lines":[起,止],"commitSha":"…"}],
   "factOrInference":"fact|inference","confidence":0.0-1.0}],
 "figures":[{"format":"mermaid","spec":"flowchart LR; …"}],
 "quiz":[{"question":"…","answerEvidence":["path:line"]}]}`;

export type ChapterResult = {
  chapter: ChapterDoc | null;
  attempts: number;
  errors: string[];
};

/** A5 红线：facts 违背点 ≥3（DEEP-DIVE §7） */
export function isA5RedLineOk(chapter: ChapterDoc): boolean {
  if (chapter.id !== "A5_principles") return true;
  return checkViolationRedLine({
    reportId: "tmp",
    tier: "A",
    coverage: { topModulesTotal: 0, covered: 0 },
    chapters: [chapter],
  }).ok;
}

/** 引用校验：evidence.path 必须在已知路径/模块前缀内（DEEP-DIVE §2 ⑥） */
export function filterCitations(chapter: ChapterDoc, ctx: StaticContext): ChapterDoc | null {
  let allEvidenceValid = true;
  const fixedClaims = chapter.claims.map((claim) => {
    const evidence = claim.evidence.filter(
      (e) =>
        ctx.knownPaths.has(e.path) ||
        ctx.modules.some((m) => e.path.startsWith(m.path) || m.path.startsWith(e.path)) ||
        e.path.includes("*"),
    );
    if (evidence.length === 0) allEvidenceValid = false;
    return { ...claim, evidence: evidence.length ? evidence : claim.evidence };
  });
  if (!allEvidenceValid) return null;
  return { ...chapter, claims: fixedClaims };
}

/** 生成单章：解析失败/引用校验失败/A5 红线未达标 → 重试 ≤maxAttempts 次；红线持续未达标 → partial 降级 */
export async function generateChapter(
  ctx: StaticContext,
  chapterId: string,
  callGateway: GatewayClient,
  maxAttempts = 3,
): Promise<ChapterResult> {
  const errors: string[] = [];
  const requirePro = PRO_CHAPTERS.has(chapterId);
  const userContent = `${buildChapterPrompt(ctx, chapterId)}\n\n${CHAPTER_JSON_INSTRUCTION}`;
  let redLinePartial: ChapterDoc | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await callGateway({
      task: "deepdive.chapter",
      requirePro,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userContent }],
      jsonMode: true,
    });

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(res.content);
    } catch {
      errors.push(`attempt ${attempt}: invalid JSON`);
      continue;
    }
    // 容错：模型可能包一层 {chapters:[…]} 或直接给对象
    const candidate =
      (parsedJson as { chapters?: unknown[] })?.chapters?.[0] ?? parsedJson;
    const parsed = ChapterDocSchema.safeParse(candidate);
    if (!parsed.success) {
      errors.push(
        `attempt ${attempt}: schema mismatch: ${parsed.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".")}=${i.message}`)
          .join("; ")}`,
      );
      continue;
    }

    const chapter = filterCitations(parsed.data, ctx);
    if (!chapter) {
      errors.push(`attempt ${attempt}: citation validation failed`);
      continue;
    }
    if (!isA5RedLineOk(chapter)) {
      redLinePartial = { ...chapter, status: "partial", confidence: Math.min(chapter.confidence, 0.4) };
      errors.push(`attempt ${attempt}: A5 red line not met (retried)`);
      continue;
    }

    return {
      chapter: { ...chapter, modelUsage: { model: res.model, costUsd: res.usage.costUsd } },
      attempts: attempt,
      errors,
    };
  }

  // 重试耗尽：红线 partial 仍返回（对用户可见降级），其他失败返回 null
  if (redLinePartial) {
    return { chapter: redLinePartial, attempts: maxAttempts, errors };
  }
  return { chapter: null, attempts: maxAttempts, errors };
}

export type RunResult = {
  reportId: string;
  persisted: number;
  partials: number;
  failures: string[];
};

/** 全量 7 章生成 + 持久化（幂等：onConflictDoUpdate） */
export async function runDeepDive(
  ctx: StaticContext,
  callGateway: GatewayClient,
  db: Db,
): Promise<RunResult> {
  const failures: string[] = [];
  const chapters: ChapterDoc[] = [];

  for (const chapterId of DEEP_DIVE_CHAPTERS) {
    const result = await generateChapter(ctx, chapterId, callGateway);
    if (result.chapter) {
      chapters.push(result.chapter);
      if (result.chapter.status === "partial") failures.push(`${chapterId}: partial (red line)`);
    } else {
      failures.push(`${chapterId}: ${result.errors.join(" | ")}`);
    }
  }

  const covered = new Set(
    chapters.flatMap((c) => c.claims.flatMap((cl) => cl.evidence.map((e) => e.path))),
  ).size;

  const [report] = await db
    .insert(deepDiveReports)
    .values({
      repoId: ctx.repoId,
      sourceCommit: ctx.commitSha,
      tier: ctx.tier,
      coverageTotal: ctx.modules.length,
      coverageCovered: Math.min(covered, ctx.modules.length),
      status: chapters.length === DEEP_DIVE_CHAPTERS.length ? "final" : "partial",
    })
    .onConflictDoUpdate({
      target: [deepDiveReports.repoId, deepDiveReports.sourceCommit],
      set: { status: chapters.length === DEEP_DIVE_CHAPTERS.length ? "final" : "partial" },
    })
    .returning();

  let persisted = 0;
  for (const ch of chapters) {
    const contentHash = Buffer.from(JSON.stringify(ch.claims)).toString("base64url").slice(0, 27);
    await db
      .insert(deepDiveChapters)
      .values({
        reportId: report.id,
        chapterId: ch.id,
        contentHash,
        confidence: ch.confidence,
        doc: ch,
        status: ch.status,
        model: ch.modelUsage?.model,
        costUsd: ch.modelUsage?.costUsd ?? 0,
      })
      .onConflictDoUpdate({
        target: [deepDiveChapters.reportId, deepDiveChapters.chapterId],
        set: { doc: ch, confidence: ch.confidence, status: ch.status, contentHash },
      });
    persisted += 1;
  }

  return { reportId: `dd_${ctx.repoId}_${ctx.commitSha}`, persisted, partials: failures.length, failures };
}
