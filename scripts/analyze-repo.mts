/**
 * 仓库分析编排 CLI（V1 W12–W13 的无队列直调版）：
 *   pnpm analyze <repo-path> <owner/name> [--out dist/demo]
 * 流程：analyzer(module_dep+tree) → zod 校验 → ELK 布局 → Mermaid → 深读 7 章落库（PGlite 演示库 / DATABASE_URL）
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DiagramIrSchema } from "@gitatlas/shared";
import { layoutDiagram, toMermaid } from "@gitatlas/diagram-builder";
import { createTestDb, createDb, repos, diagramIr, type Db } from "@gitatlas/db";
import { runDeepDive, type GatewayClient, type StaticContext } from "@gitatlas/deepdive-worker";

const args = process.argv.slice(2);
const repoPath = args[0];
const fullName = args[1] ?? "demo/repo";
const gatewayUrl = process.env.GATEWAY_URL ?? "http://localhost:4100";

if (!repoPath || !existsSync(repoPath)) {
  console.error("usage: pnpm analyze <repo-path> [owner/name]");
  process.exit(2);
}

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const pyExe = join(root, "services", "analyzer", ".venv", "Scripts", "python.exe");
if (!existsSync(pyExe)) {
  console.error("analyzer venv missing — run: cd services/analyzer && python -m venv .venv && .venv/Scripts/pip install -e .");
  process.exit(2);
}

function runAnalyzer(type: string, outPath: string): void {
  const r = spawnSync(pyExe, ["-m", "gitatlas_analyzer.cli", repoPath, "--out", outPath, "--type", type], {
    encoding: "utf8",
  });
  if (r.status !== 0) {
    console.error(r.stdout, r.stderr);
    process.exit(1);
  }
  console.log(`[${type}] ${r.stdout.trim().split("\n").at(-1)}`);
}

async function persistDiagram(db: Db, repoId: number, commitSha: string, type: string, ir: unknown, layout: unknown) {
  await db
    .insert(diagramIr)
    .values({ repoId, commitSha, diagramType: type, ir: ir as object, layout: layout as object })
    .onConflictDoUpdate({
      target: [diagramIr.repoId, diagramIr.commitSha, diagramIr.diagramType],
      set: { ir: ir as object, layout: layout as object },
    });
}

const db = process.env.DATABASE_URL ? createDb(process.env.DATABASE_URL) : (await createTestDb()).db;
const tmp = mkdtempSync(join(tmpdir(), "gitatlas-analyze-"));

// 1) 模块依赖 IR
const depPath = join(tmp, "module_dep.json");
runAnalyzer("module_dep", depPath);
const dep = JSON.parse(readFileSync(depPath, "utf8"));
const ir = DiagramIrSchema.parse(dep.ir);
console.log(`module_dep: nodes=${ir.nodes.length} edges=${ir.edges.length} groups=${ir.groups.length}`);

// 2) 目录树 IR
const treePath = join(tmp, "tree.json");
runAnalyzer("tree", treePath);
const tree = DiagramIrSchema.parse(JSON.parse(readFileSync(treePath, "utf8")).ir);

// 3) 布局 + Mermaid
const layout = await layoutDiagram(ir);
const m = toMermaid(ir);
console.log(`layout positioned ${layout.nodes.length}/${ir.nodes.length}; mermaid ${m ? "ok" : "null"}`);

// 4) 仓库行（幂等）
const inserted = await db
  .insert(repos)
  .values({ githubId: Date.now() % 1e9, fullName, tier: "B", headSha: ir.commitSha })
  .onConflictDoUpdate({ target: repos.fullName, set: { headSha: ir.commitSha } })
  .returning();
const repoId = inserted[0]!.id;

// 5) 落图
await persistDiagram(db, repoId, ir.commitSha, "module_dep", ir, layout);
await persistDiagram(db, repoId, ir.commitSha, "tree", tree, null);
console.log("diagram_ir persisted: module_dep + tree");

// 6) 深读（走真实网关；未启动网关时报错退出）
const knownPaths = ir.nodes.map((n) => n.path ?? "").filter(Boolean);
const ctx: StaticContext = {
  repoId,
  fullName,
  commitSha: ir.commitSha,
  tier: "B",
  modules: ir.nodes.map((n) => ({ id: n.id, label: n.label, path: n.path ?? n.id })),
  fileSummaries: knownPaths.map((p) => ({ path: p, summary: "见仓库源码" })),
  knownPaths: new Set(knownPaths),
};
const gateway: GatewayClient = async (req) => {
  const res = await fetch(`${gatewayUrl}/v1/complete`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(`gateway ${res.status}: ${await res.text()}`);
  return (await res.json()) as { content: string; model: string; usage: { costUsd: number } };
};
const dd = await runDeepDive(ctx, gateway, db);
console.log(`deepdive: persisted=${dd.persisted}/7 partials=${dd.partials}`);
if (dd.persisted === 0) {
  console.error("deep dive failed — is ai-gateway running? (pnpm --filter @gitatlas/ai-gateway dev)");
  process.exit(1);
}

rmSync(tmp, { recursive: true, force: true });
console.log(`\nDONE ✓ repoId=${repoId} (${fullName} @ ${ir.commitSha.slice(0, 7)})`);
