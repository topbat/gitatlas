"use client";

/**
 * 运维看板 /ops：
 * GET /v1/ops/usage → byTask 台账（可能 {degraded:true}，黄条提示）
 * GET /v1/ops/stats → StatCard（字段名按常见命名归一化，后端字段演进时页面不崩）
 */
import Link from "next/link";
import { Card, DemoBadge, EmptyState, ErrorBanner, SkeletonBlock, StatCard, StatGrid, fmtNum } from "@/components/ui";
import { useApi } from "@/lib/api";
import { DEMO_OPS_STATS, DEMO_OPS_USAGE } from "@/lib/demo-data";
import type { OpsStats, OpsTaskStat, OpsUsage } from "@/lib/types";

/** byTask 归一化：兼容数组与键值台账两种形态（snake_case / camelCase 都认） */
function normalizeTasks(raw: OpsUsage): OpsTaskStat[] {
  const bt: unknown = raw.byTask;
  if (Array.isArray(bt)) {
    return bt
      .filter((t): t is Record<string, unknown> => !!t && typeof t === "object")
      .map((t) => ({
        task: String(t.task ?? t.name ?? "—"),
        calls: Number(t.calls ?? t.total_calls ?? 0),
        costUsd: Number(t.costUsd ?? t.cost_usd ?? 0),
        cacheHits: Number(t.cacheHits ?? t.cache_hits ?? 0),
      }))
      .sort((x, y) => y.calls - x.calls);
  }
  if (bt && typeof bt === "object") {
    return Object.entries(bt as Record<string, Record<string, unknown>>)
      .map(([task, v]) => ({
        task,
        calls: Number(v?.calls ?? v?.total_calls ?? 0),
        costUsd: Number(v?.costUsd ?? v?.cost_usd ?? 0),
        cacheHits: Number(v?.cacheHits ?? v?.cache_hits ?? 0),
      }))
      .sort((x, y) => y.calls - x.calls);
  }
  return [];
}

/** stats 归一化：字段名以后端为准，常见命名都认 */
function normalizeStats(raw: unknown): OpsStats {
  const o = (raw ?? {}) as Record<string, unknown>;
  const num = (...keys: string[]) => {
    for (const k of keys) {
      const v = o[k];
      if (typeof v === "number" && Number.isFinite(v)) return v;
    }
    return 0;
  };
  return {
    totalCalls: num("totalCalls", "total_calls", "calls"),
    totalCostUsd: num("totalCostUsd", "total_cost_usd", "costUsd"),
    cacheHitRate: num("cacheHitRate", "cache_hit_rate", "hitRate"),
    reposTracked: num("reposTracked", "repos_tracked", "repos"),
  };
}

function pct(rate: number) {
  // 后端若直接给百分数（>1）就不再乘 100；口径细节以后端字段文档为准
  const v = rate > 0 && rate <= 1 ? rate * 100 : rate;
  return `${v.toFixed(0)}%`;
}

export default function OpsPage() {
  const usageQ = useApi<OpsUsage>("/v1/ops/usage", DEMO_OPS_USAGE);
  const statsQ = useApi<OpsStats>("/v1/ops/stats", DEMO_OPS_STATS);

  const tasks = normalizeTasks(usageQ.data);
  const stats = normalizeStats(statsQ.data);
  const degraded = usageQ.data.degraded === true;

  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">运维看板</h1>
        <p className="page-sub">
          模型调用的任务台账与总览：每个任务调了多少次、花了多少、缓存命中多少——口径公开，可复算。
          {!usageQ.live && (
            <>
              {" "}
              <DemoBadge />
            </>
          )}
        </p>
      </div>

      {degraded && (
        <div className="warn-banner">
          ⚠ 用量台账处于降级模式：仅展示部分任务的汇总，费用为估算值；完整明细恢复后自动更新。
        </div>
      )}

      {!usageQ.settled || !statsQ.settled ? (
        <SkeletonBlock rows={6} />
      ) : (
        <>
          <StatGrid>
            <StatCard label="总调用次数" value={fmtNum(stats.totalCalls)} tone="signal" />
            <StatCard label="总费用" value={`$${stats.totalCostUsd.toFixed(2)}`} tone="amber" />
            <StatCard label="缓存命中率" value={pct(stats.cacheHitRate)} />
            <StatCard label="在册仓库" value={fmtNum(stats.reposTracked)} />
          </StatGrid>

          <Card title="任务台账（byTask）" extra={<span className="mono">GET /v1/ops/usage</span>}>
            {tasks.length === 0 ? (
              <EmptyState
                icon="▦"
                title="暂无任务台账"
                hint="采集 / 深读 / 翻译等任务运行后，这里会列出调用次数、费用与缓存命中。"
                action={
                  <Link href="/" className="btn btn-outline">
                    返回榜单
                  </Link>
                }
              />
            ) : (
              <div className="table-scroll">
                <table className="table ops-table">
                  <thead>
                    <tr>
                      <th>任务</th>
                      <th className="num">调用次数</th>
                      <th className="num">费用 (USD)</th>
                      <th className="num">缓存命中</th>
                      <th className="num">命中率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((t) => (
                      <tr key={t.task}>
                        <td>{t.task}</td>
                        <td className="num">{fmtNum(t.calls)}</td>
                        <td className="num">${t.costUsd.toFixed(2)}</td>
                        <td className="num">{fmtNum(t.cacheHits)}</td>
                        <td className="num">{t.calls > 0 ? `${Math.round((t.cacheHits / t.calls) * 100)}%` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {!usageQ.live && !degraded && (
            <ErrorBanner
              message="用量接口未连接（localhost:4000）：当前为内置演示台账，数字仅供界面预览，不代表真实计费。"
              onRetry={usageQ.retry}
            />
          )}
        </>
      )}
    </div>
  );
}
