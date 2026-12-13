/**
 * layer 启发式 —— 与 services/analyzer/src/gitatlas_analyzer/layers.py 同规则。
 *
 * 迁移门禁按 layer 判定一致率评分（canonicalIr 只比 id/layer 与边三元组），
 * 因此这里的词表与「浅到深第一个命中」的顺序必须逐字对齐，不能"顺手优化"。
 */

const ENTRY_DIRS = new Set([
  "entrypoint",
  "entrypoints",
  "entry",
  "cli",
  "bin",
  "cmd",
  "scripts",
  "bootstrap",
  "launch",
]);

const API_DIRS = new Set([
  "routes",
  "route",
  "handlers",
  "handler",
  "api",
  "apis",
  "controller",
  "controllers",
  "endpoints",
  "endpoint",
  "views",
  "graphql",
  "rest",
]);

const SVC_DIRS = new Set([
  "services",
  "service",
  "svc",
  "core",
  "engine",
  "business",
  "usecase",
  "usecases",
  "use_cases",
]);

const DOMAIN_DIRS = new Set([
  "domain",
  "models",
  "model",
  "entities",
  "entity",
  "valueobjects",
  "value_objects",
  "types",
]);

const INFRA_DIRS = new Set([
  "db",
  "database",
  "databases",
  "adapters",
  "adapter",
  "infra",
  "infrastructure",
  "repositories",
  "repository",
  "repos",
  "dao",
  "storage",
  "persistence",
  "cache",
  "queue",
  "queues",
  "gateway",
]);

/** 入口文件名（不含扩展名）：可把所在模块抬升为 entry。 */
export const ENTRY_FILE_STEMS: ReadonlySet<string> = new Set([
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

/** 时序图参与者排序（docs/DIAGRAMS.md：entry→api→svc→domain→infra→external）。 */
export const LAYER_ORDER: Readonly<Record<string, number>> = {
  entry: 0,
  api: 1,
  svc: 2,
  domain: 3,
  infra: 4,
  external: 5,
};

export type Layer = "entry" | "api" | "svc" | "domain" | "infra" | "external";

export function hasEntryFile(files: readonly string[]): boolean {
  for (const file of files) {
    const base = file.replace(/\\/g, "/").split("/").pop() ?? file;
    const idx = base.lastIndexOf(".");
    const name = (idx <= 0 ? base : base.slice(0, idx)).toLowerCase();
    if (ENTRY_FILE_STEMS.has(name)) return true;
  }
  return false;
}

/** 按路径段名做确定性分层；path 为 posix 相对路径（目录或文件）。 */
export function classifyLayer(pathValue: string, options: { entryFileBoost?: boolean } = {}): Layer {
  const entryFileBoost = options.entryFileBoost ?? true;
  const p = pathValue.replace(/\\/g, "/");
  let segments = p
    .split("/")
    .filter((s) => s !== "")
    .map((s) => s.toLowerCase());
  if (segments.length > 0 && segments[segments.length - 1].includes(".")) {
    segments = segments.slice(0, -1);
  }
  for (const seg of segments) {
    if (ENTRY_DIRS.has(seg)) return "entry";
    if (API_DIRS.has(seg)) return "api";
    if (SVC_DIRS.has(seg)) return "svc";
    if (DOMAIN_DIRS.has(seg)) return "domain";
    if (INFRA_DIRS.has(seg)) return "infra";
  }
  if (entryFileBoost) {
    const last = p.split("/").pop() ?? p;
    // 仅文件路径参与入口文件提升；目录提升由调用方用 hasEntryFile
    if (last.includes(".")) {
      const name = last.slice(0, last.lastIndexOf(".")).toLowerCase();
      if (ENTRY_FILE_STEMS.has(name)) return "entry";
    }
  }
  return "svc";
}

/**
 * 文件级分层（组件图 / 时序图参与者）。优先级（第一个命中生效）：
 * 1. 入口文件词根 -> entry；2. 框架路由指纹 -> api；
 * 3. 目录段关键词；4. 文件名词根关键词；5. 兜底 svc。
 */
export function classifyFileLayer(pathValue: string, options: { hasRoutes?: boolean } = {}): Layer {
  const p = pathValue.replace(/\\/g, "/");
  const last = p.split("/").pop() ?? p;
  const name = (last.includes(".") ? last.slice(0, last.lastIndexOf(".")) : last).toLowerCase();
  if (ENTRY_FILE_STEMS.has(name)) return "entry";
  if (options.hasRoutes) return "api";
  let segments = p
    .split("/")
    .filter((s) => s !== "")
    .map((s) => s.toLowerCase());
  if (segments.length > 0 && segments[segments.length - 1].includes(".")) {
    segments = segments.slice(0, -1);
  }
  for (const seg of segments) {
    if (ENTRY_DIRS.has(seg)) return "entry";
    if (API_DIRS.has(seg)) return "api";
    if (SVC_DIRS.has(seg)) return "svc";
    if (DOMAIN_DIRS.has(seg)) return "domain";
    if (INFRA_DIRS.has(seg)) return "infra";
  }
  if (API_DIRS.has(name)) return "api";
  if (SVC_DIRS.has(name)) return "svc";
  if (DOMAIN_DIRS.has(name)) return "domain";
  if (INFRA_DIRS.has(name)) return "infra";
  return "svc";
}
