/**
 * 仓库 → 包坐标（npm / PyPI）推断，供 dependents 与 pkg-downloads 共用。
 *
 * 为什么必须做「归属校验」：`repos.full_name` 与包名并不等价（`vercel/next.js` →
 * `next`）。直接拿仓库名去查下载量，会把别的包的 900M 下载挂到这个仓库头上——
 * 这是比「没有数据」严重得多的错误。因此：
 * - 显式传入 `payload.package = { ecosystem, name }` 时视为操作者确认，跳过校验；
 * - 由语言/仓库名推断时，先查 registry 元数据，确认 `repository.url`（npm）或
 *   `project_urls` / `home_page`（PyPI）确实指向本仓库；
 * - 校验不过 → 记 rejected 并 skipped，**不写任何数字**。
 *
 * 语言映射只覆盖 npm / PyPI 两个源（M2 范围）。其余语言返回空，由 handler 报 skipped。
 */

import { eq } from "drizzle-orm";
import { repos } from "@gitatlas/db";
import type { CollectorDb } from "./client.js";
import { assertSourceOk, fetchJson, type SourceFetch } from "./http.js";
import type { TaskContext } from "./task-types.js";

export type PackageEcosystem = "npm" | "pypi";

export interface PackageRef {
  ecosystem: PackageEcosystem;
  name: string;
}

export interface RejectedPackage extends PackageRef {
  /** 人类可读原因，直接进 details.rejected / skipped reason */
  reason: string;
}

export interface ResolvePackagesInput {
  owner: string;
  repoName: string;
  primaryLanguage: string | null;
  payload: Record<string, unknown>;
}

export interface ResolvePackagesResult {
  refs: PackageRef[];
  rejected: RejectedPackage[];
}

const NPM_REGISTRY = "https://registry.npmjs.org";
const PYPI_REGISTRY = "https://pypi.org/pypi";
/** 一个仓库最多尝试 2 个包（npm + PyPI），避免 monorepo 把配额打爆 */
const MAX_PACKAGES = 2;

export async function resolvePackages(
  fetchImpl: SourceFetch,
  input: ResolvePackagesInput,
): Promise<ResolvePackagesResult> {
  const explicit = readExplicitPackage(input.payload.package);
  if (explicit) return { refs: [explicit], rejected: [] };

  const candidates = inferCandidates(input);
  const refs: PackageRef[] = [];
  const rejected: RejectedPackage[] = [];

  for (const candidate of candidates) {
    if (refs.length >= MAX_PACKAGES) break;
    const verdict = await verifyOwnership(fetchImpl, candidate, input.owner, input.repoName);
    if (verdict.ok) refs.push(candidate);
    else rejected.push({ ...candidate, reason: verdict.reason });
  }

  return { refs, rejected };
}

/** `payload.package` 只接受 `{ ecosystem, name }`；格式不对当作没传。 */
export function readExplicitPackage(value: unknown): PackageRef | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { ecosystem, name } = value as { ecosystem?: unknown; name?: unknown };
  if (ecosystem !== "npm" && ecosystem !== "pypi") return null;
  if (typeof name !== "string" || name.trim() === "") return null;
  return { ecosystem, name: name.trim() };
}

/**
 * 读仓库主语言。`TaskRepo` 里没有语言字段，而包坐标推断需要它；
 * `payload.primaryLanguage` 可由调度方显式覆盖（回填、测试）。
 */
export async function repoPrimaryLanguage(
  db: CollectorDb,
  repoId: number,
): Promise<string | null> {
  const [row] = await db
    .select({ language: repos.primaryLanguage })
    .from(repos)
    .where(eq(repos.id, repoId))
    .limit(1);
  return row?.language ?? null;
}

/** handler 侧入口：优先 payload 覆盖，其次读 repos 行。 */
export async function resolveRepoLanguage(ctx: TaskContext): Promise<string | null> {
  if (typeof ctx.payload.primaryLanguage === "string") return ctx.payload.primaryLanguage;
  const repo = ctx.repo;
  if (!repo) return null;
  return repoPrimaryLanguage(ctx.db, repo.id);
}

/** 语言 → 包坐标。仓库名不是包名的情况由 verifyOwnership 兜底。 */
export function inferCandidates(input: {
  repoName: string;
  primaryLanguage: string | null;
}): PackageRef[] {
  const language = (input.primaryLanguage ?? "").toLowerCase();
  const repoName = input.repoName.trim();
  if (!repoName) return [];

  if (language === "python") {
    return [{ ecosystem: "pypi", name: normalizePypiName(repoName) }];
  }
  if (language === "javascript" || language === "typescript") {
    return [{ ecosystem: "npm", name: repoName.toLowerCase() }];
  }
  return [];
}

/** PEP 503 规范化：小写 + `[-_.]+` → `-`。 */
export function normalizePypiName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, "-");
}

interface OwnershipVerdict {
  ok: boolean;
  reason: string;
}

async function verifyOwnership(
  fetchImpl: SourceFetch,
  ref: PackageRef,
  owner: string,
  repoName: string,
): Promise<OwnershipVerdict> {
  const urls =
    ref.ecosystem === "npm" ? `${NPM_REGISTRY}/${encodeURIComponent(ref.name)}` : `${PYPI_REGISTRY}/${encodeURIComponent(ref.name)}/json`;
  const res = await fetchJson(fetchImpl, urls);
  if (res.status === 404) {
    return { ok: false, reason: `${ref.ecosystem} 上没有名为 ${ref.name} 的包` };
  }
  assertSourceOk(res, urls);

  const homepageUrls = collectRepositoryUrls(ref.ecosystem, res.data);
  if (homepageUrls.length === 0) {
    return { ok: false, reason: "registry 元数据未提供仓库地址，无法确认包归属" };
  }
  if (!homepageUrls.some((url) => pointsToRepo(url, owner, repoName))) {
    return { ok: false, reason: "registry 元数据中的仓库地址不是本仓库" };
  }
  return { ok: true, reason: "" };
}

function collectRepositoryUrls(ecosystem: PackageEcosystem, data: unknown): string[] {
  if (typeof data !== "object" || data === null) return [];
  if (ecosystem === "npm") {
    const repository = (data as { repository?: unknown }).repository;
    if (typeof repository === "string") return [repository];
    if (typeof repository === "object" && repository !== null) {
      const url = (repository as { url?: unknown }).url;
      return typeof url === "string" ? [url] : [];
    }
    return [];
  }
  const info = (data as { info?: unknown }).info;
  if (typeof info !== "object" || info === null) return [];
  const urls: string[] = [];
  const home = (info as { home_page?: unknown }).home_page;
  if (typeof home === "string") urls.push(home);
  const projectUrls = (info as { project_urls?: unknown }).project_urls;
  if (typeof projectUrls === "object" && projectUrls !== null) {
    for (const value of Object.values(projectUrls)) {
      if (typeof value === "string") urls.push(value);
    }
  }
  return urls;
}

/** `git+https://github.com/o/r.git` / `ssh://git@github.com/o/r` 都归一成 host/path 比较。 */
export function pointsToRepo(rawUrl: string, owner: string, repoName: string): boolean {
  const normalized = rawUrl
    .toLowerCase()
    .replace(/^git\+/, "")
    .replace(/^ssh:\/\/git@/, "https://")
    .replace(/^git@([^:]+):/, "https://$1/")
    .replace(/\.git(#.*)?$/, "");
  const pattern = new RegExp(
    `(?:^|[/.@])github\\.com/${escapeRegExp(owner.toLowerCase())}/${escapeRegExp(repoName.toLowerCase())}(?:[/#?]|$)`,
  );
  return pattern.test(normalized);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
