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
    expect(Object.keys(usage.json())).toContain("translate|deepseek-flash");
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
