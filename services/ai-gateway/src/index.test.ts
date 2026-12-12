import { describe, it, expect } from "vitest";
import { buildGatewayServer, MockProvider } from "./index.js";

describe("ai-gateway", () => {
  it("routes flash by default and records usage", async () => {
    const app = await buildGatewayServer({ providers: [new MockProvider()] });
    const res = await app.inject({
      method: "POST",
      url: "/v1/complete",
      payload: {
        task: "translate",
        messages: [{ role: "user", content: "Translate: plugin registry" }],
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.model).toBe("deepseek-flash");
    expect(body.usage.cachedTokens).toBeGreaterThan(0);

    const usage = await app.inject({ method: "GET", url: "/usage" });
    expect(Object.keys(usage.json().byTask)).toContain("translate|deepseek-flash");
  });

  it("semantic cache: identical request hits cache with zero cost", async () => {
    const app = await buildGatewayServer({ providers: [new MockProvider()] });
    const payload = {
      task: "translate",
      messages: [{ role: "user", content: "Translate: paged attention" }],
    };
    const first = await app.inject({ method: "POST", url: "/v1/complete", payload });
    expect(first.json().cached).toBeUndefined();
    expect(first.json().usage.costUsd).toBeGreaterThan(0);

    const second = await app.inject({ method: "POST", url: "/v1/complete", payload });
    expect(second.json().cached).toBe(true);
    expect(second.json().usage.costUsd).toBe(0);

    const usage = (await app.inject({ method: "GET", url: "/usage" })).json();
    const entry = usage.byTask["translate|deepseek-flash"];
    expect(entry.calls).toBe(2);
    expect(entry.cacheHits).toBe(1);
  });

  it("requirePro routes to v4-pro", async () => {
    const app = await buildGatewayServer({ providers: [new MockProvider()] });
    const res = await app.inject({
      method: "POST",
      url: "/v1/complete",
      payload: {
        task: "deepdive.chapter",
        requirePro: true,
        messages: [{ role: "user", content: "Analyze tradeoffs" }],
      },
    });
    expect(res.json().model).toBe("deepseek-v4-pro");
  });

  it("rejects invalid payload", async () => {
    const app = await buildGatewayServer({ providers: [new MockProvider()] });
    const res = await app.inject({
      method: "POST",
      url: "/v1/complete",
      payload: { messages: "nope" },
    });
    expect(res.statusCode).toBe(400);
  });
});
