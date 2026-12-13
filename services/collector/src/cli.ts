/**
 * collector CLI（真实模式，供未来手工/定时采集使用；vitest 测试不跑它）。
 *
 * 用法：
 *   pnpm cli meta vllm-project/vllm --token=ghp_xxx
 *   pnpm cli stars vllm-project/vllm --token=ghp_xxx [--max-pages=2]
 *   pnpm cli releases vllm-project/vllm --token=ghp_xxx [--since=2026-01-01]
 *
 * token 优先级：--token=… > GITHUB_TOKEN 环境变量。
 * 数据库：DATABASE_URL（生产 Postgres）；meta/stars 落库需要它，releases 只读。
 * 也可用 tsx 直接运行：`pnpm dlx tsx src/cli.ts meta owner/repo --token=…`，
 * 或编译后 `node dist/cli.js`。
 */

import { createDb } from "@gitatlas/db";
import { GitHubClient, GitHubApiError } from "./client.js";
import { FetchTransport } from "./transport.js";
import { DbEtagStore } from "./etag.js";
import { DbQuotaLedger } from "./quota.js";
import { getCollectTask } from "./tasks.js";
import { runTask } from "./runner.js";

interface CliArgs {
  command: string;
  /** 仅 `task` 命令使用：任务名 */
  taskName: string | null;
  repo: string | null;
  token: string | null;
  since: string | null;
  maxPages: number | null;
  databaseUrl: string | null;
}

function parseArgs(argv: string[]): CliArgs {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (const arg of argv) {
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq === -1) flags.set(arg.slice(2), "true");
      else flags.set(arg.slice(2, eq), arg.slice(eq + 1));
    } else {
      positional.push(arg);
    }
  }
  const command = positional[0] ?? "";
  return {
    command,
    taskName: command === "task" ? (positional[1] ?? null) : null,
    // task: pnpm cli task <name> <owner/repo>；其余命令: pnpm cli <cmd> <owner/repo>
    repo: command === "task" ? (positional[2] ?? null) : (positional[1] ?? null),
    token: flags.get("token") ?? process.env.GITHUB_TOKEN ?? null,
    since: flags.get("since") ?? null,
    maxPages: flags.has("max-pages") ? Number(flags.get("max-pages")) : null,
    databaseUrl: flags.get("database-url") ?? process.env.DATABASE_URL ?? null,
  };
}

function usage(): never {
  console.error(`用法: pnpm cli <meta|stars|releases> <owner/repo> [--token=…] [--since=…] [--max-pages=…]
       pnpm cli task <task-name> <owner/repo> [--token=…]
任务名见 shared/collect.ts（14 个，如 repo-snapshot / releases）。
环境变量: GITHUB_TOKEN、DATABASE_URL`);
  process.exit(2);
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === "task") {
    return runTaskCommand(args);
  }
  if (!args.repo || !["meta", "stars", "releases"].includes(args.command)) usage();
  const [owner, repo] = args.repo!.split("/");
  if (!owner || !repo) {
    console.error(`无效仓库标识: ${args.repo}（应为 owner/repo）`);
    return 2;
  }

  const client = new GitHubClient({
    transport: new FetchTransport({ token: args.token ?? undefined }),
    db: args.databaseUrl ? createDb(args.databaseUrl) : undefined,
  });

  try {
    switch (args.command) {
      case "meta": {
        if (!args.databaseUrl) {
          console.error("meta 需要 DATABASE_URL（写 repos 表）");
          return 2;
        }
        const row = await client.getRepoMeta(owner, repo);
        console.log(JSON.stringify({ ok: true, quota: client.quota, repo: row }, null, 2));
        return 0;
      }
      case "stars": {
        if (!args.databaseUrl) {
          console.error("stars 需要 DATABASE_URL（写 metrics_daily 表）");
          return 2;
        }
        const result = await client.backfillStarHistory(owner, repo, {
          maxPages: args.maxPages ?? undefined,
        });
        console.log(JSON.stringify({ ok: true, quota: client.quota, result }, null, 2));
        return 0;
      }
      case "releases": {
        const releases = await client.listReleases(owner, repo, {
          since: args.since ?? undefined,
        });
        console.log(JSON.stringify({ ok: true, quota: client.quota, releases }, null, 2));
        return 0;
      }
      default:
        usage();
    }
  } catch (error) {
    if (error instanceof GitHubApiError) {
      console.error(`GitHub API 失败: ${error.message}`);
    } else {
      console.error("采集失败:", error);
    }
    return 1;
  }
  return 0;
}

/**
 * 单任务运行（M1 的「可运行」入口）：
 *   pnpm cli task repo-snapshot vllm-project/vllm
 * 与 scheduler 走同一个 runner/handler，因此配额、重试、DLQ、运行记录完全一致。
 */
async function runTaskCommand(args: CliArgs): Promise<number> {
  if (!args.taskName || !args.repo) usage();
  const [owner, repo] = args.repo!.split("/");
  if (!owner || !repo) {
    console.error(`无效仓库标识: ${args.repo}（应为 owner/repo）`);
    return 2;
  }
  if (!args.databaseUrl) {
    console.error("task 需要 DATABASE_URL（写 collection_runs / dead_letters）");
    return 2;
  }
  const task = getCollectTask(args.taskName!);
  if (!task) {
    console.error(`未知任务: ${args.taskName}（任务清单见 shared/collect.ts 的 COLLECT_TASKS）`);
    return 2;
  }

  const db = createDb(args.databaseUrl);
  const client = new GitHubClient({
    transport: new FetchTransport({ token: args.token ?? undefined }),
    db,
    etagStore: new DbEtagStore(db),
  });

  try {
    const record = await runTask(
      {
        db,
        client,
        quotaLedger: new DbQuotaLedger(db),
        log: (message) => console.error(message),
      },
      { task, repoFullName: args.repo, payload: {} },
    );
    console.log(JSON.stringify({ ok: record.status !== "failed", run: record }, null, 2));
    return record.status === "failed" ? 1 : 0;
  } catch (error) {
    console.error("任务执行失败:", error);
    return 1;
  }
}

main().then(
  (code) => process.exitCode = code,
  (error) => {
    console.error("CLI 异常:", error);
    process.exitCode = 1;
  },
);
