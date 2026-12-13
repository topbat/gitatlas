/**
 * analyze：静态分析 → diagram_ir + analysis_artifacts（PRODUCT-PLAN-v2 §9.1）。
 *
 * 数据来源只有一个——本地工作副本：
 * 1. 先看 `GITATLAS_REPO_CACHE`（默认 `os.tmpdir()/gitatlas-repos`）下的
 *    `<owner>__<name>` 目录（CI/prefetch 场景，测试也走这条）；
 * 2. 没有就 `git clone --depth 1 --filter=blob:none`（有 `GITHUB_TOKEN` 就带上，
 *    日志里绝不打印 token）；
 * 3. clone 失败 → `{skipped:true, reason:"仓库未 checkout：…"}`，**不写任何行**。
 *    宁可不分析，也不拿空仓库/假数据把看板刷绿。
 *
 * 幂等：
 * - `analysis_artifacts` 每个 (repo_id, commit_sha, kind) 写入新 version
 *   （version = 现有最大值 + 1，唯一键兜底 upsert）；
 * - `diagram_ir` 每个 (repo_id, commit_sha, diagram_type) 只有一行，重复跑 upsert。
 *
 * 只写 6 个结构化 kind + 3 张图。`summary` / `positioning` 需要 LLM，不归本任务。
 */

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as nodePath from "node:path";
import { promisify } from "node:util";

import { analyzeRepository } from "@gitatlas/analyzer";
import type { AnalyzerResult } from "@gitatlas/shared";
import { analysisArtifacts, diagramIr } from "@gitatlas/db";
import { and, eq, max, sql } from "drizzle-orm";

import type { TaskContext, TaskHandlerResult } from "../task-types.js";

const execFileAsync = promisify(execFile);

const DEFAULT_CACHE_DIR = nodePath.join(os.tmpdir(), "gitatlas-repos");
const CLONE_TIMEOUT_MS = 120_000;

/** 落 analysis_artifacts 的 6 个 kind —— payload 形状与 dossier-service 读取端一致。 */
function artifactRows(result: AnalyzerResult): Array<{
  kind: "tech_stack" | "modules" | "flow" | "key_files" | "cycles" | "metrics";
  payload: Record<string, unknown>;
}> {
  return [
    { kind: "tech_stack", payload: { items: result.techStack } },
    { kind: "modules", payload: { modules: result.modules } },
    { kind: "flow", payload: { steps: result.flow } },
    { kind: "key_files", payload: { keyFiles: result.keyFiles } },
    { kind: "cycles", payload: { cycles: result.cycles } },
    { kind: "metrics", payload: { ...result.metrics } },
  ];
}

export interface AnalyzeHandlerDeps {
  /** 覆盖缓存根目录（默认读 GITATLAS_REPO_CACHE，再退回 os.tmpdir()/gitatlas-repos） */
  cacheDir?: string;
  /** 覆盖 clone 实现（测试注入，避免真连 GitHub） */
  clone?: (args: {
    owner: string;
    name: string;
    dest: string;
    token: string | null;
  }) => Promise<void>;
  /** 覆盖分析器（测试可注入固定结果） */
  analyze?: typeof analyzeRepository;
  /** 覆盖 `git rev-parse HEAD`（无 payload.commitSha 时用） */
  headSha?: (dir: string) => Promise<string | null>;
}

function cloneUrl(owner: string, name: string, token: string | null): string {
  if (token) {
    return `https://x-access-token:${encodeURIComponent(token)}@github.com/${owner}/${name}.git`;
  }
  return `https://github.com/${owner}/${name}.git`;
}

function redact(message: string, token: string | null): string {
  if (!token) return message;
  return message.split(token).join("***");
}

async function defaultClone(args: {
  owner: string;
  name: string;
  dest: string;
  token: string | null;
}): Promise<void> {
  await fs.promises.mkdir(nodePath.dirname(args.dest), { recursive: true });
  await execFileAsync(
    "git",
    [
      "clone",
      "--depth",
      "1",
      "--filter=blob:none",
      "--quiet",
      cloneUrl(args.owner, args.name, args.token),
      args.dest,
    ],
    { timeout: CLONE_TIMEOUT_MS, windowsHide: true },
  );
}

async function defaultHeadSha(dir: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", dir, "rev-parse", "HEAD"], {
      timeout: 15_000,
      windowsHide: true,
    });
    const sha = stdout.trim();
    return sha.length > 0 ? sha : null;
  } catch {
    return null;
  }
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** 创建 handler；默认依赖见 analyzeHandler。 */
export function createAnalyzeHandler(deps: AnalyzeHandlerDeps = {}) {
  return async function analyzeHandler(ctx: TaskContext): Promise<TaskHandlerResult> {
    const repo = ctx.repo;
    if (!repo) throw new Error("analyze 需要仓库上下文");

    const cacheRoot =
      deps.cacheDir ??
      (process.env.GITATLAS_REPO_CACHE?.trim() || DEFAULT_CACHE_DIR);
    const dest = nodePath.join(cacheRoot, `${repo.owner}__${repo.name}`);
    const token = process.env.GITHUB_TOKEN?.trim() || null;

    if (!isDirectory(dest)) {
      const clone = deps.clone ?? defaultClone;
      try {
        await clone({ owner: repo.owner, name: repo.name, dest, token });
        ctx.log(`[analyze] cloned ${repo.fullName} -> ${dest}`);
      } catch (error) {
        // 半成品目录会让下一轮误以为「已 checkout」：失败即清掉
        fs.rmSync(dest, { recursive: true, force: true });
        const message = redact(
          error instanceof Error ? error.message : String(error),
          token,
        );
        return {
          skipped: true,
          reason: `仓库未 checkout：${message.slice(0, 300)}`,
          written: 0,
          details: { status: "skipped", reason: "checkout-missing" },
        };
      }
    }
    if (!isDirectory(dest)) {
      // clone 实现「成功」但目录不存在：同样按未 checkout 处理，绝不空分析
      return {
        skipped: true,
        reason: `仓库未 checkout：${dest} 不存在`,
        written: 0,
        details: { status: "skipped", reason: "checkout-missing" },
      };
    }

    const payloadSha =
      typeof ctx.payload.commitSha === "string" ? ctx.payload.commitSha.trim() : "";
    const commitSha = payloadSha !== ""
      ? payloadSha
      : await (deps.headSha ?? defaultHeadSha)(dest);
    if (!commitSha) {
      return {
        skipped: true,
        reason: "无法确定 commit SHA：payload 未提供，工作副本也没有 git HEAD",
        written: 0,
        details: { status: "skipped", reason: "commit-sha-missing" },
      };
    }

    let result: AnalyzerResult;
    try {
      result = await (deps.analyze ?? analyzeRepository)({
        root: dest,
        commitSha,
        repoId: repo.id,
      });
    } catch (error) {
      // 分析失败是任务失败（runner 走重试），不是「跳过」——不能静默吞掉
      throw new Error(
        `analyze 失败（${repo.fullName}@${commitSha}）：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    let written = 0;
    for (const { kind, payload } of artifactRows(result)) {
      const [current] = await ctx.db
        .select({ version: max(analysisArtifacts.version) })
        .from(analysisArtifacts)
        .where(
          and(
            eq(analysisArtifacts.repoId, repo.id),
            eq(analysisArtifacts.commitSha, commitSha),
            eq(analysisArtifacts.kind, kind),
          ),
        );
      const version = (current?.version ?? 0) + 1;
      await ctx.db
        .insert(analysisArtifacts)
        .values({ repoId: repo.id, commitSha, kind, payload, version })
        .onConflictDoUpdate({
          target: [
            analysisArtifacts.repoId,
            analysisArtifacts.commitSha,
            analysisArtifacts.kind,
            analysisArtifacts.version,
          ],
          set: {
            payload: sql`excluded.payload`,
            createdAt: sql`excluded.created_at`,
          },
        });
      written += 1;
    }

    for (const diagram of result.diagrams) {
      await ctx.db
        .insert(diagramIr)
        .values({
          repoId: repo.id,
          commitSha,
          diagramType: diagram.type,
          ir: diagram.ir,
          steps: diagram.steps ?? null,
        })
        .onConflictDoUpdate({
          target: [diagramIr.repoId, diagramIr.commitSha, diagramIr.diagramType],
          set: {
            ir: sql`excluded.ir`,
            steps: sql`excluded.steps`,
          },
        });
      written += 1;
    }

    ctx.log(
      `[analyze] ${repo.fullName}@${commitSha.slice(0, 7)}: ` +
        `${result.metrics.files} files, ${result.modules.length} modules, ` +
        `${result.diagrams.length} diagrams, ${result.warnings.length} warnings`,
    );

    return {
      written,
      details: {
        status: "ok",
        commitSha,
        files: result.metrics.files,
        loc: result.metrics.loc,
        symbols: result.metrics.symbols,
        modules: result.modules.length,
        cycles: result.cycles.length,
        keyFiles: result.keyFiles.length,
        diagrams: result.diagrams.map((item) => item.type),
        unresolvedImports: result.metrics.unresolvedImports,
        warnings: result.warnings,
        version: result.version,
      },
    };
  };
}

export const analyzeHandler = createAnalyzeHandler();
