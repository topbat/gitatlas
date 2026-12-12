import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "./server.js";
import { makeChainIr, makeSampleIr } from "./testing.js";

const app = await buildServer();
afterAll(async () => {
  await app.close();
});

describe("Fastify 服务", () => {
  it("GET /health → 200", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true });
  });

  it("POST /v1/layout：返回 5 个节点布局与 5 条边 sections", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/layout",
      payload: makeSampleIr(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.layout.nodes).toHaveLength(5);
    expect(body.layout.edges).toHaveLength(5);
    expect(Number.isFinite(body.layout.nodes[0].x)).toBe(true);
  });

  it("POST /v1/layout：非法 IR → 400", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/layout",
      payload: { version: "nope", nodes: "bad" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_ir");
  });

  it("POST /v1/export/mermaid：70 节点自动降维导出", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/export/mermaid",
      payload: makeChainIr(70),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mermaid).toContain("flowchart LR");
    expect(body.mermaid).toContain("subgraph");
    expect(Object.keys(body.mapping).length).toBeLessThanOrEqual(65);
  });

  it("POST /v1/export/mermaid：sequence 图返回 null", async () => {
    const ir = makeSampleIr();
    ir.diagramType = "seq";
    const res = await app.inject({
      method: "POST",
      url: "/v1/export/mermaid",
      payload: ir,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ mermaid: null, mapping: null });
  });
});
