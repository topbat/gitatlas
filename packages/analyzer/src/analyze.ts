/**
 * `analyzeRepository` —— 静态分析总入口（纯本地、确定性、无 LLM）。
 *
 * 一次扫描同时喂三个图：
 * - 模块依赖图（模块单元）→ modules / cycles / module_dep IR；
 * - 文件级 import 图 → c4_component IR / 关键文件排序 / 核心调用链；
 * - 框架指纹 → sequence IR 的边类型与外部参与者。
 *
 * 所有产物排序固定、无时间戳；同一仓库两次调用返回的 JSON 深相等（测试守卫）。
 * 未解析的内部 import 计入 metrics.unresolvedImports 并在 warnings 里给样例，
 * 绝不装作"全部解析成功"。
 */

import type {
  AnalyzerFlowStep,
  AnalyzerInput,
  AnalyzerKeyFile,
  AnalyzerResult,
  AnalyzerTechItem,
} from "@gitatlas/shared";
import { ANALYZER_VERSION } from "@gitatlas/shared";
import * as fs from "node:fs";

import { loadResolveContext } from "./aliases.js";
import { cycleModuleNames } from "./cycles.js";
import {
  buildComponentDiagram,
  buildModuleDepDiagram,
  buildSequenceDiagram,
} from "./diagrams.js";
import { buildKeyFiles } from "./key-files.js";
import { ADAPTER_MODES, ALL_LANGS, LANG_LABEL, isRegexOnly, type Lang } from "./languages.js";
import { buildFileGraph, buildModuleGraph, summarizeModules } from "./modules.js";
import { readGoModule, confidenceOf, extractFile, type ImportRecord, type UnresolvedImport } from "./resolve-imports.js";
import { collectSourceFiles, countLoc, countRegexSymbols, readSource, scanFiles, scanModules } from "./scan.js";
import { compareStr } from "./util.js";
import { inferTechStack } from "./tech-stack.js";

export interface AnalyzeOptions {
  /** 覆盖时间无关的显式选项（测试用；不影响产物形状） */
  commitSha?: string;
}

function normalizeCommitSha(value: string): string {
  return value.length >= 7 ? value : value.padEnd(7, "0");
}

function mainLanguage(counts: Map<Lang, number>): string | null {
  let best: Lang | null = null;
  for (const lang of ALL_LANGS) {
    if ((counts.get(lang) ?? 0) === 0) continue;
    if (best === null) {
      best = lang;
      continue;
    }
    const diff = (counts.get(lang) ?? 0) - (counts.get(best) ?? 0);
    if (diff > 0 || (diff === 0 && compareStr(lang, best) < 0)) best = lang;
  }
  return best === null ? null : LANG_LABEL[best];
}

export async function analyzeRepository(
  input: AnalyzerInput,
  options: AnalyzeOptions = {},
): Promise<AnalyzerResult> {
  if (!fs.existsSync(input.root) || !fs.statSync(input.root).isDirectory()) {
    throw new Error(`仓库目录不存在：${input.root}`);
  }
  const commitSha = normalizeCommitSha(options.commitSha ?? input.commitSha);
  const warnings: string[] = [];

  const source = collectSourceFiles(input.root, {
    includeExtensions: input.includeExtensions,
    maxFiles: input.maxFiles,
  });

  const contents = new Map<string, string>();
  const records = new Map<string, ImportRecord[]>();
  const locByFile = new Map<string, number>();
  let totalLoc = 0;
  let totalSymbols = 0;

  for (const file of source.files) {
    const text = readSource(file.abs) ?? "";
    contents.set(file.rel, text);
    const loc = countLoc(text);
    locByFile.set(file.rel, loc);
    totalLoc += loc;
    const extraction = extractFile(file.rel, file.lang, text);
    const fileRecords: ImportRecord[] = extraction.imports.map((imp) => ({
      file: file.rel,
      lang: file.lang,
      imp,
      confidence: confidenceOf(imp, file.lang),
      mode: ADAPTER_MODES[file.lang],
    }));
    records.set(file.rel, fileRecords);
    totalSymbols += extraction.symbols ?? countRegexSymbols(file.lang, text);
  }

  const resolveCtx = loadResolveContext(input.root);
  const goModule = readGoModule(input.root);
  const moduleScan = scanModules(input.root, source);
  const fileScan = scanFiles(input.root, source);
  const moduleGraph = buildModuleGraph(moduleScan, records, {
    ctx: resolveCtx,
    goModule,
    root: input.root,
  });
  const fileGraph = buildFileGraph(fileScan, records, {
    ctx: resolveCtx,
    goModule,
    root: input.root,
  });

  const unresolved = uniqueUnresolved(moduleGraph.unresolved);
  const cycles = cycleModuleNames(moduleGraph);
  const modules = summarizeModules(moduleGraph, (file) => locByFile.get(file) ?? null);
  const keyFiles: AnalyzerKeyFile[] = buildKeyFiles({ root: input.root, fileGraph });
  const moduleDep = buildModuleDepDiagram({ repoId: input.repoId, commitSha, graph: moduleGraph });
  const componentDep = buildComponentDiagram({ repoId: input.repoId, commitSha, graph: fileGraph });
  const sequence = buildSequenceDiagram({
    repoId: input.repoId,
    commitSha,
    fileGraph,
    sources: contents,
  });
  const flow: AnalyzerFlowStep[] = sequence.steps;
  const techStack: AnalyzerTechItem[] = inferTechStack({ root: input.root, files: source.files });

  const presentLangs = new Set<Lang>(source.files.map((file) => file.lang));
  for (const lang of ALL_LANGS) {
    if (presentLangs.has(lang) && isRegexOnly(lang)) {
      warnings.push(`regex-only adapter: ${lang}`);
    }
  }
  if (source.truncated) {
    warnings.push(
      `文件数超过 maxFiles=${input.maxFiles ?? 0}，仅分析前 ${source.files.length} 个源文件`,
    );
  }
  warnings.push(...sequence.warnings);
  if (unresolved.length > 0) {
    const sample = unresolved
      .slice(0, 3)
      .map((item) => `${item.file}:${item.line} ${item.spec}`)
      .join("; ");
    warnings.push(`unresolved imports: ${unresolved.length}（示例：${sample}）`);
  }
  if (source.files.length === 0) warnings.push("未发现可分析的源文件");

  return {
    version: ANALYZER_VERSION,
    commitSha,
    language: mainLanguage(countsByLang(source.files)),
    modules,
    cycles,
    flow,
    keyFiles,
    techStack,
    diagrams: [
      { type: "module_dep", ir: moduleDep, steps: null },
      { type: "c4_component", ir: componentDep, steps: null },
      { type: "sequence", ir: sequence.ir, steps: flow },
    ],
    metrics: {
      files: source.files.length,
      loc: totalLoc,
      symbols: totalSymbols,
      unresolvedImports: unresolved.length,
    },
    warnings,
  };
}

function countsByLang(files: ReadonlyArray<{ lang: Lang }>): Map<Lang, number> {
  const counts = new Map<Lang, number>();
  for (const file of files) counts.set(file.lang, (counts.get(file.lang) ?? 0) + 1);
  return counts;
}

function uniqueUnresolved(items: readonly UnresolvedImport[]): UnresolvedImport[] {
  const seen = new Set<string>();
  const out: UnresolvedImport[] = [];
  for (const item of items) {
    const key = `${item.file}\u0000${item.line}\u0000${item.spec}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out.sort(
    (a, b) => compareStr(a.file, b.file) || a.line - b.line || compareStr(a.spec, b.spec),
  );
}
