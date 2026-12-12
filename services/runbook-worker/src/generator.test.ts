import { describe, it, expect } from "vitest";
import { generateRunbook, verifyRunbook, type RepoFileSnapshot } from "./generator.js";
import type { SandboxProvider } from "./schema.js";

const baseSnapshot: RepoFileSnapshot = {
  repoId: 1,
  fullName: "acme/demo-app",
  commitSha: "abc1234def5678",
  files: {},
};

/** 可编程沙箱：按命令前缀返回退出码 */
function fakeSandbox(rules: Record<string, number>, httpStatus: number | null = 200): SandboxProvider {
  return {
    name: "mock",
    async run(command) {
      for (const [prefix, code] of Object.entries(rules)) {
        if (command.startsWith(prefix)) return { exitCode: code, durationMs: 120 };
      }
      return { exitCode: 0, durationMs: 50 };
    },
    async probeHttp() {
      return httpStatus;
    },
  };
}

describe("detectStack + generateRunbook", () => {
  it("node: install/build/dev steps from package.json scripts", () => {
    const rb = generateRunbook({
      ...baseSnapshot,
      files: {
        "package.json": JSON.stringify({ scripts: { build: "tsc", dev: "next dev" } }),
        "pnpm-lock.yaml": "lockfile",
      },
    });
    expect(rb.stack).toBe("node");
    expect(rb.steps.map((s) => s.kind)).toEqual(["install", "build", "run"]);
    expect(rb.steps[0]!.command).toContain("pnpm install");
    expect(rb.steps[2]!.command).toContain("pnpm run dev");
  });

  it("compose: up -d + ports parsed", () => {
    const rb = generateRunbook({
      ...baseSnapshot,
      files: { "docker-compose.yml": 'services:\n  web:\n    ports: ["3000:3000"]' },
    });
    expect(rb.stack).toBe("compose");
    expect(rb.steps.some((s) => s.command.includes("docker compose up -d"))).toBe(true);
    expect(rb.ports).toContain(3000);
  });

  it("unknown stack grades D via verifier", async () => {
    const rb = generateRunbook({ ...baseSnapshot, files: {} });
    expect(rb.stack).toBe("unknown");
    const v = await verifyRunbook(rb, fakeSandbox({}));
    expect(v.grade).toBe("D");
  });

  it("python + fastapi: uvicorn run step", () => {
    const rb = generateRunbook({
      ...baseSnapshot,
      files: { "pyproject.toml": "[project]\ndependencies = ['fastapi', 'uvicorn']" },
    });
    expect(rb.stack).toBe("python");
    expect(rb.steps.at(-1)!.command).toContain("uvicorn");
  });
});

describe("verifyRunbook grading", () => {
  const nodeSnapshot: RepoFileSnapshot = {
    ...baseSnapshot,
    files: {
      "package.json": JSON.stringify({ scripts: { dev: "vite" } }),
      ".env.example": "DB_URL=",
    },
  };

  it("A: all pass + HTTP 200 + no manual config", async () => {
    const clean: RepoFileSnapshot = { ...nodeSnapshot, files: { "package.json": JSON.stringify({ scripts: { dev: "vite" } }) } };
    const rb = generateRunbook(clean);
    rb.ports = [5173];
    const v = await verifyRunbook(rb, fakeSandbox({}, 200));
    expect(v.grade).toBe("A");
    expect(v.steps.every((s) => s.passed)).toBe(true);
  });

  it("B: pass but requires manual config (.env.example detected)", async () => {
    const rb = generateRunbook(nodeSnapshot);
    rb.ports = [5173];
    const v = await verifyRunbook(rb, fakeSandbox({}, 200));
    expect(v.grade).toBe("B");
    expect(rb.notes.some((n) => n.includes("密钥"))).toBe(true);
  });

  it("C: failing step", async () => {
    const rb = generateRunbook(nodeSnapshot);
    const v = await verifyRunbook(rb, fakeSandbox({ "npm install": 1, "cp .env": 0 }, 200));
    expect(v.grade).toBe("C");
    expect(v.steps.find((s) => !s.passed)?.exitCode).toBe(1);
  });
});
