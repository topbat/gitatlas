/** 服务层测试：HTTP 契约 + 内存模型替身，不依赖真实网关/网络。 */
import { describe, expect, it } from "vitest";
import { buildTranslatorServer } from "./server.js";
import { GOOD_PAIRS, INC_PAIRS, README_SAMPLE, lockedTerms, makeMapFn } from "./testing.js";

describe("translator server", () => {
  it("GET /health", async () => {
    const app = await buildTranslatorServer({ translateFn: makeMapFn([]) });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true });
  });

  it("POST /v1/translate/doc：全量管线 + locked 术语注入", async () => {
    const app = await buildTranslatorServer({ translateFn: makeMapFn(GOOD_PAIRS) });
    const res = await app.inject({
      method: "POST",
      url: "/v1/translate/doc",
      payload: { markdown: README_SAMPLE, terms: lockedTerms() },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.blocks).toHaveLength(2);
    expect(body.quality).toEqual({ codeIntact: true, termViolations: 0 });
    expect(body.merged).toContain("插件注册表");
    expect(body.merged).toContain("npm install -g sample\nsample init --force");
    expect(body.translations.every((t: { status: string }) => t.status === "ok")).toBe(true);
    // DocBlock 契约字段齐备
    expect(body.blocks[0]).toMatchObject({ repoId: 0, path: "doc.md", commitSha: "0000000", blockIndex: 0 });
  });

  it("POST /v1/translate/doc：增量请求只重译变更块", async () => {
    const v1 = ["# Inc Doc", "", "## Alpha", "", "Alpha content one.", "", "## Beta", "", "Beta content two.", ""].join("\n");
    const v2 = v1.replace("Alpha content one.", "Alpha content edited.");
    const app = await buildTranslatorServer({ translateFn: makeMapFn(INC_PAIRS) });
    const first = await app.inject({ method: "POST", url: "/v1/translate/doc", payload: { markdown: v1 } });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json();
    expect(firstBody.calls).toBe(3); // 全量首译
    expect(firstBody.merged).toContain("甲区内容一。");

    const second = await app.inject({
      method: "POST",
      url: "/v1/translate/doc",
      payload: { markdown: v2, previousTranslations: firstBody.translations },
    });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json();
    expect(secondBody.calls).toBe(1); // 只重译变更块
    expect(secondBody.merged).toContain("甲区内容已修改。");
    expect(secondBody.merged).toContain("乙区内容二。"); // 复用旧译文
  });

  it("非法请求 → 400", async () => {
    const app = await buildTranslatorServer({ translateFn: makeMapFn([]) });
    const res = await app.inject({ method: "POST", url: "/v1/translate/doc", payload: { markdown: "" } });
    expect(res.statusCode).toBe(400);
  });
});
