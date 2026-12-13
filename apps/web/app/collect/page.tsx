/**
 * 采集可观测看板 /collect（M1）。
 *
 * 回答三个问题，且只回答这三个：
 * 1. 14 个采集任务现在是否在跑？（上次运行、24h 成功率、失败数、积压、下次运行）
 * 2. 配额还够不够？（窗口水位，超过阈值会自动降级为只跑 P0/P1）
 * 3. 数据从源头到页面有多新？坏了怎么救？（四段新鲜度 P50/P95、死信队列与重放）
 *
 * 口径：样本为 0 一律显示「—」并说明原因，不显示 0、不显示估算值。
 * 无数据（空库 / 首次部署）是正常状态，页面上写清楚「怎么产生第一条记录」。
 */
import Link from "next/link";
import { DlqReplayButton } from "@/components/dlq-replay";
import { getOpsDlq, getOpsFreshness, getOpsQuota, getOpsTasks } from "@/lib/ops";

export const metadata = {
  title: "采集看板 · GitAtlas 码图志",
  description: "14 个采集任务的调度状态、成功率、配额水位、数据新鲜度与死信队列重放。",
};

export const dynamic = "force-dynamic";

function fmtTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtPct(rate: number | null | undefined) {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return "—";
  return `${(rate * 100).toFixed(1)}%`;
}

function fmtMs(ms: number | null | undefined) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

const METRIC_LABELS: Record<string, string> = {
  releaseToDetail: "release 发布 → 详情页可见",
  releaseToNotify: "release 发布 → 通知投递",
  starToRanking: "star 变化 → 榜单生效",
  advisoryToPage: "安全公告 → 页面展示",
};

const PRIORITY_TONE: Record<string, string> = {
  P0: "badge badge-err",
  P1: "badge badge-warn",
  P2: "badge badge-plain",
};

export default async function CollectPage() {
  const [tasksRes, freshnessRes, dlqRes, quotaRes] = await Promise.all([
    getOpsTasks(),
    getOpsFreshness(),
    getOpsDlq(),
    getOpsQuota(),
  ]);

  const tasks = tasksRes?.tasks ?? [];
  const online = !!tasksRes;
  const quotaWindows = quotaRes?.windows ?? tasksRes?.quota?.windows ?? [];
  const metrics = freshnessRes?.metrics ?? {};
  const dlq = dlqRes?.items ?? [];

  const withRuns = tasks.filter((t) => t.successRate24h !== null);
  const avgSuccess = withRuns.length
    ? withRuns.reduce((sum, t) => sum + (t.successRate24h ?? 0), 0) / withRuns.length
    : null;
  const failed24h = tasks.reduce((sum, t) => sum + (t.runs24h.failed ?? 0), 0);
  const backlog = tasks.reduce((sum, t) => sum + (t.backlog ?? 0), 0);

  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">采集看板</h1>
        <p className="page-sub">
          14 个采集任务的调度、成功率、配额与新鲜度；失败进死信队列可重放。样本不足时显示「—」，不以 0 或估算值代替。
        </p>
      </div>

      <div className="toolbar">
        <span className="chips">
          <span className={`badge ${online ? "badge-ok" : "badge-err"}`}>
            {online ? "采集 API 已连接" : "采集 API 未连接"}
          </span>
          <span className="badge badge-plain tiny">
            生成于 {fmtTime(tasksRes?.generatedAt ?? freshnessRes?.generatedAt)}
          </span>
        </span>
        <span className="spacer" />
        <Link href="/ops" className="link tiny">
          AI 用量台账 →
        </Link>
      </div>

      {!online && (
        <div className="warn-banner">
          ⚠ 采集接口不可达（/v1/ops/tasks）。页面上所有数字都来自空查询，不做补零。请确认 apps/api 已启动并连上数据库。
        </div>
      )}

      <div className="stat-grid">
        <div className="statcard">
          <div className="statcard-label">登记任务</div>
          <div className="statcard-value">{tasks.length || "—"}</div>
          <div className="faint tiny">P0 {tasks.filter((t) => t.priority === "P0").length} · P1 {tasks.filter((t) => t.priority === "P1").length} · P2 {tasks.filter((t) => t.priority === "P2").length}</div>
        </div>
        <div className="statcard">
          <div className="statcard-label">24h 成功率（有样本任务均值）</div>
          <div className={`statcard-value${avgSuccess !== null && avgSuccess < 0.99 ? " statcard-amber" : " statcard-signal"}`}>
            {fmtPct(avgSuccess)}
          </div>
          <div className="faint tiny">{withRuns.length > 0 ? `${withRuns.length} / ${tasks.length} 个任务有运行记录` : "24h 内没有运行记录"}</div>
        </div>
        <div className="statcard">
          <div className="statcard-label">24h 失败 / 积压</div>
          <div className={`statcard-value${failed24h > 0 ? " statcard-amber" : ""}`}>{online ? failed24h : "—"}</div>
          <div className="faint tiny">积压 {online ? backlog : "—"} · 失败进死信队列</div>
        </div>
        <div className="statcard">
          <div className="statcard-label">待重放死信</div>
          <div className={`statcard-value${dlq.length > 0 ? " statcard-amber" : ""}`}>{dlqRes ? dlq.length : "—"}</div>
          <div className="faint tiny">{dlqRes ? "重放幂等，原始 payload 保留" : "死信接口不可达"}</div>
        </div>
      </div>

      <div className="card" style={{ padding: "4px 6px" }}>
        <div className="card-head" style={{ padding: "12px 10px 0", marginBottom: 0 }}>
          <h2>任务清单</h2>
          <div className="card-extra">
            <span className="mono tiny">GET /v1/ops/tasks</span>
          </div>
        </div>
        {tasks.length === 0 ? (
          <div className="empty" style={{ border: "none" }}>
            <b>还没有任何任务记录</b>
            任务表由 collector 注册（14 项）。首次部署后运行 <span className="mono">pnpm --filter @gitatlas/collector cli task repo-snapshot owner/repo</span> 即可产生第一条记录。
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>任务</th>
                  <th>优先级</th>
                  <th>调度</th>
                  <th>上次运行</th>
                  <th>下次运行</th>
                  <th className="num">24h 成功率</th>
                  <th className="num">ok / fail / skip</th>
                  <th className="num">积压</th>
                  <th className="num">ETag 命中</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.name}>
                    <td>
                      <b className="mono small">{t.name}</b>
                      <div className="faint tiny" title={t.description}>
                        {t.description.length > 46 ? `${t.description.slice(0, 46)}…` : t.description}
                      </div>
                    </td>
                    <td>
                      <span className={PRIORITY_TONE[t.priority] ?? "badge badge-plain"}>{t.priority}</span>
                    </td>
                    <td className="mono tiny">
                      {t.eventDriven ? "事件驱动" : t.crons.length ? t.crons.join(" · ") : "—"}
                    </td>
                    <td className="mono tiny">{fmtTime(t.lastRun)}</td>
                    <td className="mono tiny">{t.eventDriven ? "事件驱动" : fmtTime(t.nextRun)}</td>
                    <td className="num">{fmtPct(t.successRate24h)}</td>
                    <td className="num tiny">
                      {t.runs24h.ok} / <span className={t.runs24h.failed ? "red" : undefined}>{t.runs24h.failed}</span> / {t.runs24h.skipped}
                    </td>
                    <td className="num">{t.backlog}</td>
                    <td className="num">{fmtPct(t.etagHitRate24h)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <h2 className="section-title">配额水位<span className="hint">≥85% 只跑 P0/P1，≥95% 停非 P0</span></h2>
      <div className="card" style={{ padding: "10px 12px" }}>
        {quotaWindows.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            今日（{quotaRes?.dt ?? "—"}）还没有配额消耗记录：配额按「UTC 日 × 时间窗」记账，采集器发出第一个请求后才会出现水位。
          </p>
        ) : (
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>时间窗</th>
                  <th className="num">已用</th>
                  <th className="num">上限</th>
                  <th>水位</th>
                </tr>
              </thead>
              <tbody>
                {quotaWindows.map((w) => {
                  const pctLeft = Math.round((w.ratio ?? (w.limit ? w.used / w.limit : 0)) * 100);
                  return (
                    <tr key={w.window}>
                      <td className="mono small">{w.window}</td>
                      <td className="num">{w.used}</td>
                      <td className="num">{w.limit}</td>
                      <td>
                        <div className={`bar${pctLeft >= 85 ? " amber" : ""}`} role="img" aria-label={`配额已用 ${pctLeft}%`}>
                          <i style={{ width: `${Math.min(100, pctLeft)}%` }} />
                        </div>
                        <span className="faint tiny">{pctLeft}%</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <h2 className="section-title">数据新鲜度<span className="hint">从源头到页面的端到端延迟</span></h2>
      <div className="card" style={{ padding: "4px 6px" }}>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>链路</th>
                <th className="num">P50</th>
                <th className="num">P95</th>
                <th className="num">样本</th>
                <th>口径</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(METRIC_LABELS).map(([key, label]) => {
                const m = metrics[key];
                return (
                  <tr key={key}>
                    <td>{label}</td>
                    <td className="num">{fmtMs(m?.p50)}</td>
                    <td className="num">{fmtMs(m?.p95)}</td>
                    <td className="num">
                      {m?.samples ?? 0}
                      {m?.available === false && <span className="faint tiny">（管道未接入）</span>}
                    </td>
                    <td className="faint tiny" title={m?.hint ?? m?.definition}>
                      {m?.hint ?? m?.definition ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="data-note">
          没有样本时显示「—」：这些延迟要靠真实事件配对（事件时间 + 落库时间）算出来，不能估。
        </div>
      </div>

      <h2 className="section-title">死信队列<span className="hint">失败任务保留原始 payload，可幂等重放</span></h2>
      <div className="card" style={{ padding: "4px 6px" }}>
        {dlq.length === 0 ? (
          <div className="empty" style={{ border: "none" }}>
            <b>{dlqRes ? "没有待处理的死信" : "死信接口不可达"}</b>
            {dlqRes ? "重试耗尽的任务会出现在这里，附带错误分类与原始入参。" : "确认 /v1/ops/dlq 可访问后刷新。"}
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>#</th>
                  <th>任务</th>
                  <th>错误类型</th>
                  <th>信息</th>
                  <th className="num">尝试</th>
                  <th>入队时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {dlq.map((l) => (
                  <tr key={l.id}>
                    <td className="num">{l.id}</td>
                    <td className="mono small">{l.task}</td>
                    <td>
                      <span className="badge badge-err">{l.errorKind}</span>
                    </td>
                    <td className="small" title={l.errorMessage}>
                      {l.errorMessage.length > 60 ? `${l.errorMessage.slice(0, 60)}…` : l.errorMessage}
                    </td>
                    <td className="num">{l.attempts}</td>
                    <td className="mono tiny">{fmtTime(l.createdAt)}</td>
                    <td>
                      <DlqReplayButton letter={l} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="callout">
        <b>这套看板的口径。</b>
        成功率分母是「有终态的运行记录」（ok + failed），skipped 不计入；ETag 命中按 304 计（不消耗配额）；
        积压是「已到期但尚未被调度执行」的任务数；新鲜度用事件发生时间到落库/投递时间的差值算 P50/P95，样本为 0 就留空。
        失败重试是指数退避 + 抖动，最多 5 次，之后进死信。
      </div>
    </div>
  );
}
