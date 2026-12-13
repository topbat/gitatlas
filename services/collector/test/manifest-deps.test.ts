/**
 * manifest-deps 测试（M3）：纯解析表 + 假 GitHub 客户端（无网络）。
 */

import { describe, expect, it } from "vitest";
import { createTestDb, repoDeps, repos } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import type { GitHubClient } from "../src/client.js";
import { getCollectTask } from "../src/tasks.js";
import {
  makeManifestDepsHandler,
  manifestDepsHandler,
  matchesWorkspaceGlob,
  parseCargoToml,
  parseGoMod,
  parsePackageJson,
  parsePnpmWorkspace,
  parsePyprojectToml,
  parseRequirementsTxt,
} from "../src/handlers/manifest-deps.js";
import type { TaskContext, TaskRepo } from "../src/task-types.js";

const ROOT = "https://api.github.com/repos/acme/demo";
const TREE_SHA = "tree-sha-1";

async function seedRepo(db: Db): Promise<TaskRepo> {
  const [row] = await db
    .insert(repos)
    .values({ githubId: 9_301, fullName: "acme/demo", stars: 1 })
    .returning();
  return { id: row.id, fullName: row.fullName, githubId: row.githubId, tier: "C", owner: "acme", name: "demo" };
}

function context(db: Db, repo: TaskRepo, client: GitHubClient, now = new Date("2026-12-13T12:00:00Z")): TaskContext {
  return {
    task: getCollectTask("manifest-deps")!,
    db,
    client,
    repo,
    repoFullName: repo.fullName,
    owner: repo.owner,
    name: repo.name,
    payload: {},
    now: () => now,
    signal: new AbortController().signal,
    log: () => {},
  };
}

type Reply = { status?: number; data?: unknown };

function fakeGitHub(handler: (url: string) => Reply | undefined): {
  client: GitHubClient;
  calls: string[];
} {
  const calls: string[] = [];
  const client = {
    async requestJson(url: string) {
      calls.push(url);
      const reply = handler(url);
      if (!reply) {
        return { status: 404, data: { message: "Not Found" }, headers: {}, fromCache: false, notModified: false };
      }
      return {
        status: reply.status ?? 200,
        data: reply.data ?? null,
        headers: {},
        fromCache: false,
        notModified: false,
      };
    },
  } as unknown as GitHubClient;
  return { client, calls };
}

function contentsReply(text: string): Reply {
  return {
    data: { content: Buffer.from(text, "utf8").toString("base64"), encoding: "base64" },
  };
}

const ROOT_PACKAGE = JSON.stringify({
  name: "demo",
  dependencies: { "left-pad": "^1.3.0", react: "^18.2.0" },
  devDependencies: { typescript: "^5.7.0" },
  optionalDependencies: { fsevents: "^2.3.3" },
  peerDependencies: { zod: "^3.24.0" },
  workspaces: ["packages/*"],
});
const WORKSPACE_PACKAGE = JSON.stringify({ name: "app", dependencies: { express: "^4.18.0" } });
const WORKSPACE_YAML = ['packages:', '  - "packages/*"', "  - 'apps/*'", ""].join("\n");
const PYPROJECT = [
  "[project]",
  'name = "demo"',
  "dependencies = [",
  '  "requests>=2.31",',
  '  "uvicorn[standard]>=0.30; python_version >= \'3.8\'",',
  "]",
  "",
  "[project.optional-dependencies]",
  'dev = ["pytest>=8", "ruff"]',
  "",
  "[dependency-groups]",
  'test = ["coverage[toml]>=7"]',
  "",
].join("\n");
const CARGO = [
  "[package]",
  'name = "demo"',
  "",
  "[dependencies]",
  'serde = { version = "1.0", features = ["derive"] }',
  'tokio = "1.35"',
  'reqwest = { version = "0.12", optional = true }',
  "",
  "[dev-dependencies]",
  'criterion = "0.5"',
  "",
  "[build-dependencies]",
  'cc = "1"',
  "",
  "[dependencies.rand]",
  'version = "0.8"',
  "",
].join("\n");
const GO_MOD = [
  "module github.com/acme/demo",
  "",
  "go 1.22",
  "",
  "require (",
  "  github.com/gin-gonic/gin v1.9.1",
  "  golang.org/x/text v0.14.0 // indirect",
  ")",
  "",
  "require github.com/stretchr/testify v1.9.0",
  "",
].join("\n");
const REQUIREMENTS = [
  "# runtime",
  "requests[security]==2.31.0",
  "flask>=3.0  # web framework",
  "-e .",
  "-r other.txt",
  "https://example.com/pkg.whl",
  "mystery",
  "",
].join("\n");

const ALL_TREE = {
  sha: TREE_SHA,
  tree: [
    { path: "README.md", type: "blob" },
    { path: "package.json", type: "blob" },
    { path: "pnpm-workspace.yaml", type: "blob" },
    { path: "pyproject.toml", type: "blob" },
    { path: "Cargo.toml", type: "blob" },
    { path: "go.mod", type: "blob" },
    { path: "requirements.txt", type: "blob" },
    { path: "packages/app/package.json", type: "blob" },
    { path: "src/index.ts", type: "blob" },
  ],
};

function fullServer(overrides: Record<string, Reply> = {}) {
  return fakeGitHub((url) => {
    if (url in overrides) return overrides[url];
    if (url === ROOT) return { data: { default_branch: "main" } };
    if (url === `${ROOT}/git/trees/main?recursive=1`) return { data: ALL_TREE };
    if (url === `${ROOT}/contents/package.json?ref=main`) return contentsReply(ROOT_PACKAGE);
    if (url === `${ROOT}/contents/pnpm-workspace.yaml?ref=main`) return contentsReply(WORKSPACE_YAML);
    if (url === `${ROOT}/contents/pyproject.toml?ref=main`) return contentsReply(PYPROJECT);
    if (url === `${ROOT}/contents/Cargo.toml?ref=main`) return contentsReply(CARGO);
    if (url === `${ROOT}/contents/go.mod?ref=main`) return contentsReply(GO_MOD);
    if (url === `${ROOT}/contents/requirements.txt?ref=main`) return contentsReply(REQUIREMENTS);
    if (url === `${ROOT}/contents/packages/app/package.json?ref=main`) return contentsReply(WORKSPACE_PACKAGE);
    return undefined;
  });
}

async function rows(db: Db) {
  return db.select().from(repoDeps);
}

describe("纯解析函数（生态矩阵）", () => {
  it("package.json：prod/dev/optional/peer 四种 kind", () => {
    const deps = parsePackageJson(ROOT_PACKAGE);
    const kinds = Object.fromEntries(deps.map((d) => [d.name, d.kind]));
    expect(kinds["left-pad"]).toBe("prod");
    expect(kinds.typescript).toBe("dev");
    expect(kinds.fsevents).toBe("optional");
    expect(kinds.zod).toBe("optional");
    expect(deps.find((d) => d.name === "react")?.range).toBe("^18.2.0");
  });

  it("pnpm-workspace.yaml 与 glob 匹配", () => {
    const ws = parsePnpmWorkspace(WORKSPACE_YAML);
    expect(ws.globs).toEqual(["packages/*", "apps/*"]);
    expect(matchesWorkspaceGlob("packages/app/package.json", ws.globs)).toBe(true);
    expect(matchesWorkspaceGlob("apps/web/package.json", ws.globs)).toBe(true);
    expect(matchesWorkspaceGlob("src/index.ts", ws.globs)).toBe(false);
    expect(matchesWorkspaceGlob("packages/a/b/package.json", ["packages/**"])).toBe(true);
  });

  it("pyproject：dependencies / optional-dependencies / dependency-groups，marker 与 extras 处理", () => {
    const deps = parsePyprojectToml(PYPROJECT);
    const byName = Object.fromEntries(deps.map((d) => [d.name, d]));
    expect(byName.requests).toMatchObject({ range: ">=2.31", kind: "prod", ecosystem: "pypi" });
    expect(byName.uvicorn).toMatchObject({ range: ">=0.30", kind: "prod" });
    expect(byName.pytest).toMatchObject({ range: ">=8", kind: "optional" });
    expect(byName.ruff).toMatchObject({ range: null, kind: "optional" });
    expect(byName.coverage).toMatchObject({ range: ">=7", kind: "dev" });
  });

  it("Cargo.toml：dependencies / dev-dependencies / build-dependencies / optional / 子表", () => {
    const deps = parseCargoToml(CARGO);
    const byName = Object.fromEntries(deps.map((d) => [d.name, d]));
    expect(byName.serde).toMatchObject({ range: "1.0", kind: "prod", ecosystem: "cargo" });
    expect(byName.tokio).toMatchObject({ range: "1.35", kind: "prod" });
    expect(byName.reqwest).toMatchObject({ range: "0.12", kind: "optional" });
    expect(byName.criterion).toMatchObject({ range: "0.5", kind: "dev" });
    expect(byName.cc).toMatchObject({ range: "1", kind: "dev" });
    expect(byName.rand).toMatchObject({ range: "0.8", kind: "prod" });
  });

  it("go.mod：require 块 + 单行 require，版本原样保留", () => {
    const deps = parseGoMod(GO_MOD);
    expect(deps).toHaveLength(3);
    expect(deps.map((d) => d.name)).toEqual([
      "github.com/gin-gonic/gin",
      "golang.org/x/text",
      "github.com/stretchr/testify",
    ]);
    expect(deps[1]).toMatchObject({ range: "v0.14.0", ecosystem: "go", kind: "prod" });
  });

  it("requirements.txt：注释/选项/URL 跳过，extras 剥离，无版本存 null", () => {
    const deps = parseRequirementsTxt(REQUIREMENTS);
    expect(deps).toHaveLength(3);
    expect(deps.find((d) => d.name === "requests")?.range).toBe("==2.31.0");
    expect(deps.find((d) => d.name === "flask")?.range).toBe(">=3.0");
    expect(deps.find((d) => d.name === "mystery")?.range).toBeNull();
    expect(deps.some((d) => d.name === "other.txt")).toBe(false);
  });
});

describe("manifest-deps handler：真实落库（假 HTTP）", () => {
  it("接在 tasks.ts 上（不再走 skeleton）", () => {
    expect(getCollectTask("manifest-deps")?.handler).toBe(manifestDepsHandler);
  });

  it("解析全部生态并写入 repo_deps；workspace 子包被纳入", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = fullServer();

    const result = await makeManifestDepsHandler({ client: server.client })(
      context(db, repo, server.client),
    );

    expect(result.skipped).toBeUndefined();
    expect(result.written).toBe(22);
    const details = result.details as {
      treeSha: string;
      manifests: string[];
      missing: string[];
      errors: unknown[];
      byEcosystem: Record<string, number>;
    };
    expect(details.treeSha).toBe(TREE_SHA);
    expect(details.missing).toEqual([]);
    expect(details.errors).toEqual([]);
    expect(details.manifests).toContain("packages/app/package.json");
    expect(details.byEcosystem).toEqual({ npm: 6, pypi: 7, cargo: 6, go: 3 });

    const all = await rows(db);
    expect(all).toHaveLength(22);
    const map = new Map(all.map((row) => [`${row.ecosystem}:${row.name}:${row.depKind}`, row]));
    expect(map.get("npm:express:prod")?.versionReq).toBe("^4.18.0");
    expect(map.get("npm:typescript:dev")?.versionReq).toBe("^5.7.0");
    expect(map.get("npm:fsevents:optional")?.versionReq).toBe("^2.3.3");
    expect(map.get("pypi:requests:prod")?.versionReq).toBe(">=2.31");
    expect(map.get("pypi:coverage:dev")?.versionReq).toBe(">=7");
    expect(map.get("cargo:reqwest:optional")?.versionReq).toBe("0.12");
    expect(map.get("go:github.com/gin-gonic/gin:prod")?.versionReq).toBe("v1.9.1");
    expect(map.get("pypi:mystery:prod")?.versionReq).toBeNull();
  });

  it("重复执行幂等：行数不变，范围更新", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    await makeManifestDepsHandler({ client: fullServer().client })(context(db, repo, fullServer().client));
    expect(await rows(db)).toHaveLength(22);

    const updated = fullServer({
      [`${ROOT}/contents/package.json?ref=main`]: contentsReply(
        ROOT_PACKAGE.replace('"^1.3.0"', '"^1.5.0"'),
      ),
    });
    const result = await makeManifestDepsHandler({ client: updated.client })(context(db, repo, updated.client));
    expect(result.written).toBe(22);
    const all = await rows(db);
    expect(all).toHaveLength(22);
    expect(all.find((row) => row.name === "left-pad")?.versionReq).toBe("^1.5.0");
  });

  it("只有 package.json：missing 记录缺失文件，仍写入解析到的依赖", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = fakeGitHub((url) => {
      if (url === ROOT) return { data: { default_branch: "main" } };
      if (url.endsWith("/git/trees/main?recursive=1")) {
        return { data: { sha: "only-pkg", tree: [{ path: "package.json", type: "blob" }] } };
      }
      if (url === `${ROOT}/contents/package.json?ref=main`) {
        return contentsReply(JSON.stringify({ dependencies: { "left-pad": "^1.3.0" } }));
      }
      return undefined;
    });

    const result = await makeManifestDepsHandler({ client: server.client })(context(db, repo, server.client));
    expect(result.written).toBe(1);
    const details = result.details as { missing: string[] };
    expect(details.missing).toEqual(["pyproject.toml", "Cargo.toml", "go.mod", "requirements.txt"]);
    expect(await rows(db)).toHaveLength(1);
  });

  it("没有任何支持的 manifest → skipped，不写 0 行", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = fakeGitHub((url) => {
      if (url === ROOT) return { data: { default_branch: "main" } };
      if (url.endsWith("/git/trees/main?recursive=1")) {
        return { data: { sha: "empty-tree", tree: [{ path: "README.md", type: "blob" }] } };
      }
      return undefined;
    });

    const result = await makeManifestDepsHandler({ client: server.client })(context(db, repo, server.client));
    expect(result.skipped).toBe(true);
    expect(result.reason).toContain("未找到");
    expect(await rows(db)).toHaveLength(0);
  });

  it("tree 取不到 → 退回 defaultBranch 的 commit sha，仍可采集", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const calls: string[] = [];
    const server = fakeGitHub((url) => {
      if (url === ROOT) return { data: { default_branch: "main" } };
      if (url.endsWith("/git/trees/main?recursive=1")) return { status: 404 };
      if (url.endsWith("/commits/main")) return { data: { sha: "commit-sha-9" } };
      if (url === `${ROOT}/contents/package.json?ref=main`) {
        return contentsReply(JSON.stringify({ dependencies: { react: "^18.2.0" } }));
      }
      return undefined;
    });
    const wrapped = {
      calls,
      client: {
        async requestJson(url: string) {
          calls.push(url);
          return server.client.requestJson(url);
        },
      } as unknown as GitHubClient,
    };

    const result = await makeManifestDepsHandler({ client: wrapped.client })(
      context(db, repo, wrapped.client),
    );
    expect(result.written).toBe(1);
    const details = result.details as { treeSha: string; treeSource: string };
    expect(details.treeSha).toBe("commit-sha-9");
    expect(details.treeSource).toBe("commit");
    expect(calls.some((url) => url.endsWith("/commits/main"))).toBe(true);
  });

  it("tree 与 commit 都失败 → skipped（写清 reason）", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = fakeGitHub((url) => {
      if (url === ROOT) return { data: { default_branch: "main" } };
      return undefined; // tree / commit 都 404
    });

    const result = await makeManifestDepsHandler({ client: server.client })(context(db, repo, server.client));
    expect(result.skipped).toBe(true);
    expect(result.reason).toContain("tree");
    expect(result.details).toMatchObject({ reason: "tree_unavailable" });
    expect(await rows(db)).toHaveLength(0);
  });

  it("依赖被清空 → 写空快照（旧行删除，status=empty）", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const withDeps = fakeGitHub((url) => {
      if (url === ROOT) return { data: { default_branch: "main" } };
      if (url.endsWith("/git/trees/main?recursive=1")) {
        return { data: { sha: "t1", tree: [{ path: "package.json", type: "blob" }] } };
      }
      if (url === `${ROOT}/contents/package.json?ref=main`) {
        return contentsReply(JSON.stringify({ dependencies: { react: "^18.2.0" } }));
      }
      return undefined;
    });
    await makeManifestDepsHandler({ client: withDeps.client })(context(db, repo, withDeps.client));
    expect(await rows(db)).toHaveLength(1);

    const emptied = fakeGitHub((url) => {
      if (url === ROOT) return { data: { default_branch: "main" } };
      if (url.endsWith("/git/trees/main?recursive=1")) {
        return { data: { sha: "t2", tree: [{ path: "package.json", type: "blob" }] } };
      }
      if (url === `${ROOT}/contents/package.json?ref=main`) {
        return contentsReply(JSON.stringify({ dependencies: {} }));
      }
      return undefined;
    });
    const result = await makeManifestDepsHandler({ client: emptied.client })(
      context(db, repo, emptied.client),
    );

    expect(result.skipped).toBeUndefined();
    expect(result.written).toBe(0);
    expect((result.details as { status: string }).status).toBe("empty");
    expect(await rows(db)).toHaveLength(0);
  });

  it("304 命中 ETag 缓存：用缓存 body 解析，不把 304 当缺失", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = fakeGitHub((url) => {
      if (url === ROOT) return { data: { default_branch: "main" } };
      if (url.endsWith("/git/trees/main?recursive=1")) {
        return { data: { sha: "t-304", tree: [{ path: "package.json", type: "blob" }] } };
      }
      if (url === `${ROOT}/contents/package.json?ref=main`) {
        // 真实 client 命中 ETag 时返回 304 + 内存缓存 body
        return {
          status: 304,
          data: {
            content: Buffer.from(JSON.stringify({ dependencies: { react: "^18.2.0" } }), "utf8").toString("base64"),
            encoding: "base64",
          },
        };
      }
      return undefined;
    });

    const result = await makeManifestDepsHandler({ client: server.client })(
      context(db, repo, server.client),
    );
    expect(result.written).toBe(1);
    expect(await rows(db)).toHaveLength(1);
  });

  it("contents encoding=none（超大文件）→ errors，不把空串当零依赖", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = fakeGitHub((url) => {
      if (url === ROOT) return { data: { default_branch: "main" } };
      if (url.endsWith("/git/trees/main?recursive=1")) {
        return { data: { sha: "t-big", tree: [{ path: "package.json", type: "blob" }] } };
      }
      if (url === `${ROOT}/contents/package.json?ref=main`) {
        return { data: { content: "", encoding: "none" } };
      }
      return undefined;
    });

    const result = await makeManifestDepsHandler({ client: server.client })(
      context(db, repo, server.client),
    );
    expect(result.skipped).toBe(true);
    const details = result.details as { errors: Array<{ path: string; message: string }> };
    expect(details.errors[0]?.path).toBe("package.json");
    expect(details.errors[0]?.message).toContain("大小上限");
    expect(await rows(db)).toHaveLength(0);
  });

  it("package.json 非法 JSON → errors 记录、不写猜测依赖", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const server = fakeGitHub((url) => {
      if (url === ROOT) return { data: { default_branch: "main" } };
      if (url.endsWith("/git/trees/main?recursive=1")) {
        return { data: { sha: "bad-pkg", tree: [{ path: "package.json", type: "blob" }] } };
      }
      if (url === `${ROOT}/contents/package.json?ref=main`) return contentsReply("{ not json");
      return undefined;
    });

    const result = await makeManifestDepsHandler({ client: server.client })(context(db, repo, server.client));
    expect(result.skipped).toBe(true);
    const details = result.details as { errors: Array<{ path: string }> };
    expect(details.errors[0]?.path).toBe("package.json");
    expect(await rows(db)).toHaveLength(0);
  });

  it("payload.branch 显式指定时跳过仓库元数据请求", async () => {
    const { db } = await createTestDb();
    const repo = await seedRepo(db);
    const calls: string[] = [];
    const server = fullServer();
    const client = {
      async requestJson(url: string) {
        calls.push(url);
        return server.client.requestJson(url);
      },
    } as unknown as GitHubClient;
    const ctx = { ...context(db, repo, client), payload: { branch: "main" } };

    await makeManifestDepsHandler({ client })(ctx);
    expect(calls.some((url) => url === ROOT)).toBe(false);
    expect(calls.some((url) => url.includes("/git/trees/main"))).toBe(true);
  });
});
