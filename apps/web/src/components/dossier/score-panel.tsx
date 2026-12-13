/**
 * 健康度 / 可学习性维度条（Server Component）。
 * value/weight 来自契约 ScoreView：value 缺失必须是 null → 显示「—」+「信号不足」，
 * 不拿 0 拉低观感；coveredWeight < 100 时说明有维度缺口。
 */
import type { ScoreDimView, ScoreView } from "@gitatlas/shared";

import { asArray, fmtMaybe, fmtMaybePct, fmtMaybeTime } from "@/lib/dossier";

function clampPct(value: number | null): number {
  if (value === null) return 0;
  return Math.max(0, Math.min(100, value));
}

export function ScorePanel({
  title,
  score,
  emptyHint,
}: {
  title: string;
  score: ScoreView | null;
  emptyHint: string;
}) {
  if (!score) {
    return (
      <section className="card">
        <div className="card-head">
          <h2>{title}</h2>
          <div className="card-extra">
            <span className="badge badge-plain">未计算</span>
          </div>
        </div>
        <p className="faint small" style={{ margin: 0 }}>
          {emptyHint}
        </p>
      </section>
    );
  }

  const dims = asArray<ScoreDimView>(score.dims);
  const covered = typeof score.coveredWeight === "number" ? score.coveredWeight : null;

  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        <div className="card-extra">
          <span className="mono" style={{ fontSize: 22, fontWeight: 800, color: "var(--signal)" }}>
            {fmtMaybe(score.overall)}
          </span>
          <span className="tiny faint">/ 100</span>
          {score.cohortPercentile !== null && score.cohortPercentile !== undefined && (
            <span className="badge badge-plain" title="同类仓库百分位">
              前 {fmtMaybePct(100 - score.cohortPercentile, 0)}
            </span>
          )}
          <span className="badge badge-plain" title="实际参与归一的权重合计">
            覆盖权重 {fmtMaybePct(covered, 0)}
          </span>
        </div>
      </div>

      {dims.length === 0 ? (
        <p className="faint small" style={{ margin: 0 }}>
          该评分没有维度明细（dims 为空），只展示总分。
        </p>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {dims.map((dim) => {
            const missing = dim.value === null || dim.value === undefined;
            return (
              <div key={dim.key}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span className="small">
                    {dim.label}
                    <span className="faint tiny"> · 权重 {fmtMaybePct(dim.weight, 0)}</span>
                  </span>
                  <span className={`mono tiny${missing ? " faint" : ""}`}>
                    {missing ? "—" : fmtMaybe(dim.value)}
                    {missing && <span className="badge badge-plain tiny" style={{ marginLeft: 6 }}>信号不足</span>}
                  </span>
                </div>
                <span
                  aria-hidden="true"
                  style={{
                    display: "block",
                    height: 6,
                    marginTop: 4,
                    borderRadius: 999,
                    background: "var(--surface3)",
                    border: missing ? "1px dashed var(--line2)" : "none",
                  }}
                >
                  {!missing && (
                    <span
                      style={{
                        display: "block",
                        height: "100%",
                        width: `${clampPct(dim.value)}%`,
                        borderRadius: 999,
                        background: "var(--signal)",
                      }}
                    />
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="data-note">
        <span>
          commit <span className="mono">{score.commitSha?.slice(0, 7) || "—"}</span>
        </span>
        <span>· 计算于 {fmtMaybeTime(score.computedAt)}</span>
        <span>· 版本 v{fmtMaybe(score.version)}</span>
        {covered !== null && covered < 100 && (
          <span>· 有维度缺失，总分按已覆盖权重归一</span>
        )}
      </div>
    </section>
  );
}
