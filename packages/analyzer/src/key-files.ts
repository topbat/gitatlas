/**
 * 关键文件（学习路径的阅读顺序）：PageRank 排序 + role 判定。
 *
 * 排序口径（确定性，写进 docs/ANALYZER.md）：
 *   role 优先级 entry(0) < core(1) < config(2) < test(3) < doc(4)；
 *   同 role 内 entry/core/test 按 PageRank 降序、再按路径升序，config/doc 按路径升序。
 * 限额：entry ≤3、core ≤8、config ≤2、test ≤1、doc ≤2，order 从 1 连续编号。
 */

import * as fs from "node:fs";
import * as nodePath from "node:path";

import type { AnalyzerKeyFile } from "@gitatlas/shared";

import { isEntryFile } from "./fingerprints.js";
import type { Graph } from "./modules.js";
import { compareStr, round } from "./util.js";

const ROLE_PRIORITY: Record<AnalyzerKeyFile["role"], number> = {
  entry: 0,
  core: 1,
  config: 2,
  test: 3,
  doc: 4,
};

const LIMITS: Record<AnalyzerKeyFile["role"], number> = {
  entry: 3,
  core: 8,
  config: 2,
  test: 1,
  doc: 2,
};

const CONFIG_CANDIDATES = [
  "package.json",
  "pnpm-workspace.yaml",
  "tsconfig.json",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "Gemfile",
  "Dockerfile",
  "docker-compose.yml",
  "Makefile",
  "setup.py",
];

const DOC_CANDIDATES = ["README.md", "README.rst", "docs/index.md", "docs/ARCHITECTURE.md"];

const TEST_RE = /(^|\/)(?:__tests__|tests?|spec)\//i;
const TEST_FILE_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$|^test_.*\.py$|_test\.py$/i;

export function roleOf(rel: string): AnalyzerKeyFile["role"] | null {
  if (TEST_RE.test(rel) || TEST_FILE_RE.test(rel)) return "test";
  if (isEntryFile(rel)) return "entry";
  if (rel.endsWith(".md") || rel.endsWith(".mdx") || rel.endsWith(".rst")) return "doc";
  return "core";
}

export function buildKeyFiles(args: {
  root: string;
  fileGraph: Graph;
  maxCore?: number;
}): AnalyzerKeyFile[] {
  const { fileGraph } = args;
  const ranks = fileGraph.metrics.pagerank;
  const sourceFiles = fileGraph.nodeIds
    .map((uid) => (uid.startsWith("file:") ? uid.slice("file:".length) : uid))
    .sort(compareStr);
  const rankOrder = [...sourceFiles].sort(
    (a, b) =>
      (ranks[`file:${b}`] ?? 0) - (ranks[`file:${a}`] ?? 0) || compareStr(a, b),
  );
  const rankIndex = new Map<string, number>();
  rankOrder.forEach((rel, index) => rankIndex.set(rel, index + 1));

  interface Candidate {
    path: string;
    role: AnalyzerKeyFile["role"];
    pagerank: number | null;
  }

  const candidates: Candidate[] = [];
  for (const rel of sourceFiles) {
    const role = roleOf(rel) ?? "core";
    candidates.push({
      path: rel,
      role,
      pagerank: round(ranks[`file:${rel}`] ?? 0),
    });
  }
  for (const rel of CONFIG_CANDIDATES) {
    const relPath = rel.replace(/\//g, "/");
    if (fs.existsSync(nodePath.join(args.root, relPath))) {
      candidates.push({ path: relPath, role: "config", pagerank: null });
    }
  }
  for (const rel of DOC_CANDIDATES) {
    if (fs.existsSync(nodePath.join(args.root, rel))) {
      candidates.push({ path: rel, role: "doc", pagerank: null });
    }
  }

  // 同一路径只保留一个 role（源码角色优先于固定清单）
  const byPath = new Map<string, Candidate>();
  for (const candidate of candidates) {
    if (!byPath.has(candidate.path)) byPath.set(candidate.path, candidate);
  }

  const ordered: Candidate[] = [];
  for (const role of ["entry", "core", "config", "test", "doc"] as const) {
    const limit = role === "core" ? (args.maxCore ?? LIMITS.core) : LIMITS[role];
    const group = [...byPath.values()]
      .filter((candidate) => candidate.role === role)
      .sort((a, b) => {
        if (role === "entry" || role === "core" || role === "test") {
          return (b.pagerank ?? 0) - (a.pagerank ?? 0) || compareStr(a.path, b.path);
        }
        return compareStr(a.path, b.path);
      })
      .slice(0, limit);
    ordered.push(...group);
  }

  return ordered.map((candidate, index) => {
    const rank = rankIndex.get(candidate.path);
    let reason: string;
    if (candidate.role === "entry") reason = `入口文件（PageRank #${rank ?? "-"}）`;
    else if (candidate.role === "core") reason = `核心模块（PageRank #${rank ?? "-"}）`;
    else if (candidate.role === "config") reason = "构建/依赖清单";
    else if (candidate.role === "test") reason = "测试样例（最快看到用法）";
    else reason = "项目文档";
    return {
      path: candidate.path,
      role: candidate.role,
      pagerank: candidate.pagerank,
      order: index + 1,
      reason,
    };
  });
}
