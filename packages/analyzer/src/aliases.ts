/**
 * TS/JS 裸说明符的确定性解析上下文（全部来自仓库显式声明，无启发猜测）：
 * - pnpm/npm workspace：pnpm-workspace.yaml 的 packages 列表（或 package.json
 *   "workspaces"），每个包的 package.json "name" -> 包目录；
 * - tsconfig*.json compilerOptions.paths：别名前缀 -> 相对目标目录。
 * 与 Python 侧 aliases.py 同口径——经这些映射解析出的边仍算显式（0.9）。
 */

import * as fs from "node:fs";
import * as nodePath from "node:path";

import { basename, compareStr, joinPath, normpath, splitPath, toPosix } from "./util.js";

export interface AliasRule {
  /** tsconfig 所在目录（仓库相对 posix，根为 "."） */
  project: string;
  /** 别名前缀；尾部 "*" 表示通配 */
  alias: string;
  /** 目标（仓库相对 posix，可能含 "*"） */
  targets: string[];
}

export interface ResolveContext {
  workspaceDirs: Map<string, string>;
  tsAliases: AliasRule[];
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function workspaceGlobs(root: string): string[] {
  const globs: string[] = [];
  const pkgJson = nodePath.join(root, "package.json");
  if (fs.existsSync(pkgJson)) {
    const data = readJson(pkgJson);
    if (isRecord(data)) {
      const ws = data.workspaces;
      if (Array.isArray(ws)) {
        for (const g of ws) if (typeof g === "string") globs.push(g);
      } else if (isRecord(ws) && Array.isArray(ws.packages)) {
        for (const g of ws.packages) if (typeof g === "string") globs.push(g);
      }
    }
  }
  const pnpmWs = nodePath.join(root, "pnpm-workspace.yaml");
  if (fs.existsSync(pnpmWs) && globs.length === 0) {
    // 最小 yaml 解析：仅支持 "packages:" 下的 "- glob" 列表（pnpm 标准写法）
    let inPackages = false;
    try {
      for (const raw of fs.readFileSync(pnpmWs, "utf8").split(/\r?\n/)) {
        const line = raw.replace(/\s+$/, "");
        if (line === "packages:") {
          inPackages = true;
          continue;
        }
        if (inPackages) {
          const s = line.trim();
          if (s.startsWith("- ")) globs.push(s.slice(2).trim().replace(/^['"]|['"]$/g, ""));
          else if (s !== "" && !s.startsWith("#")) inPackages = false;
        }
      }
    } catch {
      // 读不到 workspace 就退化为「全部裸包名都是外部依赖」
    }
  }
  return globs;
}

/** 单层 glob（`apps/*`）：不用第三方 glob，减少不确定性。 */
function expandGlob(root: string, pattern: string): string[] {
  const parts = splitPath(pattern);
  let current = [""];
  for (const part of parts) {
    const next: string[] = [];
    for (const base of current) {
      const dirAbs = nodePath.join(root, base);
      if (part.includes("*")) {
        const re = new RegExp(`^${part.split("*").map(escapeRe).join(".*")}$`);
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(dirAbs, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries.sort((a, b) => compareStr(a.name, b.name))) {
          if (!entry.isDirectory()) continue;
          if (re.test(entry.name)) next.push(base === "" ? entry.name : `${base}/${entry.name}`);
        }
      } else {
        const rel = base === "" ? part : `${base}/${part}`;
        if (fs.existsSync(nodePath.join(root, rel))) next.push(rel);
      }
    }
    current = next;
  }
  return current;
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function packageName(dirAbs: string): string | null {
  const pj = nodePath.join(dirAbs, "package.json");
  if (!fs.existsSync(pj)) return null;
  const data = readJson(pj);
  if (!isRecord(data)) return null;
  const name = data.name;
  return typeof name === "string" && name !== "" ? name : null;
}

function walkTsconfigs(root: string): string[] {
  const out: string[] = [];
  const visit = (abs: string, rel: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => compareStr(a.name, b.name));
    const subdirs: Array<{ abs: string; rel: string }> = [];
    for (const entry of entries) {
      const entryRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        // 与 Python 侧 _walk_sorted 同口径：只跳过隐藏目录与 node_modules
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        subdirs.push({ abs: nodePath.join(abs, entry.name), rel: entryRel });
      } else if (entry.isFile() && entry.name.startsWith("tsconfig") && entry.name.endsWith(".json")) {
        out.push(entryRel);
      }
    }
    for (const sub of subdirs) visit(sub.abs, sub.rel);
  };
  visit(root, "");
  return out;
}

export function loadResolveContext(root: string): ResolveContext {
  const ctx: ResolveContext = { workspaceDirs: new Map(), tsAliases: [] };
  for (const pattern of workspaceGlobs(root)) {
    for (const rel of expandGlob(root, pattern)) {
      const abs = nodePath.join(root, rel);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      if (!stat.isDirectory()) continue;
      const name = packageName(abs);
      if (name) ctx.workspaceDirs.set(name, toPosix(rel));
    }
  }

  for (const tsconfig of walkTsconfigs(root)) {
    const data = readJson(nodePath.join(root, tsconfig));
    if (!isRecord(data)) continue;
    const compilerOptions = isRecord(data.compilerOptions) ? data.compilerOptions : null;
    const paths = compilerOptions ? compilerOptions.paths : null;
    if (!isRecord(paths)) continue;
    const projectDir = normpath(tsconfig.split("/").slice(0, -1).join("/"));
    for (const [alias, targets] of Object.entries(paths)) {
      if (!Array.isArray(targets)) continue;
      const targetRels: string[] = [];
      for (const target of targets) {
        if (typeof target !== "string") continue;
        targetRels.push(joinPath(projectDir === "." ? "" : projectDir, target));
      }
      if (targetRels.length > 0) {
        ctx.tsAliases.push({ project: projectDir, alias, targets: targetRels });
      }
    }
  }
  // 长前缀优先（与 Python 侧同一排序；等长保持声明顺序）
  ctx.tsAliases = ctx.tsAliases
    .map((rule, index) => ({ rule, index }))
    .sort(
      (a, b) =>
        b.rule.alias.replace(/\*$/, "").length - a.rule.alias.replace(/\*$/, "").length ||
        a.index - b.index,
    )
    .map((entry) => entry.rule);
  return ctx;
}

export function basenameNoExt(rel: string): string {
  const base = basename(rel);
  const idx = base.lastIndexOf(".");
  return idx <= 0 ? base : base.slice(0, idx);
}
