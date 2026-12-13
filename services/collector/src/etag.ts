/**
 * ETag 条件请求账本（docs/ARCHITECTURE.md §4.3、PRODUCT-PLAN-v2.md §9.2）。
 *
 * 采集器原有的 ETag 缓存在 `client.ts` 的内存 Map 里：进程活着时 304 命中率很高，
 * 一旦重启就全部失效，首小时会把配额打满。这里把**凭据**（etag + last-modified）
 * 落到 `github_etags`，让条件请求跨进程生效。
 *
 * 只存凭据、不存响应体，是刻意的：304 的语义是「内容没变」，handler 看到
 * notModified 直接跳过写入即可；把旧 body 存进 PG 会让表迅速膨胀，而且旧 body
 * 对「重新解析修复 bug」没有价值（那时应该用 force 拉新数据）。
 *
 * 资源键的粒度：`repoFullName + resource(+页码)`。同一个仓库的不同端点（元数据、releases、
 * star 历史）各自有独立 etag；`page` 参数进键，否则多页资源会互相覆盖同一行
 * （page 1 用最后一页的 etag 做条件请求永远不可能命中）。
 * 其他查询参数不参与键：采集器的窗口参数（since/until）每次运行都变，进键会让账本无限膨胀。
 */

import { and, eq, sql } from "drizzle-orm";
import { githubEtags } from "@gitatlas/db";
import type { CollectorDb } from "./client.js";

export interface StoredEtag {
  etag: string;
  lastModified: string | null;
  checkedAt: Date | null;
}

export interface EtagWrite {
  repoFullName: string;
  resource: string;
  etag: string;
  lastModified?: string | null;
  checkedAt?: Date;
}

export interface EtagStore {
  get(repoFullName: string, resource: string): Promise<StoredEtag | null>;
  put(input: EtagWrite): Promise<void>;
}

/** 从 GitHub URL 解析出（仓库全名, 资源名）；非 /repos 路径返回 null（不落账本）。 */
export function etagCoordinates(url: string): { repoFullName: string; resource: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(url, "https://api.github.com");
  } catch {
    return null;
  }
  const match = /^\/repos\/([^/]+)\/([^/]+)(?:\/(.*))?$/.exec(parsed.pathname);
  if (!match) return null;
  const [, owner, repo, rest] = match;
  // /repos/{o}/{r} → "repo"；其余取端点路径（stargazers/history → stargazers-history）
  let resource = rest && rest.length > 0 ? rest.replace(/\/+$/, "").replace(/\//g, "-") : "repo";
  // 页码进键：star 历史等多页资源的每一页有各自独立的 etag
  const page = parsed.searchParams.get("page");
  if (page) resource = `${resource}:p${page}`;
  return { repoFullName: `${owner}/${repo}`, resource };
}

/** 数据库实现：upsert 按 (repo_full_name, resource) 冲突更新。 */
export class DbEtagStore implements EtagStore {
  constructor(
    private readonly db: CollectorDb,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async get(repoFullName: string, resource: string): Promise<StoredEtag | null> {
    const [row] = await this.db
      .select({
        etag: githubEtags.etag,
        lastModified: githubEtags.lastModified,
        checkedAt: githubEtags.checkedAt,
      })
      .from(githubEtags)
      .where(and(eq(githubEtags.repoFullName, repoFullName), eq(githubEtags.resource, resource)))
      .limit(1);
    return row ?? null;
  }

  async put(input: EtagWrite): Promise<void> {
    await this.db
      .insert(githubEtags)
      .values({
        repoFullName: input.repoFullName,
        resource: input.resource,
        etag: input.etag,
        lastModified: input.lastModified ?? null,
        checkedAt: input.checkedAt ?? this.now(),
      })
      .onConflictDoUpdate({
        target: [githubEtags.repoFullName, githubEtags.resource],
        set: {
          etag: sql`excluded.etag`,
          lastModified: sql`excluded.last_modified`,
          checkedAt: sql`excluded.checked_at`,
        },
      });
  }
}

/** 内存实现：单测与「不想写库」的 CLI 场景。 */
export class MemoryEtagStore implements EtagStore {
  private readonly entries = new Map<string, StoredEtag>();

  async get(repoFullName: string, resource: string): Promise<StoredEtag | null> {
    return this.entries.get(`${repoFullName}\u0000${resource}`) ?? null;
  }

  async put(input: EtagWrite): Promise<void> {
    this.entries.set(`${input.repoFullName}\u0000${input.resource}`, {
      etag: input.etag,
      lastModified: input.lastModified ?? null,
      checkedAt: input.checkedAt ?? new Date(),
    });
  }
}
