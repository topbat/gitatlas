import { detectStack, type RepoFileSnapshot } from "./generator.js";

/** DevContainer 生成（V1 R4）：确定性规则，栈 → image/features/postCreateCommand */
export type DevContainer = {
  image: string;
  features: string[];
  forwardPorts: number[];
  postCreateCommand: string;
  customizations?: Record<string, unknown>;
};

export function generateDevContainer(snapshot: RepoFileSnapshot): DevContainer {
  const stack = detectStack(snapshot.files);
  switch (stack) {
    case "node": {
      const pnpm = "pnpm-lock.yaml" in snapshot.files;
      return {
        image: "mcr.microsoft.com/devcontainers/typescript-node:22",
        features: pnpm ? ["ghcr.io/devcontainers/features/node:1"] : [],
        forwardPorts: [3000],
        postCreateCommand: pnpm ? "pnpm install" : "npm install",
        customizations: { vscode: { extensions: ["dbaeumer.vscode-eslint"] } },
      };
    }
    case "python": {
      const uv = "uv.lock" in snapshot.files;
      return {
        image: "mcr.microsoft.com/devcontainers/python:3.12",
        features: [],
        forwardPorts: [8000],
        postCreateCommand: uv ? "uv sync" : "pip install -e .",
      };
    }
    case "rust":
      return {
        image: "mcr.microsoft.com/devcontainers/rust:1",
        features: [],
        forwardPorts: [8080],
        postCreateCommand: "cargo build",
      };
    case "go":
      return {
        image: "mcr.microsoft.com/devcontainers/go:1",
        features: [],
        forwardPorts: [8080],
        postCreateCommand: "go mod download",
      };
    case "docker":
    case "compose":
      return {
        image: "mcr.microsoft.com/devcontainers/docker-from-docker:1",
        features: ["ghcr.io/devcontainers/features/docker-in-docker:1"],
        forwardPorts: [],
        postCreateCommand: "docker compose up -d",
      };
    default:
      return {
        image: "mcr.microsoft.com/devcontainers/base:ubuntu",
        features: [],
        forwardPorts: [],
        postCreateCommand: "echo 'inspect README for setup'",
      };
  }
}
