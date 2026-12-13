/**
 * 仓库扫描：确定性文件遍历 + 语言判定 + 模块单元归并。
 *
 * 模块粒度与 Python 侧 scan.py 完全一致（迁移门禁按节点 id 比一致率）：
 * - Python：最深含 __init__.py 的祖先目录为一个模块（包）；无包祖先的散文文件
 *   自成模块（id 为文件路径）。
 * - TS/JS/Go/Rust/Ruby：源文件所在目录为一个模块；仓库根目录下的散文件各自成模块。
 * 节点 id 统一为 `mod:<posix 相对路径>`（目录模块无尾斜杠，文件模块带扩展名）。
 *
 * 文件级扫描（组件图/时序图）另有 `file:<posix 相对路径>` 单元，并维护
 * 「目录 -> 入口文件」映射（Python 包导入 / TS 目录导入的落点）。
 */

import * as fs from "node:fs";
import * as nodePath from "node:path";

import { EXT_TO_LANG, type Lang } from "./languages.js";
import { compareStr, toPosix } from "./util.js";

/** 大目录/产物目录：一律跳过（分析的是源码，不是依赖与构建产物）。 */
export const IGNORED_DIR_NAMES: ReadonlySet<string> = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "__pycache__",
  ".venv",
  "venv",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  ".next",
  ".nuxt",
  "coverage",
  ".tox",
  ".eggs",
  "site-packages",
]);

const TS_INDEX_PREFS = [
  "index.ts",
  "index.tsx",
  "index.js",
  "index.jsx",
  "index.mjs",
  "index.cjs",
] as const;

export interface ScannedFile {
  /** 仓库相对 posix 路径 */
  rel: string;
  /** 绝对路径（只用于读文件，不进产物） */
  abs: string;
  lang: Lang;
  ext: string;
}

export interface ModuleUnit {
  id: string;
  label: string;
  /** posix 相对路径（目录或文件） */
  path: string;
  files: string[];
  langs: Lang[];
  isFileUnit: boolean;
}

export interface ScanResult {
  root: string;
  units: Map<string, ModuleUnit>;
  /** 源文件 rel -> unit id */
  fileToUnit: Map<string, string>;
  /** 目录 rel -> unit id（目录模块 / 包入口 / index 文件） */
  unitOfDir: Map<string, string>;
  /** 本次扫描的源文件（rel 排序） */
  files: ScannedFile[];
}

export interface ScanOptions {
  includeExtensions?: readonly string[];
  maxFiles?: number;
}

export interface SourceScan {
  files: ScannedFile[];
  /** 被 maxFiles 截断时为 true */
  truncated: boolean;
  /** 仓库里所有文件（含非源码），用于 __init__.py / index.* 存在性判断 */
  allFiles: ReadonlySet<string>;
}

export function readSource(abs: string): string | null {
  try {
    return fs.readFileSync(abs, "utf8");
  } catch {
    return null;
  }
}

/**
 * `os.walk` 的确定性版本：目录按名字排序，深度优先；跳过隐藏目录与
 * IGNORED_DIR_NAMES。返回仓库相对 posix 路径。
 */
export function walkRepository(root: string): string[] {
  const out: string[] = [];
  const visit = (absDir: string, relDir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => compareStr(a.name, b.name));
    const subdirs: Array<{ abs: string; rel: string }> = [];
    for (const entry of entries) {
      const rel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || IGNORED_DIR_NAMES.has(entry.name)) continue;
        subdirs.push({ abs: nodePath.join(absDir, entry.name), rel });
      } else if (entry.isFile()) {
        out.push(rel);
      }
    }
    for (const sub of subdirs) visit(sub.abs, sub.rel);
  };
  visit(root, "");
  return out;
}

export function collectSourceFiles(root: string, options: ScanOptions = {}): SourceScan {
  const allFiles = walkRepository(root);
  const allowed = options.includeExtensions
    ? new Set(options.includeExtensions.map((ext) => ext.toLowerCase()))
    : null;
  const files: ScannedFile[] = [];
  for (const rel of allFiles) {
    const base = rel.split("/").pop() ?? rel;
    const idx = base.lastIndexOf(".");
    if (idx <= 0) continue;
    const ext = base.slice(idx).toLowerCase();
    const lang = EXT_TO_LANG[ext];
    if (!lang) continue;
    if (allowed && !allowed.has(ext)) continue;
    files.push({ rel, abs: nodePath.join(root, rel), lang, ext });
  }
  files.sort((a, b) => compareStr(a.rel, b.rel));
  const maxFiles = options.maxFiles;
  const truncated = typeof maxFiles === "number" && maxFiles > 0 && files.length > maxFiles;
  const kept = truncated && maxFiles ? files.slice(0, maxFiles) : files;
  return { files: kept, truncated: Boolean(truncated), allFiles: new Set(allFiles) };
}

function addUnit(scan: ScanResult, unit: ModuleUnit): void {
  // langs 只做成员判断（confidence 判定），排序去重保证可复现
  unit.langs = [...new Set(unit.langs)].sort(compareStr) as ModuleUnit["langs"];
  scan.units.set(unit.id, unit);
  if (!unit.isFileUnit) scan.unitOfDir.set(unit.path, unit.id);
  for (const file of unit.files) scan.fileToUnit.set(file, unit.id);
}

function newUnit(id: string, label: string, pathValue: string, isFileUnit: boolean): ModuleUnit {
  return { id, label, path: pathValue, files: [], langs: [], isFileUnit };
}

function parentDirs(rel: string): string[] {
  const parts = rel.split("/");
  parts.pop();
  const out: string[] = [];
  for (let i = parts.length; i > 0; i -= 1) out.push(parts.slice(0, i).join("/"));
  return out;
}

/** 模块粒度的扫描（模块依赖图 / modules 产物）。 */
export function scanModules(root: string, source: SourceScan): ScanResult {
  const scan: ScanResult = {
    root,
    units: new Map(),
    fileToUnit: new Map(),
    unitOfDir: new Map(),
    files: source.files,
  };
  const packageDirs = new Set<string>();
  for (const file of source.files) {
    if (file.lang !== "python") continue;
    for (const dir of parentDirs(file.rel)) {
      if (source.allFiles.has(`${dir}/__init__.py`)) packageDirs.add(dir);
    }
  }

  const pythonUnits = new Map<string, ModuleUnit>();
  const otherUnits = new Map<string, ModuleUnit>();
  for (const file of source.files) {
    const parts = file.rel.split("/");
    if (file.lang === "python") {
      let pkg: string | null = null;
      for (const dir of parentDirs(file.rel)) {
        if (packageDirs.has(dir)) {
          pkg = dir;
          break;
        }
      }
      if (pkg === null) {
        const unitId = `mod:${file.rel}`;
        let unit = pythonUnits.get(unitId);
        if (!unit) {
          // Python Path.stem 口径：去掉最后一个后缀（foo.py -> foo, a.tar.py -> a.tar）
          unit = newUnit(unitId, parts[parts.length - 1].replace(/\.[^.]+$/, ""), file.rel, true);
          pythonUnits.set(unitId, unit);
        }
        unit.files.push(file.rel);
        unit.langs.push(file.lang);
      } else {
        const unitId = `mod:${pkg}`;
        let unit = pythonUnits.get(unitId);
        if (!unit) {
          const seg = pkg.split("/");
          unit = newUnit(unitId, seg[seg.length - 1], pkg, false);
          pythonUnits.set(unitId, unit);
        }
        unit.files.push(file.rel);
        unit.langs.push(file.lang);
      }
      continue;
    }

    const dir = parts.length > 1 ? parts.slice(0, -1).join("/") : "";
    if (dir === "") {
      const unitId = `mod:${file.rel}`;
      let unit = otherUnits.get(unitId);
      if (!unit) {
        unit = newUnit(unitId, parts[parts.length - 1].replace(/\.[^.]+$/, ""), file.rel, true);
        otherUnits.set(unitId, unit);
      }
      unit.files.push(file.rel);
      unit.langs.push(file.lang);
    } else {
      const unitId = `mod:${dir}`;
      let unit = otherUnits.get(unitId);
      if (!unit) {
        const seg = dir.split("/");
        unit = newUnit(unitId, seg[seg.length - 1], dir, false);
        otherUnits.set(unitId, unit);
      }
      unit.files.push(file.rel);
      unit.langs.push(file.lang);
    }
  }

  for (const id of [...pythonUnits.keys()].sort(compareStr)) addUnit(scan, pythonUnits.get(id)!);
  for (const id of [...otherUnits.keys()].sort(compareStr)) addUnit(scan, otherUnits.get(id)!);
  return scan;
}

/** 文件粒度的扫描（组件图 / 时序图）。 */
export function scanFiles(root: string, source: SourceScan): ScanResult {
  const scan: ScanResult = {
    root,
    units: new Map(),
    fileToUnit: new Map(),
    unitOfDir: new Map(),
    files: source.files,
  };
  for (const file of source.files) {
    const base = file.rel.split("/").pop() ?? file.rel;
    const unitId = `file:${file.rel}`;
    const unit = newUnit(unitId, base.replace(/\.[^.]+$/, ""), file.rel, true);
    unit.files.push(file.rel);
    unit.langs.push(file.lang);
    addUnit(scan, unit);
  }
  const dirs = [...new Set([...scan.fileToUnit.keys()].map((rel) => rel.split("/").slice(0, -1).join("/")))]
    .filter((dir) => dir !== "")
    .sort(compareStr);
  for (const dir of dirs) {
    const init = `${dir}/__init__.py`;
    if (scan.fileToUnit.has(init)) {
      scan.unitOfDir.set(dir, scan.fileToUnit.get(init)!);
      continue;
    }
    for (const pref of TS_INDEX_PREFS) {
      const cand = `${dir}/${pref}`;
      if (scan.fileToUnit.has(cand)) {
        scan.unitOfDir.set(dir, scan.fileToUnit.get(cand)!);
        break;
      }
    }
  }
  return scan;
}

/** LOC（物理行数，末尾换行不算空行）。 */
export function countLoc(source: string): number {
  if (source === "") return 0;
  const lines = source.split(/\r\n|\r|\n/);
  return source.endsWith("\n") || source.endsWith("\r") ? lines.length - 1 : lines.length;
}

/** 无 AST 语言的符号数（def/class/fn/...），确定性正则。 */
export function countRegexSymbols(lang: Lang, source: string): number {
  let re: RegExp;
  switch (lang) {
    case "python":
      re = /^[ \t]*(?:async[ \t]+)?(?:def|class)[ \t]+[A-Za-z_]/gm;
      break;
    case "go":
      re = /^[ \t]*(?:func|type)[ \t]+[A-Za-z_]/gm;
      break;
    case "rust":
      re = /^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?(?:fn|struct|enum|trait|impl|mod)[ \t]+[A-Za-z_]/gm;
      break;
    case "ruby":
      re = /^[ \t]*(?:def|class|module)[ \t]+[A-Za-z_]/gm;
      break;
    default:
      return 0;
  }
  return source.match(re)?.length ?? 0;
}

export function isEntryFilePath(rel: string): boolean {
  const base = rel.split("/").pop() ?? rel;
  const idx = base.lastIndexOf(".");
  if (idx <= 0) return false;
  const ext = base.slice(idx + 1).toLowerCase();
  if (!["py", "ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(ext)) return false;
  return ENTRY_STEMS.has(base.slice(0, idx).toLowerCase());
}

const ENTRY_STEMS = new Set([
  "main",
  "cli",
  "__main__",
  "server",
  "bootstrap",
  "app",
  "index",
  "wsgi",
  "asgi",
]);

/** 仓库相对路径的目录名（根目录为 "."）。 */
export function dirOf(rel: string): string {
  const parts = toPosix(rel).split("/");
  parts.pop();
  return parts.length === 0 ? "." : parts.join("/");
}
