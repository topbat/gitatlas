/**
 * 时间轴 Tab（Server Component）：release 卡 + 事件流（倒序）。
 * summary 为 null 时回退 detail 原文；都缺失才显示「未生成」，不写一行假摘要。
 */
import type { TabEnvelope, TimelineData, TimelineEvent, TimelineRelease } from "@gitatlas/shared";

import { asArray, eventSummary, fmtMaybe, fmtMaybeTime } from "@/lib/dossier";

const SUMMARY_STATUS: Record<string, string> = {
  final: "badge badge-ok",
  partial: "badge badge-warn",
};

function releaseTime(release: TimelineRelease): number {
  return release.publishedAt ? Date.parse(release.publishedAt) || 0 : 0;
}

function eventTime(event: TimelineEvent): number {
  return event.occurredAt ? Date.parse(event.occurredAt) || 0 : 0;
}

export function TimelineTab({ env }: { env: TabEnvelope<unknown> }) {
  const data = (env.data ?? null) as Partial<TimelineData> | null;
  const releases = asArray<TimelineRelease>(data?.releases).sort((a, b) => releaseTime(b) - releaseTime(a));
  const events = asArray<TimelineEvent>(data?.events).sort((a, b) => eventTime(b) - eventTime(a));

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>版本发布</h2>
          <div className="card-extra">
            <span className="tiny faint">{releases.length} 个 release</span>
          </div>
        </div>

        {releases.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            暂无 release 记录（releases 为空）。
          </p>
        ) : (
          <div>
            {releases.map((release, i) => {
              const statusCls = release.summaryStatus
                ? (SUMMARY_STATUS[release.summaryStatus] ?? "badge badge-plain")
                : "badge badge-plain";
              const statusLabel =
                release.summaryStatus === "final"
                  ? "摘要定稿"
                  : release.summaryStatus === "partial"
                    ? "摘要部分"
                    : "摘要未生成";
              return (
                <article
                  key={`${release.tag}-${i}`}
                  style={{
                    padding: "14px 0",
                    borderBottom: i === releases.length - 1 ? "none" : "1px solid var(--line)",
                  }}
                >
                  <div className="card-head" style={{ marginBottom: 6 }}>
                    <h3 style={{ margin: 0, fontSize: 15, color: "var(--text)" }}>
                      <span className="mono">{fmtMaybe(release.tag)}</span>
                      {release.breaking && (
                        <span className="badge badge-err" style={{ marginLeft: 8 }}>
                          Breaking
                        </span>
                      )}
                    </h3>
                    <div className="card-extra">
                      <span className="tiny faint">{fmtMaybeTime(release.publishedAt)}</span>
                      <span className={statusCls}>{statusLabel}</span>
                    </div>
                  </div>

                  <p style={{ margin: "0 0 8px", fontSize: 13.5, lineHeight: 1.8, whiteSpace: "pre-wrap" }}>
                    {release.summary ??
                      release.detail ?? (
                        <span className="faint">
                          摘要与原文都缺失：release 说明未生成（M3 提供人话摘要）。
                        </span>
                      )}
                  </p>

                  {release.perf && release.perf.length > 0 && (
                    <div className="table-scroll" style={{ marginBottom: 8 }}>
                      <table className="data">
                        <thead>
                          <tr>
                            <th>指标</th>
                            <th>之前</th>
                            <th>之后</th>
                          </tr>
                        </thead>
                        <tbody>
                          {asArray<{ area: string; before: string; after: string }>(release.perf).map(
                            (row, j) => (
                              <tr key={`${row.area}-${j}`}>
                                <td>{fmtMaybe(row.area)}</td>
                                <td className="mono tiny">{fmtMaybe(row.before)}</td>
                                <td className="mono tiny">{fmtMaybe(row.after)}</td>
                              </tr>
                            ),
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {release.migrationNote && (
                    <div className="callout warn" style={{ margin: "6px 0 0" }}>
                      <b>迁移说明：</b>
                      {release.migrationNote}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>事件流</h2>
          <div className="card-extra">
            <span className="tiny faint">最近 {events.length} 条 · 倒序</span>
          </div>
        </div>

        {events.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            暂无事件（events 为空）。
          </p>
        ) : (
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>类型</th>
                  <th>时间</th>
                  <th>摘要</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event, i) => (
                  <tr key={`${event.type}-${event.occurredAt}-${i}`}>
                    <td>
                      <span className="badge badge-plain">{fmtMaybe(event.type)}</span>
                    </td>
                    <td className="mono tiny">{fmtMaybeTime(event.occurredAt)}</td>
                    <td>{eventSummary(event.payload) ?? <span className="faint">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
