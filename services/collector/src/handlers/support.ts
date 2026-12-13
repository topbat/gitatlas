/**
 * handler 共用的小工具：翻页、UTC 日期、Link 头解析。
 *
 * 只做「读」的编排，不含业务判断——具体写哪张表由各 handler 决定。
 */

import type { GitHubClient } from "../client.js";

/** Link 头里的 rel="next"。GitHub 用绝对 URL，直接返回给下一轮请求。 */
export function nextLink(headers: Record<string, string>): string | null {
  const link = headers["link"];
  if (!link) return null;
  const match = /<([^>]+)>;\s*rel="next"/.exec(link);
  return match ? match[1] : null;
}

export interface PagedItems<T> {
  items: T[];
  pages: number;
  /** 达到 maxPages 上限时仍有下一页：调用方应在 details 里标注「截断」 */
  truncated: boolean;
  /** 某页 304（账本命中）提前结束 */
  notModified: boolean;
}

/**
 * 按 Link 头翻页取数组响应。
 *
 * 之所以不写「page=1..N」的循环：GitHub 的下一页链接由服务端决定，
 * 自己拼 page 参数在不同端点行为不一致（issues 的 since 过滤尤其明显）。
 */
export async function paginate<T>(
  client: GitHubClient,
  url: string,
  options: { maxPages: number },
): Promise<PagedItems<T>> {
  const items: T[] = [];
  let pages = 0;
  let current: string | null = url;
  let notModified = false;

  while (current && pages < options.maxPages) {
    const res = await client.requestJson(current);
    if (res.notModified) {
      notModified = true;
      break;
    }
    if (!Array.isArray(res.data)) {
      throw new Error(`期望数组响应：${current}`);
    }
    items.push(...(res.data as T[]));
    pages += 1;
    current = nextLink(res.headers);
  }

  return { items, pages, truncated: current !== null, notModified };
}

/** UTC 日（metrics_daily.dt 是 date，必须用 UTC 而不是本地时区）。 */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
