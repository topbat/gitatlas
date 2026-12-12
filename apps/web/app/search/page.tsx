"use client";

/**
 * 全局搜索页 /search?q=：GET /v1/search?q= → 结果列表（复用榜单行组件）。
 * 后端不在时本地过滤演示数据；空关键词给引导，无结果给 EmptyState。
 */
import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RankingTable } from "@/components/ranking-table";
import { Card, DemoBadge, EmptyState, SkeletonBlock, fmtNum } from "@/components/ui";
import { useApi } from "@/lib/api";
import { DEMO_REPOS, demoSearch } from "@/lib/demo-data";
import type { RepoRow, SearchResponse } from "@/lib/types";

function normalizeItems(data: SearchResponse | RepoRow[]): RepoRow[] {
  if (Array.isArray(data)) return data;
  return data.items ?? [];
}

function SearchInner() {
  const sp = useSearchParams();
  const q = (sp.get("q") ?? "").trim();

  const { data, live, settled } = useApi<SearchResponse>(
    q ? `/v1/search?q=${encodeURIComponent(q)}` : null,
    demoSearch(q),
  );
  const items = normalizeItems(data);

  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">{q ? <>搜索「{q}」</> : "搜索"}</h1>
        <p className="page-sub">
          {!live ? (
            <>
              <DemoBadge /> 后端未连接，结果来自内置演示数据。{" "}
            </>
          ) : null}
          {q && `匹配 ${items.length} 个仓库`}
        </p>
      </div>

      {!q ? (
        <Card>
          <EmptyState
            icon="⌕"
            title="输入关键词开始搜索"
            hint={
              <>
                支持仓库名（如 <span className="mono">vllm-project/vllm</span>）、描述与 topic。
                也可以直接在顶栏搜索框回车。
              </>
            }
            action={
              <Link href="/" className="btn btn-outline">
                先逛逛榜单
              </Link>
            }
          />
        </Card>
      ) : !settled ? (
        <SkeletonBlock rows={5} />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon="⌕"
            title={`没有找到与「${q}」匹配的仓库`}
            hint="试试更短的关键词，或完整仓库名 owner/repo；搜索服务接入全量索引后覆盖面会更大。"
            action={
              <Link href="/" className="btn btn-outline">
                返回榜单
              </Link>
            }
          />
        </Card>
      ) : (
        <Card title="搜索结果" extra={<>{fmtNum(items.length)} 个仓库</>}>
          <RankingTable items={items} />
        </Card>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="container"><SkeletonBlock rows={5} /></div>}>
      <SearchInner />
    </Suspense>
  );
}
