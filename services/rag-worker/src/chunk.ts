/** 代码分块：滑动窗口（40 行 / 步长 30），跳过 lockfile/压缩产物 */

const SKIP = [
  /lock$/, /package-lock\.json$/, /pnpm-lock\.yaml$/, /yarn\.lock$/,
  /\.min\.(js|css)$/, /-lock\./, /dist\//, /node_modules\//, /\.svg$/i,
];

export type CodeChunk = {
  path: string;
  lang: string | null;
  startLine: number;
  endLine: number;
  content: string;
};

export function langOf(path: string): string | null {
  const ext = path.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript",
    py: "python", go: "go", rs: "rust", rb: "ruby", java: "java",
    c: "c", h: "c", cpp: "cpp", cs: "csharp", md: "markdown", json: "json",
  };
  return ext ? (map[ext] ?? null) : null;
}

export function chunkFile(path: string, content: string): CodeChunk[] {
  if (SKIP.some((re) => re.test(path))) return [];
  const lines = content.split("\n");
  if (lines.length === 0) return [];
  const window = 40;
  const step = 30;
  const chunks: CodeChunk[] = [];
  for (let start = 0; start < lines.length; start += step) {
    const end = Math.min(start + window, lines.length);
    const slice = lines.slice(start, end).join("\n");
    if (slice.trim().length === 0) continue;
    chunks.push({
      path,
      lang: langOf(path),
      startLine: start + 1,
      endLine: end,
      content: slice,
    });
    if (end >= lines.length) break;
  }
  return chunks;
}

export function chunkRepo(files: Record<string, string>): CodeChunk[] {
  return Object.entries(files).flatMap(([path, content]) => chunkFile(path, content));
}
