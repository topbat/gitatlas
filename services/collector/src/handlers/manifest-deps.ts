/**
 * manifest-deps：真实依赖采集（M3）。
 *
 * 数据源：GitHub API（复用 `GitHubClient` 的 ETag / 配额 / 重试管线），不直连
 * 各语言 registry。流程：
 *   1. 取默认分支 → `git/trees/{branch}?recursive=1` 拿 tree sha 与文件清单；
 *      tree 取不到时退回 `commits/{branch}` 的 commit sha，只探测固定 manifest 路径。
 *   2. 只取存在的 manifest：package.json / pyproject.toml / Cargo.toml / go.mod /
 *      requirements.txt；pnpm workspace 的子包 package.json 一并解析。
 *   3. 解析结果写 `repo_deps`。schema 的唯一索引是
 *      `(repoId, ecosystem, name, depKind)`（没有 tree_sha 列），因此本轮采用
 *      「事务内按 repo 删除 + 重新插入」的快照式幂等：同一输入重复跑行集不变。
 *
 * 纪律：
 * - 文件缺失 → `details.missing`；解析失败 → `details.errors`；
 * - 解析不出 range 就存 null，不猜版本、不补 `^0.0.0`；
 * - 一个文件都没有 / 全部 404 → `skipped`，不写 0 行假装成功。
 */

import { eq } from "drizzle-orm";
import { repoDeps } from "@gitatlas/db";
import { GitHubApiError, GITHUB_API_ROOT, type GitHubClient } from "../client.js";
import type { TaskContext, TaskHandler, TaskHandlerResult } from "../task-types.js";

export type DependencyEcosystem = "npm" | "pypi" | "cargo" | "go";
export type DependencyKind = "prod" | "dev" | "optional";

export type ParsedDependency = {
  name: string;
  /** 原始版本约束；解析不出为 null（绝不猜） */
  range: string | null;
  ecosystem: DependencyEcosystem;
  kind: DependencyKind;
};

export type ParsedWorkspace = {
  /** pnpm-workspace.yaml 或 package.json workspaces 的 glob */
  globs: string[];
};

export const MANIFEST_PATHS = [
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "requirements.txt",
] as const;

const WORKSPACE_FILE = "pnpm-workspace.yaml";
const MAX_WORKSPACE_PACKAGES = 100;

type JsonClient = Pick<GitHubClient, "requestJson">;

export interface ManifestDepsHandlerDeps {
  /** 测试注入假客户端（仍然复用 GitHubClient 的响应形状） */
  client?: JsonClient;
}

// ---------------------------------------------------------------------------
// 纯解析函数（可单测，不碰网络）
// ---------------------------------------------------------------------------

function unquote(value: string): string | null {
  const match = /^\s*(?:"([^"]*)"|'([^']*)')\s*$/.exec(value);
  return match ? (match[1] ?? match[2] ?? "") : null;
}

/** 解析 PEP 508 需求串：`name[extras]>=1.0; marker` → name + range。 */
export function parseRequirementSpec(raw: string): { name: string; range: string | null } | null {
  let text = raw.trim();
  if (!text || text.startsWith("#")) return null;
  const marker = text.indexOf(";");
  if (marker >= 0) text = text.slice(0, marker).trim();
  text = text.replace(/\[[^\]]*\]/g, "").trim();
  const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(.*)$/.exec(text);
  if (!match) return null;
  const range = match[2]!.trim();
  return { name: match[1]!, range: range === "" ? null : range };
}

function addNpmSection(
  out: ParsedDependency[],
  pkg: Record<string, unknown>,
  field: string,
  kind: DependencyKind,
): void {
  const section = pkg[field];
  if (typeof section !== "object" || section === null || Array.isArray(section)) return;
  for (const [name, range] of Object.entries(section as Record<string, unknown>)) {
    if (typeof range !== "string") continue; // 非字符串约束不是依赖，跳过
    out.push({ name, range, ecosystem: "npm", kind });
  }
}

/** package.json：dependencies=prod、devDependencies=dev、optional/peer=optional。 */
export function parsePackageJson(content: string): ParsedDependency[] {
  const pkg = JSON.parse(content) as Record<string, unknown>;
  const out: ParsedDependency[] = [];
  addNpmSection(out, pkg, "dependencies", "prod");
  addNpmSection(out, pkg, "devDependencies", "dev");
  addNpmSection(out, pkg, "optionalDependencies", "optional");
  addNpmSection(out, pkg, "peerDependencies", "optional");
  return out;
}

/** pnpm-workspace.yaml 的 packages 列表（只支持标量数组，够用且不引入 YAML 依赖）。 */
export function parsePnpmWorkspace(content: string): ParsedWorkspace {
  const globs: string[] = [];
  let inPackages = false;
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (/^packages\s*:/.test(trimmed)) {
      inPackages = true;
      continue;
    }
    if (inPackages) {
      const item = /^-\s*(.+)$/.exec(trimmed);
      if (item) {
        const value = unquote(item[1]!.replace(/\s+#.*$/, ""));
        if (value) globs.push(value);
        continue;
      }
      // 离开 packages 段（下一个顶层键）
      if (/^[A-Za-z0-9_.-]+\s*:/.test(trimmed)) inPackages = false;
    }
  }
  return { globs };
}

/** package.json 的 workspaces（数组或 { packages: [] }）。 */
export function parseNpmWorkspaces(content: string): string[] {
  try {
    const pkg = JSON.parse(content) as { workspaces?: unknown };
    if (Array.isArray(pkg.workspaces)) return pkg.workspaces.filter((v): v is string => typeof v === "string");
    if (
      typeof pkg.workspaces === "object" &&
      pkg.workspaces !== null &&
      Array.isArray((pkg.workspaces as { packages?: unknown }).packages)
    ) {
      return ((pkg.workspaces as { packages: unknown[] }).packages).filter(
        (v): v is string => typeof v === "string",
      );
    }
  } catch {
    /* 非法 JSON 由调用方另外报错 */
  }
  return [];
}

function stringsInTomlArray(text: string): string[] {
  const values: string[] = [];
  // 双引号字符串整体优先匹配，避免把其内部的单引号（如 marker 里的 '3.8'）当成另一个值
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"|'[^']*'/g)) {
    values.push(match[0].slice(1, -1));
  }
  return values;
}

function addRequirement(out: ParsedDependency[], raw: string, kind: DependencyKind): void {
  const parsed = parseRequirementSpec(raw);
  if (!parsed) return;
  out.push({ name: parsed.name, range: parsed.range, ecosystem: "pypi", kind });
}

function handlePyprojectArray(
  out: ParsedDependency[],
  section: string,
  key: string,
  arrayText: string,
): void {
  if (section === "project" && key === "dependencies") {
    for (const value of stringsInTomlArray(arrayText)) addRequirement(out, value, "prod");
    return;
  }
  if (section === "project.optional-dependencies") {
    for (const value of stringsInTomlArray(arrayText)) addRequirement(out, value, "optional");
    return;
  }
  if (section === "dependency-groups") {
    for (const value of stringsInTomlArray(arrayText)) addRequirement(out, value, "dev");
    return;
  }
  if (section === "tool.poetry.dependencies" || section === "tool.poetry.dev-dependencies") {
    const kind: DependencyKind = section.endsWith("dev-dependencies") ? "dev" : "prod";
    for (const value of stringsInTomlArray(arrayText)) addRequirement(out, value, kind);
  }
}

/** pyproject.toml：支持 [project] dependencies / optional-dependencies / dependency-groups。 */
export function parsePyprojectToml(content: string): ParsedDependency[] {
  const out: ParsedDependency[] = [];
  let section = "";
  let pending: { section: string; key: string; lines: string[] } | null = null;

  const flush = () => {
    if (!pending) return;
    handlePyprojectArray(out, pending.section, pending.key, pending.lines.join("\n"));
    pending = null;
  };

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (pending) {
      pending.lines.push(line);
      if (/\]\s*(?:#.*)?$/.test(trimmed)) flush();
      continue;
    }
    if (!trimmed || trimmed.startsWith("#")) continue;
    const header = /^\[\[?([^\]]+)\]\]?$/.exec(trimmed);
    if (header) {
      section = header[1]!.trim();
      continue;
    }
    const kv = /^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/.exec(trimmed);
    if (!kv) continue;
    const key = kv[1]!;
    const value = kv[2]!.trim();
    if (value.startsWith("[")) {
      pending = { section, key, lines: [line] };
      // 同一行就闭合的数组直接结算
      if (/\]\s*(?:#.*)?$/.test(value)) flush();
      continue;
    }
    // Poetry 标量表：requests = "^2.31"
    if (section === "tool.poetry.dependencies" || section === "tool.poetry.dev-dependencies") {
      const kind: DependencyKind = section.endsWith("dev-dependencies") ? "dev" : "prod";
      const literal = unquote(value) ?? /version\s*=\s*"([^"]*)"/.exec(value)?.[1] ?? null;
      if (key !== "python") {
        out.push({ name: key, range: literal, ecosystem: "pypi", kind });
      }
    }
  }
  flush();
  return out;
}

const CARGO_BASE_KINDS: Record<string, DependencyKind> = {
  dependencies: "prod",
  "dev-dependencies": "dev",
  "build-dependencies": "dev",
};

function parseCargoInline(
  key: string,
  value: string,
  baseKind: DependencyKind,
): ParsedDependency | null {
  const version =
    /version\s*=\s*"([^"]*)"/.exec(value)?.[1] ??
    /version\s*=\s*'([^']*)'/.exec(value)?.[1] ??
    unquote(value);
  const packageName = /package\s*=\s*"([^"]*)"/.exec(value)?.[1] ?? key;
  const optional = /\boptional\s*=\s*true\b/.test(value);
  return {
    name: packageName,
    range: version ?? null,
    ecosystem: "cargo",
    kind: optional ? "optional" : baseKind,
  };
}

/** Cargo.toml：[dependencies] / [dev-dependencies] / [dependencies.foo] 表。 */
export function parseCargoToml(content: string): ParsedDependency[] {
  const out: ParsedDependency[] = [];
  let section = "";
  let sub: { name: string; kind: DependencyKind; fields: string[] } | null = null;

  const flushSub = () => {
    if (!sub) return;
    const joined = sub.fields.join("\n");
    const version = /version\s*=\s*"([^"]*)"/.exec(joined)?.[1] ?? null;
    const packageName = /package\s*=\s*"([^"]*)"/.exec(joined)?.[1] ?? sub.name;
    const optional = /\boptional\s*=\s*true\b/.test(joined);
    out.push({
      name: packageName,
      range: version,
      ecosystem: "cargo",
      kind: optional ? "optional" : sub.kind,
    });
    sub = null;
  };

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const header = /^\[([^\]]+)\]$/.exec(trimmed);
    if (header) {
      flushSub();
      section = header[1]!.trim();
      const subMatch = /^(dependencies|dev-dependencies|build-dependencies)\.(.+)$/.exec(section);
      if (subMatch) {
        sub = { name: subMatch[2]!, kind: CARGO_BASE_KINDS[subMatch[1]!] ?? "prod", fields: [] };
      }
      continue;
    }
    if (sub) {
      sub.fields.push(trimmed);
      continue;
    }
    const baseKind = CARGO_BASE_KINDS[section];
    if (!baseKind) continue;
    const kv = /^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/.exec(trimmed);
    if (!kv) continue;
    const dep = parseCargoInline(kv[1]!, kv[2]!.trim(), baseKind);
    if (dep) out.push(dep);
  }
  flushSub();
  return out;
}

/** go.mod：require 块 + 单行 require；module path 即依赖名，版本为原始 vX.Y.Z。 */
export function parseGoMod(content: string): ParsedDependency[] {
  const out: ParsedDependency[] = [];
  let inRequire = false;
  const add = (line: string) => {
    const cleaned = line.replace(/\/\/.*$/, "").trim();
    if (!cleaned) return;
    const parts = cleaned.split(/\s+/);
    if (parts.length < 2) return;
    out.push({ name: parts[0]!, range: parts[1]!, ecosystem: "go", kind: "prod" });
  };
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//")) continue;
    if (/^require\s*\($/.test(trimmed)) {
      inRequire = true;
      continue;
    }
    if (inRequire && trimmed === ")") {
      inRequire = false;
      continue;
    }
    if (inRequire) {
      add(trimmed);
      continue;
    }
    const single = /^require\s+(.+)$/.exec(trimmed);
    if (single) add(single[1]!);
  }
  return out;
}

/** requirements.txt：跳过选项 / 直接 URL / 注释；extras 从包名剥离但不展开。 */
export function parseRequirementsTxt(content: string): ParsedDependency[] {
  const out: ParsedDependency[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    if (/^-/.test(line)) continue; // -e / -r / --index-url 等选项行不是依赖
    if (/^(?:git|hg|svn|bzr)\+/.test(line) || /^https?:\/\//.test(line)) continue;
    const parsed = parseRequirementSpec(line);
    if (!parsed) continue;
    out.push({ name: parsed.name, range: parsed.range, ecosystem: "pypi", kind: "prod" });
  }
  return out;
}

/** 解析一个 manifest 文本；未知文件名返回空数组。 */
export function parseManifest(path: string, content: string): ParsedDependency[] {
  switch (path.split("/").pop()) {
    case "package.json":
      return parsePackageJson(content);
    case "pyproject.toml":
      return parsePyprojectToml(content);
    case "Cargo.toml":
      return parseCargoToml(content);
    case "go.mod":
      return parseGoMod(content);
    case "requirements.txt":
      return parseRequirementsTxt(content);
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// glob（pnpm workspace）
// ---------------------------------------------------------------------------

export function globToRegExp(glob: string): RegExp {
  let pattern = glob.trim().replace(/^\.?\//, "").replace(/\/+$/, "");
  if (!pattern.endsWith("package.json")) pattern = `${pattern}/package.json`;
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    // 先占位，避免后续 `*` 替换吃掉刚生成的 `(?:.*/)?` 里的星号
    .replace(/\*\*\//g, "\u0000")
    .replace(/\*\*/g, "\u0001")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/\u0000/g, "(?:.*/)?")
    .replace(/\u0001/g, ".*");
  return new RegExp(`^${escaped}$`);
}

export function matchesWorkspaceGlob(path: string, globs: readonly string[]): boolean {
  return globs.some((glob) => globToRegExp(glob).test(path));
}

// ---------------------------------------------------------------------------
// GitHub 读取
// ---------------------------------------------------------------------------

type JsonResponse = Awaited<ReturnType<JsonClient["requestJson"]>>;

function isOk(res: JsonResponse): boolean {
  return res.status >= 200 && res.status < 300;
}

function failFast(res: JsonResponse, url: string): void {
  if (res.status === 404 || res.status === 304 || isOk(res)) return;
  throw new GitHubApiError(res.status, url, "", `manifest-deps 请求失败：HTTP ${res.status}`);
}

function objectOf(res: JsonResponse): Record<string, unknown> | null {
  return typeof res.data === "object" && res.data !== null && !Array.isArray(res.data)
    ? (res.data as Record<string, unknown>)
    : null;
}

function repoUrl(owner: string, name: string, suffix: string): string {
  return `${GITHUB_API_ROOT}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}${suffix}`;
}

function contentsUrl(owner: string, name: string, path: string, ref: string): string {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  return repoUrl(owner, name, `/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`);
}

async function fetchContents(
  client: JsonClient,
  url: string,
): Promise<{ status: number; text: string | null }> {
  let res = await client.requestJson(url);
  // 304 且只有 ETag、没有缓存 body 时无法还原文件内容，强制重取一次
  if (res.status === 304 && objectOf(res) === null) {
    res = await client.requestJson(url, { force: true });
  }
  failFast(res, url);
  if (res.status === 404) return { status: res.status, text: null };
  const data = objectOf(res);
  if (!data || typeof data.content !== "string") {
    throw new GitHubApiError(
      res.status,
      url,
      "",
      res.status === 304 ? "contents 304 且无缓存 body" : "contents 响应缺少 content",
    );
  }
  if (data.encoding === "none") {
    // >1MB 文件 GitHub 不回正文（encoding=none）；不拿空串当「零依赖」
    throw new GitHubApiError(res.status, url, "", "文件超过 contents API 大小上限，未返回正文");
  }
  if (data.encoding === "base64") {
    return {
      status: res.status,
      text: Buffer.from(data.content.replace(/\n/g, ""), "base64").toString("utf8"),
    };
  }
  return { status: res.status, text: data.content };
}

type TreeInfo = { treeSha: string; paths: string[] | null; source: "tree" | "commit" };

async function resolveTree(
  client: JsonClient,
  owner: string,
  name: string,
  branch: string,
): Promise<TreeInfo | null> {
  const treeUrl = repoUrl(owner, name, `/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  const treeRes = await client.requestJson(treeUrl);
  failFast(treeRes, treeUrl);
  if (isOk(treeRes)) {
    const data = objectOf(treeRes);
    const sha = data?.sha;
    const tree = data?.tree;
    if (typeof sha === "string") {
      const paths = Array.isArray(tree)
        ? tree
            .map((entry) =>
              typeof entry === "object" && entry !== null
                ? (entry as { path?: unknown; type?: unknown })
                : null,
            )
            .filter(
              (entry): entry is { path: string; type?: unknown } =>
                !!entry && typeof entry.path === "string" && entry.type !== "tree",
            )
            .map((entry) => entry.path)
        : null;
      return { treeSha: sha, paths, source: "tree" };
    }
  }

  // tree 不可用：退回 defaultBranch 的 commit sha，只探测固定 manifest 路径
  const commitUrl = repoUrl(owner, name, `/commits/${encodeURIComponent(branch)}`);
  const commitRes = await client.requestJson(commitUrl);
  failFast(commitRes, commitUrl);
  if (!isOk(commitRes)) return null;
  const sha = objectOf(commitRes)?.sha;
  if (typeof sha !== "string") return null;
  return { treeSha: sha, paths: null, source: "commit" };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

function dedupe(deps: ParsedDependency[]): {
  rows: ParsedDependency[];
  conflicts: Array<{ name: string; kind: DependencyKind; ranges: string[] }>;
} {
  const map = new Map<string, ParsedDependency>();
  const rangesByName = new Map<string, Set<string>>();
  const conflicts: Array<{ name: string; kind: DependencyKind; ranges: string[] }> = [];

  for (const dep of deps) {
    const key = `${dep.ecosystem}\u0000${dep.name}\u0000${dep.kind}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, dep);
      rangesByName.set(key, new Set(dep.range === null ? [] : [dep.range]));
      continue;
    }
    const ranges = rangesByName.get(key)!;
    if (dep.range !== null) ranges.add(dep.range);
    if (dep.range !== null && existing.range !== null && dep.range !== existing.range) {
      conflicts.push({ name: dep.name, kind: dep.kind, ranges: [...ranges].sort() });
    } else if (dep.range !== null && existing.range === null) {
      // 保留更具体的版本约束（仍然来自 manifest 原文，不是猜测）
      existing.range = dep.range;
    }
  }

  const rows = [...map.values()].sort(
    (a, b) =>
      a.ecosystem.localeCompare(b.ecosystem) ||
      a.kind.localeCompare(b.kind) ||
      a.name.localeCompare(b.name),
  );
  return { rows, conflicts };
}

export function makeManifestDepsHandler(deps: ManifestDepsHandlerDeps = {}): TaskHandler {
  return async (ctx: TaskContext): Promise<TaskHandlerResult> => {
    const repo = ctx.repo;
    if (!repo) throw new Error("manifest-deps 需要仓库上下文");
    const client = deps.client ?? ctx.client;

    const payloadBranch = typeof ctx.payload.branch === "string" ? ctx.payload.branch : null;
    let branch = payloadBranch;
    if (!branch) {
      const metaUrl = repoUrl(repo.owner, repo.name, "");
      const metaRes = await client.requestJson(metaUrl);
      failFast(metaRes, metaUrl);
      if (!isOk(metaRes)) {
        return {
          skipped: true,
          reason: `无法读取仓库元数据（HTTP ${metaRes.status}），未采集依赖`,
          written: 0,
          details: { status: "skipped", reason: "repo_meta_unavailable" },
        };
      }
      const defaultBranch = objectOf(metaRes)?.default_branch;
      if (typeof defaultBranch !== "string" || defaultBranch === "") {
        return {
          skipped: true,
          reason: "仓库元数据缺少 default_branch，未采集依赖",
          written: 0,
          details: { status: "skipped", reason: "default_branch_missing" },
        };
      }
      branch = defaultBranch;
    }

    const tree = await resolveTree(client, repo.owner, repo.name, branch);
    if (!tree) {
      return {
        skipped: true,
        reason: "无法获取 tree 或 commit sha，未采集依赖",
        written: 0,
        details: { status: "skipped", reason: "tree_unavailable", branch },
      };
    }

    const pathSet = tree.paths ? new Set(tree.paths) : null;
    const rootManifests = tree.paths
      ? MANIFEST_PATHS.filter((path) => pathSet!.has(path))
      : [...MANIFEST_PATHS];
    const missing: string[] = tree.paths
      ? MANIFEST_PATHS.filter((path) => !pathSet!.has(path))
      : [];

    const contents = new Map<string, string>();
    const errors: Array<{ path: string; message: string }> = [];
    const workspaceGlobs: string[] = [];

    // 先取 workspace 声明：pnpm-workspace.yaml 优先，其次 package.json workspaces
    if (tree.paths?.includes(WORKSPACE_FILE)) {
      try {
        const fetched = await fetchContents(
          client,
          contentsUrl(repo.owner, repo.name, WORKSPACE_FILE, branch),
        );
        if (fetched.text !== null) workspaceGlobs.push(...parsePnpmWorkspace(fetched.text).globs);
      } catch (error) {
        errors.push({ path: WORKSPACE_FILE, message: messageOf(error) });
      }
    }

    const readManifest = async (path: string): Promise<string | null> => {
      if (pathSet && !pathSet.has(path)) {
        if (!missing.includes(path)) missing.push(path);
        return null;
      }
      try {
        const fetched = await fetchContents(client, contentsUrl(repo.owner, repo.name, path, branch));
        if (fetched.text === null) {
          if (!missing.includes(path)) missing.push(path);
          return null;
        }
        contents.set(path, fetched.text);
        return fetched.text;
      } catch (error) {
        errors.push({ path, message: messageOf(error) });
        return null;
      }
    };

    for (const path of rootManifests) await readManifest(path);

    // pnpm / npm workspace 子包：只解析被 glob 命中的 package.json
    const rootPkg = contents.get("package.json");
    if (rootPkg) workspaceGlobs.push(...parseNpmWorkspaces(rootPkg));
    const nestedPackages = (tree.paths ?? [])
      .filter((path) => path !== "package.json" && path.endsWith("package.json"))
      .filter((path) => workspaceGlobs.length > 0 && matchesWorkspaceGlob(path, workspaceGlobs))
      .slice(0, MAX_WORKSPACE_PACKAGES);
    for (const path of nestedPackages) await readManifest(path);

    const parsed: ParsedDependency[] = [];
    for (const [path, content] of contents) {
      try {
        parsed.push(...parseManifest(path, content));
      } catch (error) {
        errors.push({ path, message: messageOf(error) });
      }
    }

    const { rows, conflicts } = dedupe(parsed);
    const byEcosystem = rows.reduce<Record<string, number>>((acc, dep) => {
      acc[dep.ecosystem] = (acc[dep.ecosystem] ?? 0) + 1;
      return acc;
    }, {});

    const detailsBase = {
      branch,
      treeSha: tree.treeSha,
      treeSource: tree.source,
      manifests: [...contents.keys()].sort(),
      missing,
      errors,
    };

    // 一个 manifest 都没读到：无法区分「仓库本来就没有」和「源暂时不可用」，不动旧数据
    if (contents.size === 0) {
      return {
        skipped: true,
        reason:
          errors.length > 0
            ? `manifest 读取失败：${errors.map((e) => e.path).join(", ")}`
            : "未找到任何支持的 manifest",
        written: 0,
        details: { status: "skipped", ...detailsBase },
      };
    }

    // 读到了文件但全部解析失败：不写 0 行（那等于把旧快照当成「依赖已清空」）
    if (rows.length === 0 && errors.length > 0) {
      return {
        skipped: true,
        reason: `manifest 解析失败：${errors.map((e) => e.path).join(", ")}`,
        written: 0,
        details: { status: "skipped", ...detailsBase },
      };
    }

    const now = ctx.now();
    await ctx.db.transaction(async (tx) => {
      // 快照式幂等：schema 没有 tree_sha 列，唯一索引是 repo+ecosystem+name+kind
      await tx.delete(repoDeps).where(eq(repoDeps.repoId, repo.id));
      if (rows.length === 0) return;
      const values = rows.map((dep) => ({
        repoId: repo.id,
        ecosystem: dep.ecosystem,
        name: dep.name,
        versionReq: dep.range,
        depKind: dep.kind,
        parsedAt: now,
      }));
      for (let i = 0; i < values.length; i += 500) {
        await tx.insert(repoDeps).values(values.slice(i, i + 500));
      }
    });

    return {
      written: rows.length,
      details: {
        // 有 manifest 但解析出 0 条 = 依赖确实被清空，快照为空而不是 skipped
        status: errors.length > 0 ? "partial" : rows.length === 0 ? "empty" : "ok",
        ...detailsBase,
        conflicts,
        byEcosystem,
        idempotencyKey: "repo_id + ecosystem + name + dep_kind（schema 无 tree_sha 列）",
      },
    };
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const manifestDepsHandler = makeManifestDepsHandler();
