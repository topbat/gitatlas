/**
 * 静态分析器验收测试。
 *
 * 三类输入：
 * 1. services/analyzer/tests/fixtures/demo-repo —— 与 Python 参考实现共用的基准
 *    （节点/边/环/分层逐项对齐 conftest.py 的期望值）；
 * 2. test/fixtures/ts-app —— 自造 TS 仓库：tsconfig 别名、相对导入、真实外部依赖、
 *    一条故意解析不到的 `./missing`（诚实计数 unresolvedImports）；
 * 3. test/fixtures/py-app —— 自造 Python 仓库：包模块、循环依赖、路由指纹，
 *    另含 Go/Rust/Ruby 源文件用于断言 `regex-only adapter` 降级声明。
 *
 * 最后一条守卫：同一仓库两次运行必须 JSON 深相等（无时间戳、排序稳定）。
 */

import { fileURLToPath } from "node:url";

import type { AnalyzerResult } from "@gitatlas/shared";
import { describe, expect, it } from "vitest";

import { analyzeRepository } from "../src/index.js";

function fixture(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}/`, import.meta.url));
}

const DEMO_REPO = fileURLToPath(
  new URL("../../../services/analyzer/tests/fixtures/demo-repo/", import.meta.url),
);

function analyze(root: string, overrides: Partial<{ commitSha: string; repoId: number }> = {}) {
  return analyzeRepository({
    root,
    commitSha: overrides.commitSha ?? "deadbeef000",
    repoId: overrides.repoId ?? 7,
  });
}

function diagramOf(result: AnalyzerResult, type: AnalyzerResult["diagrams"][number]["type"]) {
  const diagram = result.diagrams.find((item) => item.type === type);
  if (!diagram) throw new Error(`缺少图型：${type}`);
  return diagram;
}

function layersOf(result: AnalyzerResult): Record<string, string> {
  const ir = diagramOf(result, "module_dep").ir;
  return Object.fromEntries(ir.nodes.map((node) => [node.id, node.layer]));
}

function edgeTuples(result: AnalyzerResult): Array<[string, string]> {
  return diagramOf(result, "module_dep").ir.edges.map((edge) => [edge.src, edge.dst]);
}

function modulePaths(result: AnalyzerResult): string[] {
  return result.modules.map((module) => module.path);
}

describe("demo-repo（与 Python 参考实现同口径）", () => {
  it("模块节点与边完全对齐 conftest.py 的期望值", async () => {
    const result = await analyze(DEMO_REPO);
    const ir = diagramOf(result, "module_dep").ir;

    expect(new Set(ir.nodes.map((node) => node.id))).toEqual(
      new Set([
        "mod:app",
        "mod:app/svc",
        "mod:app/domain",
        "mod:app/infra",
        "mod:web",
        "mod:web/helpers",
      ]),
    );
    expect(new Set(edgeTuples(result))).toEqual(
      new Set([
        ["mod:app", "mod:app/svc"],
        ["mod:app", "mod:app/infra"],
        ["mod:app/svc", "mod:app/domain"],
        ["mod:app/svc", "mod:app/infra"],
        ["mod:app/domain", "mod:app/svc"],
        ["mod:web", "mod:web/helpers"],
      ]),
    );
    expect(result.cycles).toEqual([["app/domain", "app/svc"]]);
    expect(result.metrics.unresolvedImports).toBe(0);
  });

  it("分层与分组沿用 layers.py 的规则", async () => {
    const result = await analyze(DEMO_REPO);
    expect(layersOf(result)).toMatchObject({
      "mod:app": "entry",
      "mod:app/svc": "svc",
      "mod:app/domain": "domain",
      "mod:app/infra": "infra",
    });
    const groupIds = diagramOf(result, "module_dep").ir.groups.map((group) => group.id);
    expect(groupIds).toEqual(["g:app", "g:web"]);
  });

  it("三种图都是 origin=static、版本与 commit 稳定", async () => {
    const result = await analyze(DEMO_REPO);
    expect(result.version).toBe("analyzer-ts/v1");
    expect(result.commitSha).toBe("deadbeef000");
    expect(result.diagrams.map((item) => item.type)).toEqual([
      "module_dep",
      "c4_component",
      "sequence",
    ]);
    for (const diagram of result.diagrams) {
      expect(diagram.ir.version).toBe("ir/v1");
      expect(diagram.ir.commitSha).toBe("deadbeef000");
      expect(diagram.ir.edges.every((edge) => edge.origin === "static")).toBe(true);
    }
    // Python 侧只有 stdlib ast；TS 侧是 regex 适配器，必须显式声明降级
    expect(result.warnings).toContain("regex-only adapter: python");
  });

  it("关键文件按 entry→core→config→doc 连续编号", async () => {
    const result = await analyze(DEMO_REPO);
    expect(result.keyFiles[0]).toMatchObject({ path: "app/main.py", role: "entry", order: 1 });
    expect(result.keyFiles.map((file) => file.order)).toEqual(
      result.keyFiles.map((_, index) => index + 1),
    );
    expect(new Set(result.keyFiles.map((file) => file.path)).size).toBe(result.keyFiles.length);
    const rank: Record<string, number> = { entry: 0, core: 1, config: 2, test: 3, doc: 4 };
    const priorities = result.keyFiles.map((file) => rank[file.role]);
    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
  });

  it("includeExtensions 收窄输入时语言与文件数同步变化", async () => {
    const result = await analyzeRepository({
      root: DEMO_REPO,
      commitSha: "deadbeef000",
      repoId: 7,
      includeExtensions: [".py"],
    });
    expect(result.metrics.files).toBe(9);
    expect(result.language).toBe("Python");
    expect(result.techStack.map((item) => item.name)).toEqual(["Python"]);
  });
});

describe("ts-app fixture（TypeScript Compiler API + tsconfig 别名）", () => {
  it("真实解析相对导入与 @/* 别名", async () => {
    const result = await analyze(fixture("ts-app"));
    expect(new Set(edgeTuples(result))).toEqual(
      new Set([
        ["mod:entry.ts", "mod:web/src"],
        ["mod:web/src", "mod:web/lib"],
        ["mod:web/src", "mod:web/src/service"],
        ["mod:web/src/service", "mod:web/src"],
      ]),
    );
    const aliasEdge = diagramOf(result, "module_dep").ir.edges.find(
      (edge) => edge.src === "mod:web/src" && edge.dst === "mod:web/src/service",
    );
    expect(aliasEdge?.confidence).toBe(0.9);
    expect(layersOf(result)["mod:web/src"]).toBe("entry");
  });

  it("模块环、关键文件顺序与技术栈均可复现", async () => {
    const result = await analyze(fixture("ts-app"));
    expect(result.cycles).toEqual([["web/src", "web/src/service"]]);
    expect(modulePaths(result)).toEqual([
      "entry.ts",
      "web/lib",
      "web/src",
      "web/src/service",
    ]);
    expect(result.keyFiles[0]).toMatchObject({ path: "web/src/main.ts", role: "entry" });
    expect(result.keyFiles.map((file) => file.order)).toEqual(
      result.keyFiles.map((_, index) => index + 1),
    );
    expect(result.techStack).toContainEqual({ name: "React", kind: "framework", confidence: 0.9 });
    expect(result.techStack).toContainEqual({ name: "TypeScript", kind: "build", confidence: 0.9 });
    expect(result.techStack).toContainEqual({ name: "Node.js", kind: "runtime", confidence: 0.9 });
  });

  it("解析不到的内部 import 诚实计数并给出样例", async () => {
    const result = await analyze(fixture("ts-app"));
    expect(result.metrics.unresolvedImports).toBe(1);
    expect(result.warnings.some((warning) => warning.startsWith("unresolved imports: 1"))).toBe(
      true,
    );
    expect(result.warnings.join("\n")).toContain("entry.ts:2 ./missing");
    // 外部依赖（react）不算未解析
    expect(result.warnings.join("\n")).not.toContain("react");
  });
});

describe("py-app fixture（Python/Go/Rust/Ruby 正则适配器）", () => {
  it("包模块、循环依赖与跨层边", async () => {
    const result = await analyze(fixture("py-app"));
    expect(modulePaths(result)).toEqual([
      "shop",
      "shop/domain",
      "shop/infra",
      "shop/services",
      "tools",
    ]);
    expect(result.modules.find((module) => module.path === "shop")?.deps).toEqual([
      "shop/infra",
      "shop/services",
    ]);
    expect(result.modules.find((module) => module.path === "shop")?.entry).toBe(true);
    expect(result.cycles).toEqual([["shop/domain", "shop/services"]]);
    expect(result.metrics.unresolvedImports).toBe(0);
  });

  it("目录分层与 Python 参考规则一致", async () => {
    const result = await analyze(fixture("py-app"));
    expect(layersOf(result)).toMatchObject({
      "mod:shop": "entry",
      "mod:shop/services": "svc",
      "mod:shop/domain": "domain",
      "mod:shop/infra": "infra",
    });
  });

  it("非 AST 语言都显式声明 regex-only", async () => {
    const result = await analyze(fixture("py-app"));
    expect(result.warnings).toEqual([
      "regex-only adapter: python",
      "regex-only adapter: go",
      "regex-only adapter: rust",
      "regex-only adapter: ruby",
    ]);
    expect(result.techStack.map((item) => item.name)).toEqual([
      "Python",
      "Go",
      "Ruby",
      "Rust",
      "FastAPI",
    ]);
  });

  it("路由指纹产出 entry→api 的 flow 与分层有序的时序参与者", async () => {
    const result = await analyze(fixture("py-app"));
    expect(result.flow[0]).toMatchObject({
      order: 1,
      from: "file:shop/main.py",
      to: "file:shop/api.py",
      label: "GET /orders",
    });
    expect(result.flow[0].evidence).toBe("shop/main.py:5");
    expect(result.flow.map((step) => step.order)).toEqual(
      result.flow.map((_, index) => index + 1),
    );
    const order: Record<string, number> = { entry: 0, api: 1, svc: 2, domain: 3, infra: 4 };
    const participantLayers = diagramOf(result, "sequence").ir.nodes.map((node) => node.layer);
    expect(participantLayers).toEqual(["entry", "api", "svc", "domain", "infra"]);
    expect(participantLayers.map((layer) => order[layer])).toEqual(
      participantLayers.map((layer) => order[layer]).sort((a, b) => a - b),
    );
    expect(diagramOf(result, "sequence").steps).toEqual(result.flow);
  });
});

describe("确定性", () => {
  it("同一仓库两次运行 JSON 深相等（含 demo-repo）", async () => {
    const first = await analyze(DEMO_REPO);
    const second = await analyze(DEMO_REPO);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it("同一仓库两次运行 JSON 深相等（含自造 fixture）", async () => {
    const first = await analyze(fixture("ts-app"));
    const second = await analyze(fixture("ts-app"));
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});
