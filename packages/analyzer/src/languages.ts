/**
 * 语言登记表与适配器能力（迁移状态的可执行事实，docs/ANALYZER.md 与 warnings 共用）。
 *
 * 纪律（任务书）：TS/JS 用 TypeScript Compiler API 做真实 AST 解析；
 * Python / Go / Rust / Ruby 只做确定性正则，属降级适配器，必须在 warnings 里
 * 明写 `regex-only adapter: <lang>`，不允许静默假装是精确解析。
 */

export type Lang = "python" | "tsjs" | "go" | "rust" | "ruby";

export type AdapterMode = "ast" | "regex";

/** 扩展名（小写含点）-> 语言；与 Python 侧 EXT_TO_LANG 同表。 */
export const EXT_TO_LANG: Readonly<Record<string, Lang>> = {
  ".py": "python",
  ".pyi": "python",
  ".ts": "tsjs",
  ".tsx": "tsjs",
  ".js": "tsjs",
  ".jsx": "tsjs",
  ".mjs": "tsjs",
  ".cjs": "tsjs",
  ".go": "go",
  ".rs": "rust",
  ".rb": "ruby",
};

export const ALL_LANGS: readonly Lang[] = ["python", "tsjs", "go", "rust", "ruby"];

/** 适配器实现方式（不是运行期探测结果，而是本包的事实）。 */
export const ADAPTER_MODES: Readonly<Record<Lang, AdapterMode>> = {
  // TypeScript Compiler API：真正的语法树，显式 import 置信度 0.9
  tsjs: "ast",
  // 其余语言：确定性正则启发式，置信度上限 0.6
  python: "regex",
  go: "regex",
  rust: "regex",
  ruby: "regex",
};

export function langOfExt(ext: string): Lang | null {
  return EXT_TO_LANG[ext.toLowerCase()] ?? null;
}

export function langOfPath(rel: string): Lang | null {
  const base = rel.replace(/\\/g, "/").split("/").pop() ?? rel;
  const idx = base.lastIndexOf(".");
  if (idx <= 0) return null;
  return langOfExt(base.slice(idx));
}

/** 人类可读语言名（tech-stack 与 AnalyzerResult.language 共用）。 */
export const LANG_LABEL: Readonly<Record<Lang, string>> = {
  python: "Python",
  tsjs: "TypeScript/JavaScript",
  go: "Go",
  rust: "Rust",
  ruby: "Ruby",
};

/** 语言是否走正则降级（决定边/节点 confidence 与 warnings）。 */
export function isRegexOnly(lang: Lang): boolean {
  return ADAPTER_MODES[lang] === "regex";
}
