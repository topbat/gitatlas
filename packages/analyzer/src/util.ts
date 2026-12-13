/**
 * posix 路径工具（分析产物的所有路径都是仓库相对 posix 路径）。
 *
 * 为什么不用 node:path：分析结果的 id（`mod:<rel>` / `file:<rel>`）是
 * 跨平台可复现的契约，Windows 的反斜杠与盘符绝不能进 IR。这里只实现
 * posixpath 的确定性等价物，避免 `path.win32` 混入。
 */

export function toPosix(value: string): string {
  return value.replace(/\\/g, "/");
}

/** 去掉空段与 "."，保留 ".."（用于 normpath 前的分词）。 */
export function splitPath(rel: string): string[] {
  return toPosix(rel)
    .split("/")
    .filter((part) => part !== "" && part !== ".");
}

export function dirname(rel: string): string {
  const p = toPosix(rel);
  const idx = p.lastIndexOf("/");
  return idx < 0 ? "" : p.slice(0, idx);
}

export function basename(rel: string): string {
  const p = toPosix(rel);
  const idx = p.lastIndexOf("/");
  return idx < 0 ? p : p.slice(idx + 1);
}

/**
 * 扩展名（小写，含点）；与 Python `Path.suffix` 同口径：
 * `.eslintrc.js` -> ".js"；`.gitignore` -> ""；`a.tar.gz` -> ".gz"。
 */
export function extname(rel: string): string {
  const base = basename(rel);
  const idx = base.lastIndexOf(".");
  return idx <= 0 ? "" : base.slice(idx).toLowerCase();
}

export function stem(rel: string): string {
  const base = basename(rel);
  const idx = base.lastIndexOf(".");
  return idx <= 0 ? base : base.slice(0, idx);
}

/** posixpath.normpath 的等价物（相对路径；不处理盘符）。 */
export function normpath(rel: string): string {
  const parts = toPosix(rel).split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (out.length > 0 && out[out.length - 1] !== "..") out.pop();
      else out.push("..");
      continue;
    }
    out.push(part);
  }
  const joined = out.join("/");
  return joined === "" ? "." : joined;
}

/** posixpath.join（相对路径；spec 以 "/" 开头时仍按拼接，调用方只传相对 spec）。 */
export function joinPath(...segments: string[]): string {
  return normpath(segments.filter((s) => s !== "").join("/"));
}

export function relDir(rel: string): string {
  const d = dirname(rel);
  return d === "" ? "." : d;
}

/** 稳定的字典序比较（不依赖 locale）。 */
export function compareStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(compareStr);
}

export function round(value: number, digits = 8): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
