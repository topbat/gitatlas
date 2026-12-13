/**
 * 最小 cron 解析器（5 字段：分 时 日 月 周）。
 *
 * 为什么自己写：调度器与看板都要回答「下次什么时候跑」，而项目不想为一句
 * `nextRun` 引入一个 cron 库（依赖预算见 CLAUDE 纪律）。这里只覆盖平台实际
 * 使用的语法：`*`、`n`、`a-b`、`a-b/n`、星号步长（*／n）、逗号列表；不支持月份/星期缩写、
 * `@daily` 等糖。语义按 UTC 解释，避免服务器时区漂移导致看板与执行时间不一致。
 *
 * 日/周同时受限时按 POSIX 的 OR 语义（任一匹配即触发），这与 GitHub Actions /
 * node-cron 的常见行为一致。
 */

interface CronFields {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  /** 日字段是否「全量」（* 形式）；全量时 OR 语义退化为只看另一个 */
  domWildcard: boolean;
  dowWildcard: boolean;
}

const MAX_SEARCH_DAYS = 366;

/** 解析单个字段；非法返回 null（调用方负责报告，不静默降级为 `*`）。 */
function parseField(expr: string, min: number, max: number): Set<number> | null {
  const values = new Set<number>();
  for (const part of expr.split(",")) {
    if (part.length === 0) return null;
    const [rangePart, stepPart] = part.split("/");
    if (stepPart !== undefined && !/^\d+$/.test(stepPart)) return null;
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) return null;

    let start: number;
    let end: number;
    if (rangePart === "*") {
      start = min;
      end = max;
    } else if (/^\d+$/.test(rangePart)) {
      start = Number(rangePart);
      // 单值：`5` 只取 5；`5/10` 按 POSIX 是从 5 到上限每 10 步
      end = stepPart === undefined ? start : max;
    } else {
      const range = /^(\d+)-(\d+)$/.exec(rangePart ?? "");
      if (!range) return null;
      start = Number(range[1]);
      end = Number(range[2]);
    }
    if (start < min || end > max || start > end) return null;
    for (let value = start; value <= end; value += step) values.add(value);
  }
  return values.size > 0 ? values : null;
}

/** 解析整条表达式；格式错误返回 null。 */
export function parseCron(expr: string): CronFields | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const [minute, hour, dom, month, dow] = parts;
  const minutes = parseField(minute, 0, 59);
  const hours = parseField(hour, 0, 23);
  const daysOfMonth = parseField(dom, 1, 31);
  const months = parseField(month, 1, 12);
  // 周字段允许 7 表示周日；这里把它折叠成 0
  const rawDow = parseField(dow, 0, 7);
  if (!minutes || !hours || !daysOfMonth || !months || !rawDow) return null;
  const daysOfWeek = new Set<number>();
  for (const d of rawDow) daysOfWeek.add(d === 7 ? 0 : d);
  return {
    minutes,
    hours,
    daysOfMonth,
    months,
    daysOfWeek,
    domWildcard: dom.trim() === "*",
    dowWildcard: dow.trim() === "*",
  };
}

export function isValidCron(expr: string): boolean {
  return parseCron(expr) !== null;
}

function dayMatches(fields: CronFields, date: Date): boolean {
  if (!fields.months.has(date.getUTCMonth() + 1)) return false;
  const domOk = fields.daysOfMonth.has(date.getUTCDate());
  const dowOk = fields.daysOfWeek.has(date.getUTCDay());
  if (fields.domWildcard && fields.dowWildcard) return true;
  if (fields.domWildcard) return dowOk;
  if (fields.dowWildcard) return domOk;
  return domOk || dowOk;
}

/**
 * 下一次触发时刻（严格晚于 `from`）；表达式非法或 366 天内无匹配返回 null。
 * 搜索粒度到分钟：先按天筛月/日/周，再在当日按小时/分钟取第一个晚于 from 的时刻。
 */
export function nextCronTime(expr: string, from: Date): Date | null {
  const fields = parseCron(expr);
  if (!fields) return null;

  // 从下一分钟开始（秒/毫秒清零），避免「同一分钟内反复命中」
  const start = new Date(from.getTime());
  start.setUTCSeconds(0, 0);
  start.setUTCMinutes(start.getUTCMinutes() + 1);
  const startMs = start.getTime();

  const hours = [...fields.hours].sort((a, b) => a - b);
  const minutes = [...fields.minutes].sort((a, b) => a - b);

  for (let dayOffset = 0; dayOffset <= MAX_SEARCH_DAYS; dayOffset += 1) {
    const dayStart = Date.UTC(
      start.getUTCFullYear(),
      start.getUTCMonth(),
      start.getUTCDate() + dayOffset,
    );
    const day = new Date(dayStart);
    if (!dayMatches(fields, day)) continue;
    for (const hour of hours) {
      for (const minute of minutes) {
        const candidate = dayStart + hour * 3_600_000 + minute * 60_000;
        if (candidate >= startMs) return new Date(candidate);
      }
    }
  }
  return null;
}

/** 多条 cron 中最早的下一次（分层刷新任务）。 */
export function nextRunForCrons(crons: readonly string[], from: Date): Date | null {
  let best: Date | null = null;
  for (const cron of crons) {
    const next = nextCronTime(cron, from);
    if (next && (!best || next.getTime() < best.getTime())) best = next;
  }
  return best;
}
