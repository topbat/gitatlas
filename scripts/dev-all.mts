/**
 * 全栈本地启动器（Phase 5 终验用）：
 *   pnpm dev:all
 * 端口规划：api:4000  web:3000  gateway:4100  translator:4200  diagram-builder:4310
 * Ctrl+C 一次性收掉全部子进程。Web 需要的 NEXT_PUBLIC_* 在 dev 模式下由 env 注入。
 */
import { spawn, type ChildProcess } from "node:child_process";

const procs: Array<{ name: string; child: ChildProcess }> = [];

function start(name: string, cmd: string, args: string[], cwd: string, env: Record<string, string>) {
  const child = spawn(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const tag = `[${name}] `;
  child.stdout?.on("data", (d: Buffer) => process.stdout.write(d.toString().split("\n").filter(Boolean).map((l) => tag + l + "\n").join("")));
  child.stderr?.on("data", (d: Buffer) => process.stderr.write(d.toString().split("\n").filter(Boolean).map((l) => tag + l + "\n").join("")));
  child.on("exit", (code) => console.log(`${tag}exited code=${code}`));
  procs.push({ name, child });
}

const root = process.cwd();

start("gateway", "pnpm", ["--filter", "@gitatlas/ai-gateway", "dev"], root, { PORT: "4100" });
start("translator", "pnpm", ["--filter", "@gitatlas/translator", "dev"], root, { PORT: "4200", GATEWAY_URL: "http://localhost:4100" });
start("diagram", "pnpm", ["--filter", "@gitatlas/diagram-builder", "dev"], root, { PORT: "4310" });
start("api", "pnpm", ["--filter", "@gitatlas/api", "dev:demo"], root, { PORT: "4000" });
start("web", "pnpm", ["--filter", "@gitatlas/web", "dev"], root, {
  NEXT_PUBLIC_API_URL: "http://localhost:4000",
  NEXT_PUBLIC_TRANSLATOR_URL: "http://localhost:4200",
  NEXT_PUBLIC_DIAGRAM_URL: "http://localhost:4310",
});

process.on("SIGINT", () => {
  for (const p of procs) p.child.kill("SIGTERM");
  process.exit(0);
});
setInterval(() => void 0, 1 << 30); // keep alive
