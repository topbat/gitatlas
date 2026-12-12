import {
  RunbookSchema,
  type Runbook, type RunbookStep, type VerificationResult,
  type SandboxProvider,
} from "./schema.js";

export type RepoFileSnapshot = {
  repoId: number;
  fullName: string;
  commitSha: string;
  /** path → 内容前若干行（识别用，不存全文） */
  files: Record<string, string>;
};

type StackId = Runbook["stack"];

/** 栈识别（RESEARCH §10.5：manifest 识别 ~85% 精度）。key 存在性判定（空文件也算） */
export function detectStack(files: Record<string, string>): StackId {
  const has = (k: string) => k in files;
  if (has("docker-compose.yml") || has("docker-compose.yaml") || has("compose.yaml")) return "compose";
  if (has("Dockerfile")) return "docker";
  if (has("Cargo.toml")) return "rust";
  if (has("go.mod")) return "go";
  if (has("package.json")) return "node";
  if (has("pyproject.toml") || has("requirements.txt") || has("setup.py")) return "python";
  return "unknown";
}

function scriptsOf(pkgJson: string): Record<string, string> {
  try {
    const parsed = JSON.parse(pkgJson) as { scripts?: Record<string, string> };
    return parsed.scripts ?? {};
  } catch {
    return {};
  }
}

function detectPorts(files: Record<string, string>): number[] {
  const ports = new Set<number>();
  for (const [name, content] of Object.entries(files)) {
    if (/^Dockerfile/.test(name)) {
      for (const m of content.matchAll(/^EXPOSE\s+(\d+)/gim)) ports.add(Number(m[1]));
    }
    if (/compose\.(ya?ml)$/.test(name)) {
      for (const m of content.matchAll(/"(\d{4,5}):(\d{4,5})"/g)) ports.add(Number(m[2]));
      for (const m of content.matchAll(/(\d{4,5}):(\d{4,5})\b/g)) ports.add(Number(m[2]));
    }
    if (name === "package.json") {
      for (const m of content.matchAll(/PORT\s*=\s*(\d{4,5})|\|\|\s*(\d{4,5})/g)) {
        const p = Number(m[1] ?? m[2]);
        if (p) ports.add(p);
      }
    }
  }
  const known = [3000, 5173, 4200, 8000, 8080, 5000, 9000];
  for (const k of known) if (ports.size === 0) {
    // 无法识别时退回常见端口探活清单
    ports.add(k);
    break;
  }
  return [...ports].slice(0, 5);
}

/**
 * 确定性生成运行方案（不调 LLM；AI.md：能不用 LLM 就不用）
 */
export function generateRunbook(snapshot: RepoFileSnapshot): Runbook {
  const stack = detectStack(snapshot.files);
  const steps: RunbookStep[] = [];
  let order = 0;
  const add = (s: Omit<RunbookStep, "order">) => steps.push({ order: order++, ...s });

  const needsEnv = Object.keys(snapshot.files).some((f) =>
    /^\.env\.example$/.test(f) || /config.*\.(ya?ml|toml)$/.test(f),
  );

  switch (stack) {
    case "compose":
      add({ kind: "config", title: "准备配置（如 .env）", command: "cp .env.example .env 2>/dev/null || true", requiresManualConfig: needsEnv });
      add({ kind: "run", title: "启动服务栈", command: "docker compose up -d", requiresManualConfig: false });
      break;
    case "docker":
      add({ kind: "build", title: "构建镜像", command: "docker build -t app .", requiresManualConfig: false });
      add({ kind: "run", title: "运行容器", command: "docker run --rm -d -p 8080:8080 app", requiresManualConfig: false });
      break;
    case "node": {
      const scripts = scriptsOf(snapshot.files["package.json"] ?? "{}");
      const pm = snapshot.files["pnpm-lock.yaml"] ? "pnpm" : snapshot.files["yarn.lock"] ? "yarn" : "npm";
      add({ kind: "install", title: `安装依赖（${pm}）`, command: `${pm} install`, requiresManualConfig: false });
      if (scripts.build) add({ kind: "build", title: "构建", command: `${pm} run build`, requiresManualConfig: false });
      add({ kind: "run", title: "启动", command: scripts.dev ? `${pm} run dev` : scripts.start ? `${pm} start` : `${pm} run dev`, requiresManualConfig: false });
      break;
    }
    case "python": {
      const uv = snapshot.files["uv.lock"];
      const install = uv ? "uv sync" : snapshot.files["pyproject.toml"] ? "pip install -e ." : "pip install -r requirements.txt";
      add({ kind: "install", title: "创建虚拟环境并安装依赖", command: `python -m venv .venv && .venv/bin/pip install -q -e . 2>/dev/null || ${install}`, requiresManualConfig: false });
      const pyProject = snapshot.files["pyproject.toml"] ?? "";
      const hasFastapi = /fastapi|uvicorn/i.test(pyProject + (snapshot.files["requirements.txt"] ?? ""));
      add({ kind: "run", title: "启动", command: hasFastapi ? "uvicorn app.main:app --port 8000" : "python -m app", requiresManualConfig: false });
      break;
    }
    case "rust":
      add({ kind: "build", title: "构建", command: "cargo build --release", requiresManualConfig: false });
      add({ kind: "run", title: "运行", command: "cargo run --release", requiresManualConfig: false });
      break;
    case "go":
      add({ kind: "run", title: "运行", command: "go run .", requiresManualConfig: false });
      break;
    case "unknown":
      add({ kind: "verify", title: "未识别到 manifest：请阅读 README", command: "cat README.md", requiresManualConfig: true });
      break;
  }

  const notes: string[] = [];
  if (needsEnv) notes.push("检测到配置样例，首次运行可能需要填写密钥/环境变量");
  // needsEnv → 注入 config 步骤（requiresManualConfig=true），使评级落入 B（METRICS §6.3）
  if (needsEnv && stack !== "compose" && stack !== "unknown") {
    steps.unshift({
      order: 0,
      kind: "config",
      title: "准备配置（复制 .env.example 并填写）",
      command: "cp .env.example .env",
      requiresManualConfig: true,
    });
    steps.forEach((s, i) => (s.order = i));
  }
  const ports = detectPorts(snapshot.files);
  if (stack === "compose" || stack === "docker") notes.push("容器端口映射已在步骤中体现");

  return RunbookSchema.parse({
    repoId: snapshot.repoId,
    fullName: snapshot.fullName,
    commitSha: snapshot.commitSha,
    stack,
    steps,
    ports,
    notes,
  });
}

/**
 * 沙箱验证 + A/B/C/D 评级（METRICS §6.3）
 * A: 全步骤通过 + HTTP 200；B: 全步骤通过但存在手动配置项；C: 仅静态生成；D: 识别失败/关键步骤失败
 */
export async function verifyRunbook(
  runbook: Runbook,
  sandbox: SandboxProvider,
): Promise<VerificationResult> {
  const stepResults: VerificationResult["steps"] = [];
  let allPassed = true;

  for (const step of runbook.steps) {
    const res = await sandbox.run(step.command);
    const passed = res.exitCode === 0;
    if (!passed) allPassed = false;
    stepResults.push({ order: step.order, command: step.command, exitCode: res.exitCode, durationMs: res.durationMs, passed });
  }

  let httpProbe: VerificationResult["httpProbe"] = null;
  const runStep = runbook.steps.find((s) => s.kind === "run");
  if (runStep && allPassed && runbook.ports.length > 0) {
    const status = await sandbox.probeHttp(runbook.ports[0]!);
    httpProbe = { port: runbook.ports[0]!, status };
  }

  let grade: VerificationResult["grade"];
  if (runbook.stack === "unknown") grade = "D";
  else if (allPassed && httpProbe?.status === 200 && !runbook.steps.some((s) => s.requiresManualConfig)) grade = "A";
  else if (allPassed) grade = "B";
  else grade = "C";

  return {
    runbookId: `rb_${runbook.repoId}_${runbook.commitSha}`,
    grade,
    steps: stepResults,
    httpProbe,
    verifiedAt: new Date().toISOString(),
    sandbox: sandbox.name,
  };
}
