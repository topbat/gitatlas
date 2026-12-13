/**
 * 技术栈推断：只读仓库里**明确声明**的清单（package.json / pyproject.toml /
 * requirements*.txt / go.mod / Cargo.toml / Gemfile / 锁文件 / Dockerfile），
 * 不猜、不联网、不调 LLM。
 *
 * 输出契约（AnalyzerTechItem）：name + kind + confidence。同名同 kind 去重保留
 * 最高置信度；排序固定（语言按文件数降序，其余按名字升序），保证同一输入
 * 两次运行 JSON 深相等。
 */

import * as fs from "node:fs";
import * as nodePath from "node:path";

import type { AnalyzerTechItem } from "@gitatlas/shared";

import { LANG_LABEL, type Lang } from "./languages.js";
import { compareStr, round } from "./util.js";

type TechKind = AnalyzerTechItem["kind"];

const KIND_ORDER: Record<TechKind, number> = {
  language: 0,
  framework: 1,
  build: 2,
  runtime: 3,
  other: 4,
};

/** 依赖名 -> [展示名, kind]。键一律小写；未列出的依赖不产生条目。 */
const KNOWN_DEPS: Readonly<Record<string, readonly [string, TechKind]>> = {
  react: ["React", "framework"],
  "react-dom": ["React", "framework"],
  next: ["Next.js", "framework"],
  vue: ["Vue", "framework"],
  nuxt: ["Nuxt", "framework"],
  svelte: ["Svelte", "framework"],
  "@sveltejs/kit": ["SvelteKit", "framework"],
  express: ["Express", "framework"],
  fastify: ["Fastify", "framework"],
  koa: ["Koa", "framework"],
  hono: ["Hono", "framework"],
  "@nestjs/core": ["NestJS", "framework"],
  "@remix-run/react": ["Remix", "framework"],
  remix: ["Remix", "framework"],
  "@angular/core": ["Angular", "framework"],
  fastapi: ["FastAPI", "framework"],
  flask: ["Flask", "framework"],
  django: ["Django", "framework"],
  starlette: ["Starlette", "framework"],
  litestar: ["Litestar", "framework"],
  pydantic: ["Pydantic", "framework"],
  sqlalchemy: ["SQLAlchemy", "framework"],
  prisma: ["Prisma", "framework"],
  "@prisma/client": ["Prisma", "framework"],
  "drizzle-orm": ["Drizzle ORM", "framework"],
  typeorm: ["TypeORM", "framework"],
  sequelize: ["Sequelize", "framework"],
  mongoose: ["Mongoose", "framework"],
  zod: ["Zod", "framework"],
  "@trpc/server": ["tRPC", "framework"],
  graphql: ["GraphQL", "framework"],
  "@apollo/server": ["Apollo Server", "framework"],
  "apollo-server": ["Apollo Server", "framework"],
  tailwindcss: ["Tailwind CSS", "other"],
  vite: ["Vite", "build"],
  vitest: ["Vitest", "other"],
  jest: ["Jest", "other"],
  webpack: ["webpack", "build"],
  esbuild: ["esbuild", "build"],
  rollup: ["Rollup", "build"],
  turbo: ["Turborepo", "build"],
  nx: ["Nx", "build"],
  typescript: ["TypeScript", "build"],
  tsx: ["tsx", "build"],
  "@babel/core": ["Babel", "build"],
  babel: ["Babel", "build"],
  "ruby on rails": ["Ruby on Rails", "framework"],
  railties: ["Ruby on Rails", "framework"],
  rails: ["Ruby on Rails", "framework"],
  sinatra: ["Sinatra", "framework"],
  rspec: ["RSpec", "other"],
  gin: ["Gin", "framework"],
  "github.com/gin-gonic/gin": ["Gin", "framework"],
  echo: ["Echo", "framework"],
  "github.com/labstack/echo": ["Echo", "framework"],
  "actix-web": ["Actix Web", "framework"],
  axum: ["Axum", "framework"],
  tokio: ["Tokio", "runtime"],
  serde: ["Serde", "other"],
  hatchling: ["Hatch", "build"],
  maturin: ["maturin", "build"],
  flit: ["flit", "build"],
  setuptools: ["setuptools", "build"],
  uv: ["uv", "build"],
};

function readText(root: string, rel: string): string | null {
  try {
    return fs.readFileSync(nodePath.join(root, rel), "utf8");
  } catch {
    return null;
  }
}

function readJson(root: string, rel: string): Record<string, unknown> | null {
  const text = readText(root, rel);
  if (text === null) return null;
  try {
    const data = JSON.parse(text);
    return typeof data === "object" && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function exists(root: string, rel: string): boolean {
  return fs.existsSync(nodePath.join(root, rel));
}

/** 依赖名规约：去引号、去版本约束、去 extras/环境标记，返回小写包名。 */
function normalizeDepName(raw: string): string {
  let value = raw.trim().replace(/^['"]|['"]$/g, "").trim();
  if (value === "" || value.startsWith("#") || value.startsWith("-")) return "";
  value = value.replace(/^[A-Za-z_][\w-]*\s*=\s*/, ""); // toml: name = {...}
  value = value.split(/[\s<>=!~;@[(]/)[0].trim();
  return value.toLowerCase();
}

function addDep(
  out: Map<string, AnalyzerTechItem>,
  depName: string,
  confidence: number,
  _fallbackKind: TechKind,
): void {
  const name = normalizeDepName(depName);
  if (name === "") return;
  const known = KNOWN_DEPS[name];
  // 只登记可解释的依赖：未收录的包名不产生条目（避免把 node_modules 刷成技术栈）
  if (!known) return;
  push(out, { name: known[0], kind: known[1], confidence: round(confidence, 2) });
}

function push(out: Map<string, AnalyzerTechItem>, item: AnalyzerTechItem): void {
  const key = `${item.kind}\u0000${item.name.toLowerCase()}`;
  const existing = out.get(key);
  if (!existing || item.confidence > existing.confidence) out.set(key, item);
}

/** 从任意文本里抓取 `dependencies = [ "a", "b" ]` 这类数组的字符串项。 */
function quotedArrayItems(text: string, key: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`${key}\\s*=\\s*\\[`, "g");
  for (const match of text.matchAll(re)) {
    const start = (match.index ?? 0) + match[0].length;
    const end = text.indexOf("]", start);
    const body = text.slice(start, end < 0 ? text.length : end);
    for (const item of body.matchAll(/["']([^"']+)["']/g)) out.push(item[1]);
  }
  return out;
}

function lines(text: string): string[] {
  return text.split(/\r?\n/);
}

function scanPackageJson(root: string, out: Map<string, AnalyzerTechItem>): void {
  const data = readJson(root, "package.json");
  if (!data) return;
  push(out, { name: "Node.js", kind: "runtime", confidence: 0.9 });
  for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    const block = data[field];
    if (typeof block !== "object" || block === null || Array.isArray(block)) continue;
    for (const dep of Object.keys(block as Record<string, unknown>)) {
      addDep(out, dep, 0.9, field === "devDependencies" ? "build" : "framework");
    }
  }
  const engines = data.engines;
  if (typeof engines === "object" && engines !== null && !Array.isArray(engines)) {
    const node = (engines as Record<string, unknown>).node;
    if (typeof node === "string" && node.trim() !== "") {
      push(out, { name: "Node.js", kind: "runtime", confidence: 0.9 });
    }
  }
  const packageManager = data.packageManager;
  if (typeof packageManager === "string" && packageManager.trim() !== "") {
    const name = packageManager.split("@")[0].trim();
    if (name !== "") push(out, { name, kind: "build", confidence: 0.9 });
  }
}

function scanPyproject(root: string, out: Map<string, AnalyzerTechItem>): void {
  const text = readText(root, "pyproject.toml");
  if (text === null) return;
  push(out, { name: "Python", kind: "runtime", confidence: 0.7 });
  for (const dep of quotedArrayItems(text, "dependencies")) addDep(out, dep, 0.9, "framework");
  for (const dep of quotedArrayItems(text, "requires")) addDep(out, dep, 0.9, "build");

  // [tool.poetry.dependencies] / [tool.poetry.dev-dependencies] 的 key = "..." 形式
  let section = "";
  for (const raw of lines(text)) {
    const line = raw.trim();
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1);
      if (section === "tool.poetry") push(out, { name: "Poetry", kind: "build", confidence: 0.9 });
      continue;
    }
    if (!section.startsWith("tool.poetry")) continue;
    if (line === "" || line.startsWith("#") || line.startsWith("[")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const name = line.slice(0, eq).trim();
    if (name === "python") continue;
    addDep(out, name, 0.9, "framework");
  }

  const buildSystem = /\[build-system\][\s\S]*?(?=\n\[|$)/.exec(text)?.[0] ?? "";
  if (buildSystem.includes("hatchling")) push(out, { name: "Hatch", kind: "build", confidence: 0.9 });
  if (buildSystem.includes("maturin")) push(out, { name: "maturin", kind: "build", confidence: 0.9 });
  if (buildSystem.includes("flit")) push(out, { name: "flit", kind: "build", confidence: 0.9 });
  if (buildSystem.includes("setuptools")) push(out, { name: "setuptools", kind: "build", confidence: 0.9 });
}

function scanRequirements(root: string, out: Map<string, AnalyzerTechItem>): void {
  for (const rel of ["requirements.txt", "requirements-dev.txt", "dev-requirements.txt"]) {
    const text = readText(root, rel);
    if (text === null) continue;
    for (const raw of lines(text)) {
      const line = raw.trim();
      if (line === "" || line.startsWith("#") || line.startsWith("-")) continue;
      addDep(out, line, 0.85, "framework");
    }
  }
}

function scanGoMod(root: string, out: Map<string, AnalyzerTechItem>): void {
  const text = readText(root, "go.mod");
  if (text === null) return;
  push(out, { name: "Go modules", kind: "build", confidence: 0.9 });
  let inRequire = false;
  for (const raw of lines(text)) {
    const line = raw.trim();
    if (line.startsWith("require (")) {
      inRequire = true;
      continue;
    }
    if (inRequire && line === ")") {
      inRequire = false;
      continue;
    }
    if (line.startsWith("require ")) {
      addDep(out, line.slice("require ".length).trim().split(/\s+/)[0] ?? "", 0.9, "framework");
      continue;
    }
    if (inRequire && line !== "") {
      addDep(out, line.split(/\s+/)[0] ?? "", 0.9, "framework");
    }
  }
}

function scanCargo(root: string, out: Map<string, AnalyzerTechItem>): void {
  const text = readText(root, "Cargo.toml");
  if (text === null) return;
  push(out, { name: "Cargo", kind: "build", confidence: 0.9 });
  let section = "";
  for (const raw of lines(text)) {
    const line = raw.trim();
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1);
      continue;
    }
    if (section !== "dependencies" && section !== "dev-dependencies" && section !== "build-dependencies") {
      continue;
    }
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    addDep(out, line.slice(0, eq).trim(), 0.9, "framework");
  }
}

function scanGemfile(root: string, out: Map<string, AnalyzerTechItem>): void {
  const text = readText(root, "Gemfile");
  if (text === null) return;
  push(out, { name: "Bundler", kind: "build", confidence: 0.9 });
  for (const match of text.matchAll(/^\s*gem\s+["']([^"']+)["']/gm)) {
    addDep(out, match[1], 0.9, "framework");
  }
}

function scanLockfiles(root: string, out: Map<string, AnalyzerTechItem>): void {
  if (exists(root, "pnpm-lock.yaml")) push(out, { name: "pnpm", kind: "build", confidence: 0.9 });
  if (exists(root, "package-lock.json")) push(out, { name: "npm", kind: "build", confidence: 0.9 });
  if (exists(root, "yarn.lock")) push(out, { name: "Yarn", kind: "build", confidence: 0.9 });
  if (exists(root, "bun.lockb") || exists(root, "bun.lock")) {
    push(out, { name: "Bun", kind: "build", confidence: 0.9 });
  }
  if (exists(root, "poetry.lock")) push(out, { name: "Poetry", kind: "build", confidence: 0.9 });
  if (exists(root, "uv.lock")) push(out, { name: "uv", kind: "build", confidence: 0.9 });
  if (exists(root, "Cargo.lock")) push(out, { name: "Cargo", kind: "build", confidence: 0.9 });
  if (exists(root, "go.sum")) push(out, { name: "Go modules", kind: "build", confidence: 0.9 });
  if (exists(root, "Gemfile.lock")) push(out, { name: "Bundler", kind: "build", confidence: 0.9 });
}

function scanMisc(root: string, out: Map<string, AnalyzerTechItem>): void {
  if (exists(root, "tsconfig.json")) push(out, { name: "TypeScript", kind: "build", confidence: 0.8 });
  if (exists(root, "Dockerfile")) push(out, { name: "Docker", kind: "other", confidence: 0.9 });
  if (exists(root, ".github/workflows")) {
    push(out, { name: "GitHub Actions", kind: "other", confidence: 0.8 });
  }
}

export function inferTechStack(args: {
  root: string;
  files: ReadonlyArray<{ rel: string; lang: Lang }>;
}): AnalyzerTechItem[] {
  const { root, files } = args;
  const out = new Map<string, AnalyzerTechItem>();
  const counts = new Map<Lang, number>();
  for (const file of files) counts.set(file.lang, (counts.get(file.lang) ?? 0) + 1);

  scanPackageJson(root, out);
  scanPyproject(root, out);
  scanRequirements(root, out);
  scanGoMod(root, out);
  scanCargo(root, out);
  scanGemfile(root, out);
  scanLockfiles(root, out);
  scanMisc(root, out);

  // 语言条目：文件数降序（主语言在前），同数按名字
  const languageItems: Array<AnalyzerTechItem & { count: number }> = [];
  for (const [lang, count] of counts) {
    languageItems.push({
      name: LANG_LABEL[lang],
      kind: "language",
      confidence: 0.9,
      count,
    });
  }
  languageItems.sort((a, b) => b.count - a.count || compareStr(a.name, b.name));
  for (const item of languageItems) push(out, { name: item.name, kind: item.kind, confidence: item.confidence });

  const others = [...out.values()].filter((item) => item.kind !== "language");
  others.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || compareStr(a.name, b.name));

  const languages = languageItems.map((item) => ({
    name: item.name,
    kind: item.kind,
    confidence: item.confidence,
  }));
  return [...languages, ...others];
}
