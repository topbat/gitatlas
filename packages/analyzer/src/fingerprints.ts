/**
 * 框架指纹（时序图用）：入口文件 / 路由 / 外部 HTTP 调用 / SQL 调用。
 * 全部确定性规则（正则），无 LLM、无网络。与 Python 侧 fingerprints.py 同口径：
 * 之后顺序（BFS 起点、terminal 判定、step 类型）完全依赖这些信号。
 */

import { ENTRY_FILE_STEMS } from "./layers.js";
import type { Lang } from "./languages.js";
import { compareStr } from "./util.js";

const ENTRY_EXTS = new Set(["py", "ts", "tsx", "js", "jsx", "mjs", "cjs"]);

export interface RouteSite {
  method: string;
  path: string;
  line: number;
}

export interface CallSite {
  kind: "http" | "sql";
  detail: string;
  line: number;
}

export function isEntryFile(rel: string): boolean {
  const name = (rel.replace(/\\/g, "/").split("/").pop() ?? rel).toLowerCase();
  const idx = name.lastIndexOf(".");
  if (idx <= 0) return false;
  const stem = name.slice(0, idx);
  const ext = name.slice(idx + 1);
  return ENTRY_EXTS.has(ext) && ENTRY_FILE_STEMS.has(stem);
}

const HTTP_DECOR_ATTRS = new Set([
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "options",
  "head",
  "route",
  "api_route",
]);

const PY_ROUTE_RE = /^[ \t]*@[A-Za-z_][\w]*[ \t]*\.[ \t]*([A-Za-z_]\w*)[ \t]*\(([^\r\n]*)/gm;
const TS_ROUTE_RE =
  /\b(?:app|router)\s*\.\s*(get|post|put|patch|delete|all)\s*\(\s*["'`]([^"'`]+)["'`]/gi;

function lineAt(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

function firstStringLiteral(args: string): string {
  const match = /["']([^"']*)["']/.exec(args);
  return match ? match[1] : "";
}

/** Python 路由装饰器（@app.get("/x") / @router.post(...) / @app.route(...)）。 */
export function findPyRoutes(source: string): RouteSite[] {
  const sites: RouteSite[] = [];
  for (const match of source.matchAll(PY_ROUTE_RE)) {
    const attr = match[1].toLowerCase();
    if (!HTTP_DECOR_ATTRS.has(attr)) continue;
    let method = attr === "route" || attr === "api_route" ? "GET" : attr.toUpperCase();
    const args = match[2] ?? "";
    const path = firstStringLiteral(args);
    const methodsMatch = /methods\s*=\s*\[([^\]]*)\]/.exec(args);
    if (methodsMatch) {
      const first = /["']([^"']+)["']/.exec(methodsMatch[1]);
      if (first) method = first[1].toUpperCase();
    }
    sites.push({ method, path, line: lineAt(source, match.index ?? 0) });
  }
  return sites.sort(
    (a, b) => a.line - b.line || compareStr(a.method, b.method) || compareStr(a.path, b.path),
  );
}

/** TS/JS 路由调用（app.get("/x", handler) / router.post(...)）。 */
export function findTsRoutes(source: string): RouteSite[] {
  const sites: RouteSite[] = [];
  for (const match of source.matchAll(TS_ROUTE_RE)) {
    sites.push({
      method: match[1].toUpperCase(),
      path: match[2],
      line: lineAt(source, match.index ?? 0),
    });
  }
  return sites.sort(
    (a, b) => a.line - b.line || compareStr(a.method, b.method) || compareStr(a.path, b.path),
  );
}

const PY_HTTP_RE =
  /\b(?:httpx|requests|aiohttp|urllib3|urllib\.request)\s*\.\s*(?:get|post|put|patch|delete|head|options|request|urlopen)\s*\(/g;
const TS_HTTP_RE = /\b(?:fetch|axios)(?:\s*\.\s*\w+)?\s*\(/g;
const PY_SQL_RE = /\.\s*(?:execute|executemany|executescript|query|fetchone|fetchall|scalars|run)\s*\(/g;
const TS_SQL_RE = /\.\s*(?:query|raw|execute)\s*\(/g;

export function findCalls(source: string, lang: Lang): CallSite[] {
  const httpRe = lang === "python" ? PY_HTTP_RE : TS_HTTP_RE;
  const sqlRe = lang === "python" ? PY_SQL_RE : TS_SQL_RE;
  const out: CallSite[] = [];
  for (const match of source.matchAll(httpRe)) {
    out.push({ kind: "http", detail: match[0].trim(), line: lineAt(source, match.index ?? 0) });
  }
  for (const match of source.matchAll(sqlRe)) {
    out.push({ kind: "sql", detail: match[0].trim(), line: lineAt(source, match.index ?? 0) });
  }
  return out.sort(
    (a, b) => a.line - b.line || compareStr(a.kind, b.kind) || compareStr(a.detail, b.detail),
  );
}
