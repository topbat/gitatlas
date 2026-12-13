import { describe, it, expect } from "vitest";
import { eq, sql } from "drizzle-orm";
import { buildServer } from "./server.js";
import { seed } from "./seed.js";
import { createTestDb, chunks } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import type { GatewayClient } from "@gitatlas/rag-worker";

/** 注入用 Mock 网关：返回可通过引用校验的 JSON（测试不依赖真实 ai-gateway） */
const goodGateway: GatewayClient = async () => ({
  content: JSON.stringify({
    answer: "PagedAttention 以 block 为粒度分配 KV cache，不足时由调度器抢占。",
    citations: [{ path: "vllm/v1/core/scheduler.py", lines: [5, 20] }],
    confidence: 0.85,
  }),
  model: "deepseek-flash",
  usage: { costUsd: 0.001 },
});

const badGateway: GatewayClient = async () => ({
  content: "not json at all",
  model: "deepseek-flash",
  usage: { costUsd: 0.001 },
});

const chunkCount = async (db: Db, repoId: number) => {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(chunks)
    .where(eq(chunks.repoId, repoId));
  return row?.n ?? 0;
};

describe("POST /v1/repos/:id/ask", () => {
  it("lazily indexes demo files then answers with citations", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db, gatewayClient: goodGateway });
    const list = await app.inject({ method: "GET", url: "/v1/rankings?limit=10" });
    const codexId = (list.json().items as Array<{ fullName: string; repoId: number }>)
      .find((r) => r.fullName === "openai/codex")!.repoId;

    expect(await chunkCount(db, codexId)).toBe(0); // 尚未建索引

    const res = await app.inject({
      method: "POST",
      url: `/v1/repos/${codexId}/ask`,
      payload: { question: "PagedAttention 是如何分配 KV cache 的？" },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.degraded).toBe(false);
    expect(body.confidence).toBeGreaterThan(0);
    expect(body.citations[0].path).toBe("vllm/v1/core/scheduler.py");

    // 惰性建索引：3 个内置演示文件各产 1 个 chunk
    expect(await chunkCount(db, codexId)).toBe(3);
    // 第二次调用不重复建索引
    await app.inject({
      method: "POST",
      url: `/v1/repos/${codexId}/ask`,
      payload: { question: "插件注册表如何工作？" },
    });
    expect(await chunkCount(db, codexId)).toBe(3);
  });

  it("falls back to degraded answer when gateway is unusable", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db, gatewayClient: badGateway });
    const list = await app.inject({ method: "GET", url: "/v1/rankings?limit=10" });
    const vllmId = (list.json().items as Array<{ fullName: string; repoId: number }>)
      .find((r) => r.fullName === "vllm-project/vllm")!.repoId;

    const res = await app.inject({
      method: "POST",
      url: `/v1/repos/${vllmId}/ask`,
      payload: { question: "调度器怎么工作？" },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.degraded).toBe(true);
    expect(body.citations).toEqual([]);
    expect(body.confidence).toBe(0);
  });

  it("400 on empty question / 404 on unknown repo", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db, gatewayClient: goodGateway });
    const bad = await app.inject({
      method: "POST", url: "/v1/repos/1/ask", payload: { question: "" },
    });
    expect(bad.statusCode).toBe(400);
    const missing = await app.inject({
      method: "POST", url: "/v1/repos/9999/ask", payload: { question: "q" },
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe("runbook / devcontainer", () => {
  const NODE_FILES = {
    "package.json": JSON.stringify({
      name: "demo",
      scripts: { dev: "node server.js", build: "node build.js" },
    }),
    "pnpm-lock.yaml": "lockfileVersion: '9.0'\n", // 生成器按内容真值判定包管理器
  };

  it("generates + verifies runbook (grade A via MockSandbox), stores snapshot", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db });
    const list = await app.inject({ method: "GET", url: "/v1/rankings?limit=10" });
    const codexId = (list.json().items as Array<{ fullName: string; repoId: number }>)
      .find((r) => r.fullName === "openai/codex")!.repoId;

    const res = await app.inject({
      method: "POST",
      url: `/v1/repos/${codexId}/runbook`,
      payload: { files: NODE_FILES },
    });
    expect(res.statusCode).toBe(200);
    const { runbook, verification } = res.json();
    expect(runbook.stack).toBe("node");
    expect(runbook.steps.some((s: { command: string }) => s.command.includes("pnpm install"))).toBe(true);
    expect(verification.grade).toBe("A"); // 全步骤通过 + 探活 200 + 无手动配置
    expect(verification.sandbox).toBe("mock");
    expect(verification.steps.every((s: { passed: boolean }) => s.passed)).toBe(true);
  });

  it("runbook 400 without files", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db });
    const res = await app.inject({ method: "POST", url: "/v1/repos/1/runbook", payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it("devcontainer prefers stored runbook snapshot, falls back to demo files", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db });
    const list = await app.inject({ method: "GET", url: "/v1/rankings?limit=10" });
    const codexId = (list.json().items as Array<{ fullName: string; repoId: number }>)
      .find((r) => r.fullName === "openai/codex")!.repoId;

    // 无快照 → 内置演示文件（Python 源码但无 manifest → base 镜像兜底）
    const fallback = await app.inject({ method: "GET", url: `/v1/repos/${codexId}/devcontainer` });
    expect(fallback.json().source).toBe("demo");
    expect(fallback.json().devcontainer.image).toContain("base");

    // 上传 node 快照后 → TypeScript 镜像 + pnpm 安装
    await app.inject({
      method: "POST", url: `/v1/repos/${codexId}/runbook`,
      payload: { files: NODE_FILES },
    });
    const res = await app.inject({ method: "GET", url: `/v1/repos/${codexId}/devcontainer` });
    expect(res.json().source).toBe("runbook");
    expect(res.json().devcontainer.image).toContain("typescript-node");
    expect(res.json().devcontainer.postCreateCommand).toBe("pnpm install");
  });
});
