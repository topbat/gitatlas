/**
 * V1 端到端集成演示（无凭据模式）：
 * Python analyzer 产出 IR → shared zod 校验 → ELK 布局 → Mermaid 导出 → 深读 7 章落库（PGlite）
 * 运行：pnpm e2e
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DiagramIrSchema } from "@gitatlas/shared";
import { layoutDiagram, toMermaid } from "@gitatlas/diagram-builder";
import { createTestDb, repos } from "@gitatlas/db";
import { runDeepDive, type GatewayClient, type StaticContext } from "@gitatlas/deepdive-worker";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const pyExe = join(root, "services", "analyzer", ".venv", "Scripts", "python.exe");
const fixture = join(root, "services", "analyzer", "tests", "fixtures", "demo-repo");

function step(name: string): void {
  console.log(`\n=== ${name} ===`);
}

if (!existsSync(pyExe)) {
  console.error(`analyzer venv not found at ${pyExe}`);
  process.exit(1);
}

// 1) Python analyzer → IR
step("1. analyzer (Python tree-sitter)");
const tmp = mkdtempSync(join(tmpdir(), "gitatlas-e2e-"));
const irPath = join(tmp, "ir.json");
const r = spawnSync(pyExe, [
  "-m", "gitatlas_analyzer.cli", fixture, "--out", irPath, "--type", "module_dep",
], { encoding: "utf8" });
if (r.status !== 0) {
  console.error(r.stdout, r.stderr);
  process.exit(1);
}
console.log(r.stdout.trim());

// 2) zod 校验（跨语言契约）
step("2. validate IR against shared schema");
const ir = DiagramIrSchema.parse(JSON.parse(readFileSync(irPath, "utf8")).ir);
console.log(`ir/v1 OK: nodes=${ir.nodes.length} edges=${ir.edges.length} groups=${ir.groups.length}`);
const staticEdges = ir.edges.filter((e) => e.origin === "static");
if (staticEdges.length !== ir.edges.length) {
  console.error("non-static edge found — LLM 连线红线被违反");
  process.exit(1);
}
console.log(`all ${staticEdges.length} edges origin=static ✓`);

// 3) ELK 布局
step("3. diagram-builder ELK layout");
const layout = await layoutDiagram(ir);
const positioned = layout.nodes.filter((n) => Number.isFinite(n.x) && Number.isFinite(n.y));
console.log(`layout: ${positioned.length}/${ir.nodes.length} nodes positioned`);
if (positioned.length !== ir.nodes.length) process.exit(1);

// 4) Mermaid 导出
step("4. mermaid export");
const m = toMermaid(ir);
if (!m) {
  console.error("mermaid export unexpectedly null");
  process.exit(1);
}
console.log(`mermaid: ${m.mermaid.split("\n").length} lines, mapping=${JSON.stringify(m.mapping)}`);

// 5) 深读 7 章落库（mock gateway）
step("5. deep dive (mock gateway -> PGlite)");
const { db } = await createTestDb();
await db.insert(repos).values({
  githubId: 1,
  fullName: "demo/demo-repo",
  tier: "A",
  headSha: ir.commitSha,
});
const knownPaths = ir.nodes.map((n) => n.path ?? "").filter(Boolean);
const ctx: StaticContext = {
  repoId: 1,
  fullName: "demo/demo-repo",
  commitSha: ir.commitSha,
  tier: "A",
  modules: ir.nodes.map((n) => ({ id: n.id, label: n.label, path: n.path ?? n.id })),
  fileSummaries: knownPaths.map((p) => ({ path: p, summary: "demo summary" })),
  knownPaths: new Set(knownPaths),
};
const gateway: GatewayClient = async (req) => {
  const id = /章节：(\w+_?\w*)/.exec(req.messages[0]!.content)?.[1] ?? "A1_architecture";
  const claims = Array.from({ length: id === "A5_principles" ? 3 : 1 }, () => ({
    kind: id === "A5_principles" ? "violation" : "pattern",
    statement: "demo claim",
    evidence: [{ path: knownPaths[0], lines: [1, 10], commitSha: ir.commitSha }],
    factOrInference: "fact",
    confidence: 0.9,
  }));
  return {
    content: JSON.stringify({ id, title: id, status: "final", confidence: 0.85, claims, figures: [], quiz: [] }),
    model: req.requirePro ? "deepseek-v4-pro" : "deepseek-flash",
    usage: { costUsd: 0.01 },
  };
};
const result = await runDeepDive(ctx, gateway, db);
console.log(`deepdive: persisted=${result.persisted}/7 partials=${result.partials}`);
if (result.persisted !== 7) process.exit(1);

rmSync(tmp, { recursive: true, force: true });
console.log("\nE2E PASS ✓");
