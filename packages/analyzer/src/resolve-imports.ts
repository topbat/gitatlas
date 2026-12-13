/**
 * import 提取与解析 —— 迁移纪律的落点：
 *
 * - TS/JS 走 TypeScript Compiler API（真实语法树），mode="ast"，边置信度 0.9；
 * - Python / Go / Rust / Ruby 只做确定性正则（mode="regex"），置信度上限 0.6，
 *   出现在 warnings 里（`regex-only adapter: <lang>`）；
 * - 解析规约符 -> 模块单元 id 的规则与 Python 侧 resolve.py 逐函数对齐
 *   （迁移门禁按 id 与边三元组比一致率，差一个 `/index` 就会掉分）；
 * - 解析不了的内部 import 必须计入 `unresolvedImports`，绝不静默。
 */

import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";

import type { ResolveContext } from "./aliases.js";
import { ADAPTER_MODES, type AdapterMode, type Lang } from "./languages.js";
import type { ScanResult } from "./scan.js";
import { dirname, extname, joinPath, normpath, splitPath } from "./util.js";

export interface PyImport {
  type: "python";
  kind: "import" | "from";
  /** 点分模块路径；`from . import x` 时为 null */
  module: string | null;
  names: string[];
  /** 相对导入层级（PEP 328） */
  level: number;
  line: number;
}

export interface RawImport {
  type: "raw";
  spec: string;
  line: number;
  dynamic: boolean;
  /** 语言内变体，如 Ruby 的 require / require_relative */
  flavor: string;
}

export type ExtractedImport = PyImport | RawImport;

export interface ImportRecord {
  file: string;
  lang: Lang;
  imp: ExtractedImport;
  confidence: number;
  mode: AdapterMode;
}

export interface FileExtraction {
  imports: ExtractedImport[];
  /** AST 能数出来的符号数；null 表示交由正则统计 */
  symbols: number | null;
}

export function confidenceOf(imp: ExtractedImport, lang: Lang): number {
  if (imp.type === "python") return 0.9;
  if (imp.dynamic || ADAPTER_MODES[lang] === "regex") return 0.6;
  return 0.9;
}

// ---------------------------------------------------------------------------
// TS / JS：TypeScript Compiler API
// ---------------------------------------------------------------------------

function scriptKindFor(rel: string): ts.ScriptKind {
  const ext = extname(rel);
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function countTsSymbols(sourceFile: ts.SourceFile): number {
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isModuleDeclaration(node)
    ) {
      count += 1;
    } else if (ts.isVariableDeclaration(node)) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return count;
}

function extractTsImports(rel: string, source: string): FileExtraction {
  const sourceFile = ts.createSourceFile(
    rel,
    source,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ false,
    scriptKindFor(rel),
  );
  const imports: ExtractedImport[] = [];
  const push = (spec: string, node: ts.Node, dynamic = false): void => {
    if (spec === "") return;
    const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    imports.push({ type: "raw", spec, line, dynamic, flavor: "import" });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteralLike(spec)) push(spec.text, node);
    } else if (ts.isImportEqualsDeclaration(node)) {
      const ref = node.moduleReference;
      if (ts.isExternalModuleReference(ref) && ts.isStringLiteralLike(ref.expression)) {
        push(ref.expression.text, node);
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && (callee.text === "require" || callee.text === "import")) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) push(arg.text, node, callee.text === "import");
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { imports, symbols: countTsSymbols(sourceFile) };
}

// ---------------------------------------------------------------------------
// Python：确定性正则（regex-only adapter）
// ---------------------------------------------------------------------------

const PY_FROM_RE =
  /^[ \t]*from[ \t]+(\.*)([A-Za-z_][\w.]*)?[ \t]+import[ \t]+(\([\s\S]*?\)|[^\r\n]+)/gm;
const PY_IMPORT_RE = /^[ \t]*import[ \t]+([^\r\n#]+)/gm;

function lineAt(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

function stripPythonComment(text: string): string {
  const idx = text.indexOf("#");
  return (idx < 0 ? text : text.slice(0, idx)).trim();
}

function parseImportedNames(raw: string): string[] {
  let body = raw.trim();
  if (body.startsWith("(")) body = body.slice(1);
  if (body.endsWith(")")) body = body.slice(0, -1);
  const names: string[] = [];
  for (const rawPart of body.split(",")) {
    // 行内注释不是导入名：ast 侧解析不到注释，这里也要先剥离
    const part = rawPart.includes("#") ? rawPart.slice(0, rawPart.indexOf("#")) : rawPart;
    const token = part.trim();
    if (token === "" || token === "*") continue;
    const name = token.split(/\s+as\s+/)[0].trim();
    if (/^[A-Za-z_][\w]*$/.test(name)) names.push(name);
  }
  return names;
}

function extractPythonImports(source: string): FileExtraction {
  const withPos: Array<{ pos: number; imp: ExtractedImport }> = [];

  // import a.b as c, d.e
  for (const match of source.matchAll(PY_IMPORT_RE)) {
    const start = match.index ?? 0;
    const body = stripPythonComment(match[1]);
    for (const part of body.split(",")) {
      const name = part.trim().split(/\s+as\s+/)[0].trim();
      if (!/^[A-Za-z_][\w.]*$/.test(name)) continue;
      withPos.push({
        pos: start,
        imp: {
          type: "python",
          kind: "import",
          module: name,
          names: [],
          level: 0,
          line: lineAt(source, start),
        },
      });
    }
  }

  // from .a.b import c, d / from . import x / from .a import (b, c)
  for (const match of source.matchAll(PY_FROM_RE)) {
    const start = match.index ?? 0;
    const level = match[1].length;
    const module = match[2] ?? "";
    const names = parseImportedNames(match[3]);
    withPos.push({
      pos: start,
      imp: {
        type: "python",
        kind: "from",
        module: module === "" ? null : module,
        names,
        level,
        line: lineAt(source, start),
      },
    });
  }

  // 源码顺序（同一行保持语句顺序），保证证据行与去重结果可复现
  withPos.sort((a, b) => a.pos - b.pos);
  return { imports: withPos.map((entry) => entry.imp), symbols: null };
}

// ---------------------------------------------------------------------------
// Go / Rust / Ruby：确定性正则（与 Python 侧 regex_fallback.py 同口径）
// ---------------------------------------------------------------------------

const GO_LINE_RE = /^[ \t]*(?:import|_[ \t]+)[ \t]+(?:[\w.]+[ \t]+)?"([^"]+)"/gm;
const GO_BLOCK_RE = /import\s*\(([^)]*)\)/gs;
const GO_BLOCK_STR_RE = /"([^"]+)"/g;
const RUST_USE_RE = /^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?use[ \t]+([\w:]+)/gm;
const RUST_MOD_RE = /^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?mod[ \t]+(\w+)[ \t]*;/gm;
const RUBY_RE = /^[ \t]*require(_relative)?[ \t]+['"]([^'"]+)['"]/gm;

function extractGoImports(source: string): FileExtraction {
  const imports: ExtractedImport[] = [];
  for (const match of source.matchAll(GO_LINE_RE)) {
    const start = match.index ?? 0;
    imports.push({
      type: "raw",
      spec: match[1],
      line: lineAt(source, start),
      dynamic: false,
      flavor: "import",
    });
  }
  for (const match of source.matchAll(GO_BLOCK_RE)) {
    const block = match[1];
    const blockStart = (match.index ?? 0) + (match[0].length - block.length - 1);
    for (const str of block.matchAll(GO_BLOCK_STR_RE)) {
      const offset = blockStart + (str.index ?? 0);
      imports.push({
        type: "raw",
        spec: str[1],
        line: lineAt(source, offset),
        dynamic: false,
        flavor: "import",
      });
    }
  }
  return { imports, symbols: null };
}

function extractRustImports(source: string): FileExtraction {
  const imports: ExtractedImport[] = [];
  for (const match of source.matchAll(RUST_USE_RE)) {
    const parts = match[1].split("::");
    const spec = parts.length > 1 ? parts.slice(0, 2).join("::") : parts[0];
    imports.push({
      type: "raw",
      spec,
      line: lineAt(source, match.index ?? 0),
      dynamic: false,
      flavor: "use",
    });
  }
  for (const match of source.matchAll(RUST_MOD_RE)) {
    imports.push({
      type: "raw",
      spec: `mod::${match[1]}`,
      line: lineAt(source, match.index ?? 0),
      dynamic: false,
      flavor: "mod",
    });
  }
  return { imports, symbols: null };
}

function extractRubyImports(source: string): FileExtraction {
  const imports: ExtractedImport[] = [];
  for (const match of source.matchAll(RUBY_RE)) {
    const relative = match[1] !== undefined;
    imports.push({
      type: "raw",
      spec: match[2],
      line: lineAt(source, match.index ?? 0),
      dynamic: false,
      flavor: relative ? "require_relative" : "require",
    });
  }
  return { imports, symbols: null };
}

export function extractFile(rel: string, lang: Lang, source: string): FileExtraction {
  switch (lang) {
    case "tsjs":
      return extractTsImports(rel, source);
    case "python":
      return extractPythonImports(source);
    case "go":
      return extractGoImports(source);
    case "rust":
      return extractRustImports(source);
    case "ruby":
      return extractRubyImports(source);
  }
}

// ---------------------------------------------------------------------------
// 解析：规约符 -> 单元 id
// ---------------------------------------------------------------------------

function parts(rel: string): string[] {
  return splitPath(rel);
}

/** 从 dirRel 向上找最近的目录模块（含自身）。 */
export function deepestUnitForDir(scan: ScanResult, dirRel: string): string | null {
  const list = parts(dirRel);
  for (let i = list.length; i > 0; i -= 1) {
    const cand = list.slice(0, i).join("/");
    const uid = scan.unitOfDir.get(cand);
    if (uid !== undefined) return uid;
  }
  return null;
}

/** workspace 包根 -> 包内主模块：包根自身、唯一子模块、src/lib 约定、祖先回退。 */
export function deepestUnitForPackage(scan: ScanResult, dirRel: string): string | null {
  const uid = scan.unitOfDir.get(dirRel);
  if (uid !== undefined) return uid;
  const prefix = `${dirRel}/`;
  const subs = [...scan.unitOfDir.keys()].filter((dir) => dir.startsWith(prefix));
  if (subs.length === 1) return scan.unitOfDir.get(subs[0]) ?? null;
  for (const preferred of ["src", "lib"]) {
    const cand = scan.unitOfDir.get(`${dirRel}/${preferred}`);
    if (cand !== undefined) return cand;
  }
  return deepestUnitForDir(scan, dirRel);
}

function pyPackageParts(scan: ScanResult, fileRel: string): string[] {
  const uid = scan.fileToUnit.get(fileRel);
  if (uid === undefined) return [];
  const unit = scan.units.get(uid);
  if (!unit) return [];
  const base = unit.isFileUnit ? (unit.path.includes("/") ? dirname(unit.path) : ".") : unit.path;
  return parts(base);
}

function resolveDotted(scan: ScanResult, list: string[]): string | null {
  for (let i = list.length; i > 0; i -= 1) {
    const dotted = list.slice(0, i).join("/");
    const dirHit = scan.unitOfDir.get(dotted);
    if (dirHit !== undefined) return dirHit;
    const fileHit = scan.fileToUnit.get(`${dotted}.py`);
    if (fileHit !== undefined) return fileHit;
  }
  return null;
}

export function resolvePython(
  imp: PyImport,
  fileRel: string,
  scan: ScanResult,
): { unitId: string | null; heuristic: boolean } {
  const pkgParts = pyPackageParts(scan, fileRel);
  if (imp.kind === "import") {
    const list = (imp.module ?? "").split(".").filter((p) => p !== "");
    return { unitId: resolveDotted(scan, list), heuristic: false };
  }
  if (imp.level > 0) {
    const ups = imp.level - 1;
    const base = ups > 0 ? pkgParts.slice(0, Math.max(0, pkgParts.length - ups)) : pkgParts;
    if (imp.module) {
      const list = [...base, ...imp.module.split(".").filter((p) => p !== "")];
      return { unitId: resolveDotted(scan, list), heuristic: false };
    }
    for (const name of imp.names) {
      if (name === "*") continue;
      const hit = resolveDotted(scan, [...base, name]);
      if (hit !== null && hit !== scan.fileToUnit.get(fileRel)) {
        return { unitId: hit, heuristic: false };
      }
    }
    return { unitId: null, heuristic: false };
  }
  const list = (imp.module ?? "").split(".").filter((p) => p !== "");
  const first = imp.names.find((name) => name !== "*");
  if (first !== undefined) {
    const hit = resolveDotted(scan, [...list, first]);
    if (hit !== null) return { unitId: hit, heuristic: false };
  }
  return { unitId: resolveDotted(scan, list), heuristic: false };
}

const TS_EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"] as const;
const TS_INDEX = TS_EXTS.map((ext) => `/index${ext}`);
const TS_EXT_MAP: Record<string, string> = {
  ".js": ".ts",
  ".mjs": ".mts",
  ".cjs": ".cts",
  ".jsx": ".tsx",
};

function probeCandidates(scan: ScanResult, rel: string): string | null {
  const list = parts(rel);
  for (let i = list.length; i > 0; i -= 1) {
    const cand = list.slice(0, i).join("/");
    const dirHit = scan.unitOfDir.get(cand);
    if (dirHit !== undefined) return dirHit;
    for (const ext of TS_EXTS) {
      const hit = scan.fileToUnit.get(cand + ext);
      if (hit !== undefined) return hit;
    }
    for (const idx of TS_INDEX) {
      const hit = scan.fileToUnit.get(cand + idx);
      if (hit !== undefined) return hit;
    }
    // TS ESM 约定：源码里写 "./server.js" 实际指向 "./server.ts"
    const slash = cand.lastIndexOf("/");
    const base = slash < 0 ? cand : cand.slice(slash + 1);
    const dot = base.lastIndexOf(".");
    const ext = dot <= 0 ? "" : base.slice(dot).toLowerCase();
    if (ext in TS_EXT_MAP) {
      const stem = dot <= 0 ? cand : cand.slice(0, cand.length - (base.length - dot));
      for (const tsExt of [TS_EXT_MAP[ext], ".tsx"]) {
        const hit = scan.fileToUnit.get(stem + tsExt);
        if (hit !== undefined) return hit;
      }
    }
  }
  return null;
}

function workspaceMatch(ctx: ResolveContext, spec: string): string | null {
  const direct = ctx.workspaceDirs.get(spec);
  if (direct !== undefined) return direct;
  const names = [...ctx.workspaceDirs.keys()].sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (spec.startsWith(`${name}/`)) {
      const sub = spec.slice(name.length + 1);
      return joinPath(ctx.workspaceDirs.get(name)!, sub);
    }
  }
  return null;
}

function aliasMatch(
  ctx: ResolveContext,
  fileRel: string,
  spec: string,
  scan: ScanResult,
): string | null {
  for (const rule of ctx.tsAliases) {
    // 与 Python 侧同口径：project 为 "." 时该规则不生效（已知差异，见 docs/ANALYZER.md）
    if (!fileRel.startsWith(`${rule.project}/`)) continue;
    if (rule.alias.endsWith("*")) {
      const prefix = rule.alias.slice(0, -1);
      if (!spec.startsWith(prefix)) continue;
      const rest = spec.slice(prefix.length);
      for (const target of rule.targets) {
        const tdir = target.endsWith("*") ? `${target.slice(0, -1)}${rest}` : `${target}/${rest}`;
        const hit = probeCandidates(scan, tdir);
        if (hit !== null) return hit;
      }
    } else if (spec === rule.alias) {
      for (const target of rule.targets) {
        const hit = probeCandidates(scan, target);
        if (hit !== null) return hit;
      }
    }
  }
  return null;
}

export function resolveTsjs(
  spec: string,
  fileRel: string,
  scan: ScanResult,
  ctx?: ResolveContext,
): { unitId: string | null; heuristic: boolean } {
  if (spec.startsWith(".")) {
    const base = dirname(fileRel);
    const target = normpath(base === "" ? spec : `${base}/${spec}`);
    return { unitId: probeCandidates(scan, target), heuristic: false };
  }
  if (ctx) {
    const pkgDir = workspaceMatch(ctx, spec);
    if (pkgDir !== null) {
      const hit = probeCandidates(scan, pkgDir);
      return { unitId: hit ?? deepestUnitForPackage(scan, pkgDir), heuristic: false };
    }
    const aliasHit = aliasMatch(ctx, fileRel, spec, scan);
    if (aliasHit !== null) return { unitId: aliasHit, heuristic: false };
  }
  return { unitId: null, heuristic: false };
}

export function readGoModule(root: string): string | null {
  const file = path.join(root, "go.mod");
  try {
    for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith("module ")) return line.slice("module ".length).trim();
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveGo(
  spec: string,
  scan: ScanResult,
  goModule: string | null,
): { unitId: string | null; heuristic: boolean } {
  if (goModule && spec.startsWith(goModule)) {
    const rel = spec.slice(goModule.length).replace(/^\//, "");
    if (rel === "") return { unitId: null, heuristic: false };
    return { unitId: deepestUnitForDir(scan, rel), heuristic: false };
  }
  let best: { len: number; uid: string } | null = null;
  for (const [dir, uid] of scan.unitOfDir) {
    if (spec === dir || spec.endsWith(`/${dir}`)) {
      if (best === null || dir.length > best.len) best = { len: dir.length, uid };
    }
  }
  // 无 go.mod（或路径不在本 module 内）：最长后缀启发式，置信度 0.6
  return best ? { unitId: best.uid, heuristic: true } : { unitId: null, heuristic: false };
}

function resolveRustCandidate(scan: ScanResult, cand: string): string | null {
  const normalized = normpath(cand);
  if (normalized === "." || normalized === "") return null;
  const dirHit = scan.unitOfDir.get(normalized);
  if (dirHit !== undefined) return dirHit;
  for (const suffix of [".rs", "/mod.rs"]) {
    const hit = scan.fileToUnit.get(normalized + suffix);
    if (hit !== undefined) return hit;
  }
  return deepestUnitForDir(scan, normalized);
}

export function resolveRust(
  spec: string,
  fileRel: string,
  scan: ScanResult,
  root: string,
): { unitId: string | null; heuristic: boolean } {
  const crateRoot = isDirectory(path.join(root, "src")) ? "src" : "";
  const sep = spec.indexOf("::");
  const head = sep < 0 ? spec : spec.slice(0, sep);
  const rest = sep < 0 ? "" : spec.slice(sep + 2);

  if (head === "mod") {
    const base = dirname(fileRel);
    const cand = rest === "" ? base : joinPath(base, rest);
    return { unitId: resolveRustCandidate(scan, cand), heuristic: false };
  }
  if (head === "crate" || head === "self" || head === "super") {
    let base: string;
    if (head === "crate") base = crateRoot;
    else if (head === "self") base = dirname(fileRel);
    else base = dirname(dirname(fileRel));
    const cand = rest === "" ? base : joinPath(base, rest);
    return { unitId: resolveRustCandidate(scan, cand), heuristic: false };
  }
  return { unitId: null, heuristic: false };
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function resolveRubyCandidate(scan: ScanResult, cand: string): string | null {
  const dirHit = scan.unitOfDir.get(cand);
  if (dirHit !== undefined) return dirHit;
  const fileHit = scan.fileToUnit.get(`${cand}.rb`);
  if (fileHit !== undefined) return fileHit;
  return deepestUnitForDir(scan, cand);
}

export function resolveRuby(
  spec: string,
  fileRel: string,
  scan: ScanResult,
  relative: boolean,
): { unitId: string | null; heuristic: boolean } {
  if (relative) {
    const base = dirname(fileRel);
    const cand = normpath(base === "" ? spec : `${base}/${spec}`);
    return { unitId: resolveRubyCandidate(scan, cand), heuristic: false };
  }
  // 顶层 require：内部命中按启发式计（0.6）
  const hit = resolveRubyCandidate(scan, spec);
  return hit !== null ? { unitId: hit, heuristic: true } : { unitId: null, heuristic: false };
}

export interface ResolveDeps {
  scan: ScanResult;
  ctx?: ResolveContext;
  goModule: string | null;
  root: string;
}

/** 按源文件语言分发（与 Python 侧 resolve_raw 一致）。 */
export function resolveImport(
  rec: ImportRecord,
  deps: ResolveDeps,
): { unitId: string | null; heuristic: boolean } {
  const { scan } = deps;
  if (rec.imp.type === "python") return resolvePython(rec.imp, rec.file, scan);
  switch (rec.lang) {
    case "tsjs":
      return resolveTsjs(rec.imp.spec, rec.file, scan, deps.ctx);
    case "go":
      return resolveGo(rec.imp.spec, scan, deps.goModule);
    case "rust":
      return resolveRust(rec.imp.spec, rec.file, scan, deps.root);
    case "ruby":
      return resolveRuby(rec.imp.spec, rec.file, scan, rec.imp.flavor === "require_relative");
    default:
      return { unitId: null, heuristic: false };
  }
}

/**
 * 这条 import 是否「本来指向仓库内部」。用于 unresolvedImports 的诚实计数：
 * 外部依赖（react / fastapi / zod）不算解析失败，内部意图却解析不到才算。
 */
export function isInternalIntent(rec: ImportRecord, deps: ResolveDeps): boolean {
  const { scan } = deps;
  const imp = rec.imp;
  if (imp.type === "python") {
    if (imp.level > 0) return true;
    const list = (imp.module ?? "").split(".").filter((p) => p !== "");
    if (list.length === 0) return false;
    const top = list[0];
    return scan.unitOfDir.has(top) || scan.fileToUnit.has(`${top}.py`) || scan.fileToUnit.has(top);
  }
  switch (rec.lang) {
    case "tsjs": {
      if (imp.spec.startsWith(".")) return true;
      if (!deps.ctx) return false;
      if (workspaceMatch(deps.ctx, imp.spec) !== null) return true;
      return deps.ctx.tsAliases.some((rule) => {
        // project "." 的 paths 不参与解析（与 Python 侧同口径），因此也不算内部意图
        if (rule.project === "." || !rec.file.startsWith(`${rule.project}/`)) return false;
        if (rule.alias.endsWith("*")) return imp.spec.startsWith(rule.alias.slice(0, -1));
        return imp.spec === rule.alias;
      });
    }
    case "go":
      return deps.goModule !== null && imp.spec.startsWith(deps.goModule);
    case "rust":
      return /^(?:mod|crate|self|super)::/.test(imp.spec);
    case "ruby":
      return imp.flavor === "require_relative";
    default:
      return false;
  }
}

/** 未解析但属于内部意图的 import（用于 warnings 的样例展示）。 */
export interface UnresolvedImport {
  file: string;
  line: number;
  spec: string;
  lang: Lang;
}

export function specOf(imp: ExtractedImport): string {
  if (imp.type === "python") {
    const dots = ".".repeat(imp.level);
    return `${dots}${imp.module ?? ""}${imp.kind === "from" ? " (from)" : ""}`.trim();
  }
  return imp.spec;
}
