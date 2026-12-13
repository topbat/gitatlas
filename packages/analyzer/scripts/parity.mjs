#!/usr/bin/env node
/**
 * 迁移门禁：同一仓库分别跑 Python analyzer 与 TS analyzer，逐图型用
 * `parityScore`（@gitatlas/shared，节点比 id+layer、边比 src/dst/type）打分。
 *
 * 用法：
 *   pnpm --filter @gitatlas/analyzer build
 *   node packages/analyzer/scripts/parity.mjs                # 默认语料
 *   node packages/analyzer/scripts/parity.mjs <repo> [...]   # 任意仓库列表
 *
 * 退出码：
 *   0  平均一致率 >= ANALYZER_PARITY_MIN，或本机无 Python（打印 PARITY_SKIPPED）
 *   1  平均一致率低于门禁 / 任一仓库 Python 或 TS 分析失败
 *
 * Python 侧以 `PYTHONPATH=services/analyzer/src python -m gitatlas_analyzer.cli`
 * 运行；`--out -` 是本次迁移新增的 stdout 模式（日志走 stderr）。
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ANALYZER_PARITY_MIN, parityScore } from "@gitatlas/shared";

import { analyzeRepository } from "../dist/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE_DIR = resolve(HERE, "..");
const ROOT = resolve(PACKAGE_DIR, "..", "..");
const PYTHON_SRC = join(ROOT, "services", "analyzer", "src");
const COMMIT_SHA = "deadbeef000";

/**
 * 默认语料：fixtures + 本仓库里几棵真实的源码树（TS / Python 混合）。
 * 语料不是「装饰」—— 图型越多、代码越真，门禁才越能抓到适配器漂移。
 */
const DEFAULT_REPOS = [
  join(ROOT, "services", "analyzer", "tests", "fixtures"),
  join(ROOT, "apps", "api", "src"),
  join(ROOT, "apps", "web", "src"),
  join(ROOT, "packages", "shared", "src"),
  join(ROOT, "packages", "db", "src"),
  join(ROOT, "packages", "rankings", "src"),
  join(ROOT, "services", "collector", "src"),
  join(ROOT, "services", "deepdive-worker", "src"),
  join(ROOT, "services", "rag-worker", "src"),
  join(ROOT, "services", "translator", "src"),
  join(ROOT, "services", "runbook-worker", "src"),
];

/** TS 图型 -> Python CLI --type */
const DIAGRAM_TYPES = [
  ["module_dep", "module_dep"],
  ["c4_component", "component"],
  ["sequence", "sequence"],
];

function pythonCommand() {
  const candidates = process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];
  for (const command of candidates) {
    const probe = spawnSync(command, ["--version"], { encoding: "utf8" });
    if (!probe.error && probe.status === 0) return command;
  }
  return null;
}

function runPython(python, repo, type) {
  const env = {
    ...process.env,
    PYTHONPATH: [PYTHON_SRC, process.env.PYTHONPATH ?? ""].filter(Boolean).join(delimiter),
  };
  const result = spawnSync(
    python,
    [
      "-m",
      "gitatlas_analyzer.cli",
      repo,
      "--out",
      "-",
      "--type",
      type,
      "--commit-sha",
      COMMIT_SHA,
      "--repo-id",
      "1",
    ],
    { encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error) throw new Error(`Python 启动失败：${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`Python analyzer 退出码 ${result.status}: ${(result.stderr ?? "").slice(0, 400)}`);
  }
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`Python analyzer 输出不是 JSON：${String(error)}`);
  }
}

async function main() {
  const repos = process.argv.slice(2).length > 0 ? process.argv.slice(2).map((p) => resolve(p)) : DEFAULT_REPOS;
  const python = pythonCommand();
  if (python === null) {
    console.log("PARITY_SKIPPED: 本机未找到 Python，跳过迁移门禁（未做任何降级假装通过）");
    return 0;
  }

  const scores = [];
  for (const repo of repos) {
    if (!existsSync(repo)) {
      throw new Error(`仓库路径不存在：${repo}`);
    }
    const ts = await analyzeRepository({ root: repo, commitSha: COMMIT_SHA, repoId: 1 });
    for (const [tsType, pyType] of DIAGRAM_TYPES) {
      const tsDiagram = ts.diagrams.find((diagram) => diagram.type === tsType);
      if (!tsDiagram) throw new Error(`TS 结果缺少图型 ${tsType}`);
      const pythonResult = runPython(python, repo, pyType);
      if (!pythonResult || typeof pythonResult.ir !== "object") {
        throw new Error(`Python 结果缺少 ir（${repo} / ${pyType}）`);
      }
      const score = parityScore(tsDiagram.ir, pythonResult.ir);
      scores.push(score);
      console.log(
        `${score.toFixed(4)}  ${tsType.padEnd(12)} ${repo}  ` +
          `(ts nodes=${tsDiagram.ir.nodes.length} edges=${tsDiagram.ir.edges.length}; ` +
          `py nodes=${pythonResult.ir.nodes.length} edges=${pythonResult.ir.edges.length})`,
      );
    }
  }

  const aggregate = scores.length === 0 ? 1 : scores.reduce((sum, value) => sum + value, 0) / scores.length;
  console.log(
    `PARITY ${aggregate.toFixed(4)} (min ${ANALYZER_PARITY_MIN}, ${scores.length} diagram comparisons)`,
  );
  return aggregate >= ANALYZER_PARITY_MIN ? 0 : 1;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`PARITY_FAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
