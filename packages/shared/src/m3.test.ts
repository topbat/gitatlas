import { describe, it, expect } from "vitest";
import { notificationCopy } from "./notify.js";
import { isSessionUser, ANONYMOUS_USER_ID } from "./auth.js";
import { citationAccuracy, summarizeVerdicts, type AskCitation } from "./qa.js";
import { canonicalIr, parityScore, ANALYZER_PARITY_MIN } from "./analyzer.js";
import type { DiagramIr } from "./ir.js";

const ir = (nodes: Array<[string, string]>, edges: Array<[string, string, string]> = []): DiagramIr =>
  ({
    version: "ir/v1",
    commitSha: "abcdef0",
    kind: "module_dep",
    nodes: nodes.map(([id, layer]) => ({ id, label: id, layer })),
    edges: edges.map(([src, dst, type]) => ({ src, dst, type, origin: "static" })),
    groups: [],
    notes: [],
  }) as unknown as DiagramIr;

describe("notificationCopy", () => {
  it("release 用 tag 拼标题，缺摘要时 body 为 null", () => {
    const c = notificationCopy("release", "acme/rocket", { tag: "v1.2.0" });
    expect(c.title).toBe("acme/rocket 发布了 v1.2.0");
    expect(c.body).toBeNull();
  });

  it("release 没有 tag 时退化为通用措辞", () => {
    expect(notificationCopy("release", "acme/rocket", {}).title).toBe("acme/rocket 有新版本");
  });

  it("advisory 带公告 id 时写进标题", () => {
    const c = notificationCopy("advisory", "acme/rocket", { id: "GHSA-x", severity: "high" });
    expect(c.title).toContain("GHSA-x");
    expect(c.body).toBe("high");
  });

  it("payload 为 null 不抛错且不留空标题", () => {
    const c = notificationCopy("archive", "acme/rocket", null);
    expect(c.title.length).toBeGreaterThan(0);
    expect(c.body).toBe("仓库进入只读状态");
  });

  it("忽略非字符串 / 空白字段，不把 '[object Object]' 写进正文", () => {
    const c = notificationCopy("commit", "acme/rocket", { summary: "   ", sha: 1234567 });
    expect(c.body ?? "").not.toContain("[object Object]");
    expect(c.body).toBeNull();
  });

  it("url 优先取 url，其次 htmlUrl", () => {
    expect(notificationCopy("star", "a/b", { url: "u1", htmlUrl: "u2" }).url).toBe("u1");
    expect(notificationCopy("star", "a/b", { htmlUrl: "u2" }).url).toBe("u2");
  });
});

describe("isSessionUser", () => {
  it("接受最小合法会话用户", () => {
    expect(isSessionUser({ id: "1", login: "octocat", provider: "github" })).toBe(true);
  });

  it("拒绝缺字段或 provider 不符的对象", () => {
    expect(isSessionUser(null)).toBe(false);
    expect(isSessionUser({ id: "1", login: "x" })).toBe(false);
    expect(isSessionUser({ id: "1", login: "x", provider: "gitlab" })).toBe(false);
  });

  it("匿名 id 是空会话的兜底（M1 兼容）", () => {
    expect(ANONYMOUS_USER_ID).toBe("anonymous");
  });
});

describe("citationAccuracy", () => {
  const cite = (verdict: AskCitation["verdict"]): AskCitation => ({
    path: "a.ts",
    lines: null,
    quote: null,
    verdict,
  });

  it("无引用返回 null，而不是 0（避免把「没引用」当成「全错」）", () => {
    expect(citationAccuracy({ total: 0, ok: 0, degraded: 0, invalid: 0 })).toBeNull();
  });

  it("ok / 全部按条计", () => {
    const stats = summarizeVerdicts([cite("ok"), cite("ok"), cite("degraded"), cite("invalid")]);
    expect(stats).toEqual({ total: 4, ok: 2, degraded: 1, invalid: 1 });
    expect(citationAccuracy(stats)).toBe(0.5);
  });

  it("全 ok 时为 1", () => {
    expect(citationAccuracy(summarizeVerdicts([cite("ok")]))).toBe(1);
  });
});

describe("analyzer parity", () => {
  it("同一张图 → 1", () => {
    const a = ir([["api", "entry"], ["core", "core"]], [["api", "core", "import"]]);
    expect(parityScore(a, a)).toBe(1);
  });

  it("两侧都为空 → 1（一致地没有东西）", () => {
    expect(parityScore(ir([]), ir([]))).toBe(1);
  });

  it("只有一侧为空 → 0", () => {
    expect(parityScore(ir([["api", "entry"]]), ir([]))).toBe(0);
  });

  it("节点/边部分重合按两侧总数打分", () => {
    const a = ir([["api", "entry"], ["core", "core"]], [["api", "core", "import"]]);
    const b = ir([["api", "entry"], ["db", "infra"]], [["api", "db", "import"]]);
    // 只有 api 节点完全相等（1 条）× 2 / 两侧条目总数 6
    expect(parityScore(a, b)).toBeCloseTo(2 / 6, 5);
  });

  it("层不同算不同节点（迁移门禁要能抓到分层回退）", () => {
    const a = ir([["api", "entry"]]);
    const b = ir([["api", "core"]]);
    expect(parityScore(a, b)).toBe(0);
  });

  it("canonicalIr 排序且只保留判定字段", () => {
    const c = canonicalIr(ir([["b", "core"], ["a", "entry"]], [["b", "a", "import"]]));
    expect(c.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(Object.keys(c.nodes[0]!)).toEqual(["id", "layer"]);
    expect(Object.keys(c.edges[0]!)).toEqual(["src", "dst", "type"]);
  });

  it("门禁阈值就是计划里的 90%", () => {
    expect(ANALYZER_PARITY_MIN).toBe(0.9);
  });
});
