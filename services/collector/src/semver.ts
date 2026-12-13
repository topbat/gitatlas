/**
 * 极简 semver 比较（只服务「公告区间 × 依赖版本」求交，不是完整的 semver 实现）。
 *
 * 支持的区间写法（GitHub Advisory / OSV 实际返回的形态）：
 * - 单个比较：`< 4.18.0`、`<= 4.17.23`、`> 1.0.0`、`>= 4.0.0`、`= 4.17.23`；
 * - 逗号分隔的合取：`>= 4.0.0, <= 4.17.23`（全部满足才算命中）。
 *
 * 明确**不支持**（返回 null = 无法判定，调用方必须落 status=unknown，不许猜）：
 * - `||` 析取、通配 `1.x` / `*`、预发布版本的 semver 先后（`1.0.0-rc1` 只按
 *   `1.0.0` 比较）、`^` / `~` 这类范围语法。
 *
 * 为什么只做到这里：区间求交错一次就会给出「受影响/不受影响」的错误结论，
 * 而这是安全口径。宁可 unknown。
 */

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
}

export type RangeOperator = ">=" | ">" | "<=" | "<" | "=";

export interface RangeComparator {
  op: RangeOperator;
  version: ParsedVersion;
}

/** `v1.2.3` / `1.2` / `1` 都可解析（缺省段补 0）；预发布后缀忽略。 */
export function parseVersion(input: string): ParsedVersion | null {
  const match = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+][0-9A-Za-z.-]+)?\s*$/.exec(input);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
  };
}

export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

/** 解析区间；任何一段无法解析都返回 null（整条区间视为不可判定）。 */
export function parseRange(range: string): RangeComparator[] | null {
  if (typeof range !== "string") return null;
  const trimmed = range.trim();
  if (trimmed === "" || trimmed.includes("||") || trimmed.includes("*")) return null;

  const comparators: RangeComparator[] = [];
  for (const rawPart of trimmed.split(",")) {
    const part = rawPart.trim();
    if (part === "") continue;
    const match = /^(>=|<=|>|<|=)?\s*(.+)$/.exec(part);
    if (!match) return null;
    const version = parseVersion(match[2]);
    if (!version) return null;
    comparators.push({ op: (match[1] ?? "=") as RangeOperator, version });
  }
  return comparators.length > 0 ? comparators : null;
}

/** 版本是否落在区间内；区间不可解析时返回 null。 */
export function rangeContains(range: string, version: ParsedVersion): boolean | null {
  const comparators = parseRange(range);
  if (!comparators) return null;
  return comparators.every(({ op, version: boundary }) => {
    const cmp = compareVersions(version, boundary);
    if (op === ">=") return cmp >= 0;
    if (op === ">") return cmp > 0;
    if (op === "<=") return cmp <= 0;
    if (op === "<") return cmp < 0;
    return cmp === 0;
  });
}

/**
 * 从 manifest 的版本约束里取「确定使用的版本」。
 *
 * 只有精确版本（`1.2.3`、`=1.2.3`、`v1.2.3`）才算确定；`^` / `~` / `>=` 只是
 * 允许范围，不能当作实际安装版本——那种情况必须返回 null，让调用方落 unknown。
 */
export function exactVersion(input: string | null | undefined): ParsedVersion | null {
  if (typeof input !== "string") return null;
  if (!/^\s*(?:=\s*)?v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?\s*$/.test(input)) return null;
  return parseVersion(input.replace(/^\s*=\s*/, ""));
}
