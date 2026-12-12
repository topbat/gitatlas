import type { SandboxProvider } from "@gitatlas/runbook-worker/dist/schema.js";

/** 内置 Mock 沙箱：不执行真实命令，恒定成功（离线演示/测试；生产换 E2B 实现） */
export class MockSandbox implements SandboxProvider {
  readonly name = "mock" as const;

  async run(_command: string, _opts?: { timeoutMs?: number }) {
    return { exitCode: 0, durationMs: 12 };
  }

  async probeHttp(_port: number) {
    return 200;
  }
}
