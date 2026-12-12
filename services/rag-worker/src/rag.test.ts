import { describe, it, expect } from "vitest";
import { chunkFile, chunkRepo } from "./chunk.js";
import { hybridSearch, rrf, type IndexedChunk } from "./search.js";
import { MockEmbedder } from "./embed.js";
import { ask } from "./answer.js";
import { buildIndex } from "./index.js";

const FILES: Record<string, string> = {
  "src/core/scheduler.py": [
    "class Scheduler:",
    "    def schedule(self):",
    "        # PagedAttention block manager",
    "        return self.blocks.allocate()",
    "    def allocate(self):",
    "        ...",
    "".repeat(1),
  ].join("\n"),
  "src/api/server.py": "from core.scheduler import Scheduler\ndef handler():\n    return Scheduler().schedule()\n",
  "README.md": "# demo\nplugin registry setup\n",
};

async function index(): Promise<IndexedChunk[]> {
  return buildIndex(FILES);
}

describe("chunk", () => {
  it("windows lines with step", () => {
    const content = Array.from({ length: 100 }, (_, i) => `line ${i}`).join("\n");
    const chunks = chunkFile("a.py", content);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks[0]!.startLine).toBe(1);
    expect(chunks[1]!.startLine).toBe(31);
  });

  it("skips lockfiles", () => {
    expect(chunkRepo({ "pnpm-lock.yaml": "x", "src/a.ts": "let x = 1" }).map((c) => c.path)).toEqual(["src/a.ts"]);
  });
});

describe("hybrid search", () => {
  it("identifier query ranks bm25 hit first via RRF", async () => {
    const chunks = await index();
    const embedder = new MockEmbedder();
    const [qv] = await embedder.embed(["PagedAttention block allocate scheduler"]);
    const res = hybridSearch(chunks, "PagedAttention allocate", qv!, 3);
    expect(res.merged.length).toBeGreaterThan(0);
    expect(chunks[res.merged[0]!.index]!.path).toBe("src/core/scheduler.py");
  });

  it("rrf merges both lists", () => {
    const merged = rrf(
      [{ index: 1, score: 9 }, { index: 2, score: 5 }],
      [{ index: 2, score: 0.9 }, { index: 3, score: 0.5 }],
      60,
      3,
    );
    expect(merged[0]!.index).toBe(2); // 两路都出现
  });
});

describe("ask", () => {
  const chunks = [
    { path: "src/core/scheduler.py", lang: "python", startLine: 1, endLine: 6, content: "class Scheduler: ...", vec: [] },
  ];

  it("accepts valid citations", async () => {
    const gateway = async () => ({
      content: JSON.stringify({
        answer: "调度器分配 block",
        citations: [{ path: "src/core/scheduler.py", lines: [1, 6] }],
        confidence: 0.9,
      }),
      model: "deepseek-flash",
      usage: { costUsd: 0.001 },
    });
    const res = await ask("调度怎么工作?", chunks, gateway);
    expect(res.degradedToFileLevel).toBe(false);
    expect(res.answer!.answer).toContain("调度");
  });

  it("degrades citations by clamping lines to chunk bounds on drift", async () => {
    const gateway = async () => ({
      content: JSON.stringify({
        answer: "x",
        citations: [{ path: "src/core/scheduler.py", lines: [500, 900] }],
        confidence: 0.8,
      }),
      model: "deepseek-flash",
      usage: { costUsd: 0.001 },
    });
    const res = await ask("q", chunks, gateway);
    expect(res.degradedToFileLevel).toBe(true);
    expect(res.answer!.citations[0]!.lines).toEqual([1, 6]);
  });

  it("unknown file retries then fails", async () => {
    const gateway = async () => ({
      content: JSON.stringify({
        answer: "x",
        citations: [{ path: "nope.py", lines: [1, 2] }],
        confidence: 0.9,
      }),
      model: "deepseek-flash",
      usage: { costUsd: 0.001 },
    });
    const res = await ask("q", chunks, gateway, 2);
    expect(res.answer).toBeNull();
    expect(res.errors.length).toBe(2);
  });
});
