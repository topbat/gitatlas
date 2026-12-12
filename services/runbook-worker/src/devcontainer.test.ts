import { describe, it, expect } from "vitest";
import { generateDevContainer } from "./devcontainer.js";

describe("generateDevContainer", () => {
  it("node + pnpm", () => {
    const dc = generateDevContainer({
      repoId: 1, fullName: "a/b", commitSha: "x",
      files: { "package.json": "{}", "pnpm-lock.yaml": "" },
    });
    expect(dc.image).toContain("typescript-node:22");
    expect(dc.postCreateCommand).toBe("pnpm install");
  });

  it("python uv", () => {
    const dc = generateDevContainer({
      repoId: 1, fullName: "a/b", commitSha: "x",
      files: { "pyproject.toml": "", "uv.lock": "" },
    });
    expect(dc.postCreateCommand).toBe("uv sync");
  });

  it("compose uses docker-in-docker", () => {
    const dc = generateDevContainer({
      repoId: 1, fullName: "a/b", commitSha: "x",
      files: { "docker-compose.yml": "services: {}" },
    });
    expect(dc.features.some((f) => f.includes("docker-in-docker"))).toBe(true);
  });
});
