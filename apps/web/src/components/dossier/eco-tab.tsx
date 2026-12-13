/**
 * 生态 Tab（Server Component）：被依赖 / 下载量 / 依赖表 / 安全公告。
 * 被依赖数与下载量没有第三方来源时是 null →「—」+「暂无可信来源」，绝不显示 0。
 */
import type { EcoAdvisory, EcoData, EcoDep, TabEnvelope } from "@gitatlas/shared";

import { asArray, fmtMaybe, fmtMaybeInt, fmtMaybeTime, stringList } from "@/lib/dossier";

const KIND_LABEL: Record<string, string> = {
  prod: "生产",
  dev: "开发",
  optional: "可选",
};

function severityClass(severity: string | null | undefined): string {
  const s = (severity ?? "").toLowerCase();
  if (["critical", "high", "严重", "高"].includes(s)) return "badge badge-err";
  if (["medium", "moderate", "中"].includes(s)) return "badge badge-warn";
  if (["low", "低"].includes(s)) return "badge badge-info";
  return "badge badge-plain";
}

function SourceNote({ source, fetchedAt }: { source: string; fetchedAt: string }) {
  return (
    <span>
      {source} · 取于 {fmtMaybeTime(fetchedAt)}
    </span>
  );
}

export function EcoTab({ env }: { env: TabEnvelope<unknown> }) {
  const data = (env.data ?? null) as Partial<EcoData> | null;
  const deps = asArray<EcoDep>(data?.deps);
  const dependents = data?.dependents ?? null;
  const downloads = data?.downloads ?? null;
  const advisories = asArray<EcoAdvisory>(data?.advisories);
  const checkedAt = data?.advisoriesCheckedAt ?? null;

  return (
    <>
      <div className="stat-grid" style={{ marginTop: 0 }}>
        <div className="statcard statcard-signal">
          <div className="statcard-label">被依赖数</div>
          <div className="statcard-value">{fmtMaybeInt(dependents?.count ?? null)}</div>
          <div className="statcard-trend">
            {dependents ? (
              <SourceNote source={dependents.source} fetchedAt={dependents.fetchedAt} />
            ) : (
              "暂无可信来源"
            )}
          </div>
        </div>
        <div className="statcard">
          <div className="statcard-label">30 日下载量</div>
          <div className="statcard-value">{fmtMaybeInt(downloads?.count30d ?? null)}</div>
          <div className="statcard-trend">
            {downloads ? (
              <SourceNote source={downloads.source} fetchedAt={downloads.fetchedAt} />
            ) : (
              "暂无可信来源"
            )}
          </div>
        </div>
        <div className="statcard">
          <div className="statcard-label">依赖项</div>
          <div className="statcard-value">{fmtMaybeInt(deps.length)}</div>
          <div className="statcard-trend">来自清单文件解析</div>
        </div>
        <div className="statcard">
          <div className="statcard-label">安全公告</div>
          <div className="statcard-value">{fmtMaybeInt(advisories.length)}</div>
          <div className="statcard-trend">
            {checkedAt ? `同步于 ${fmtMaybeTime(checkedAt)}` : "从未同步"}
          </div>
        </div>
      </div>

      {dependents?.licenseNote && (
        <p className="faint tiny" style={{ marginTop: 8 }}>
          被依赖数据许可说明：{dependents.licenseNote}
        </p>
      )}

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>依赖</h2>
          <div className="card-extra">
            <span className="tiny faint">{deps.length} 项</span>
          </div>
        </div>

        {deps.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            未解析到依赖清单（deps 为空）。
          </p>
        ) : (
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>生态</th>
                  <th>包名</th>
                  <th>版本要求</th>
                  <th>类型</th>
                  <th>过时</th>
                  <th>命中公告</th>
                </tr>
              </thead>
              <tbody>
                {deps.map((dep, i) => (
                  <tr key={`${dep.ecosystem}-${dep.name}-${i}`}>
                    <td className="mono tiny">{fmtMaybe(dep.ecosystem)}</td>
                    <td className="mono tiny" style={{ fontWeight: 600 }}>
                      {fmtMaybe(dep.name)}
                    </td>
                    <td className="mono tiny">{dep.versionReq ?? "—"}</td>
                    <td>
                      <span className="badge badge-plain">{KIND_LABEL[dep.kind] ?? fmtMaybe(dep.kind)}</span>
                    </td>
                    <td>
                      {dep.outdated === null || dep.outdated === undefined ? (
                        <span className="faint">—</span>
                      ) : (
                        <span className={`badge ${dep.outdated ? "badge-warn" : "badge-ok"}`}>
                          {dep.outdated ? "过时" : "最新"}
                        </span>
                      )}
                    </td>
                    <td>
                      {dep.advisory ? (
                        <span className="badge badge-err">{dep.advisory}</span>
                      ) : (
                        <span className="faint tiny">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>安全公告</h2>
          <div className="card-extra">
            <span className="badge badge-plain" title="公告数据同步时间">
              {checkedAt ? `同步于 ${fmtMaybeTime(checkedAt)}` : "从未同步"}
            </span>
          </div>
        </div>

        {advisories.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            当前没有命中的安全公告。
          </p>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {advisories.map((advisory, i) => {
              const fixed = stringList(advisory.fixedVersions);
              return (
                <article
                  key={`${advisory.id}-${i}`}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: "var(--r8)",
                    padding: "12px 14px",
                  }}
                >
                  <div className="card-head" style={{ marginBottom: 6 }}>
                    <h3 style={{ margin: 0, fontSize: 14, color: "var(--text)" }}>
                      <span className="mono">{fmtMaybe(advisory.id)}</span>
                    </h3>
                    <div className="card-extra">
                      <span className={severityClass(advisory.severity)}>
                        严重度 {advisory.severity || "未知"}
                      </span>
                      <span className={`badge ${advisory.status === "patched" ? "badge-ok" : "badge-warn"}`}>
                        {advisory.status === "patched" ? "已修复" : advisory.status === "affected" ? "受影响" : "状态未知"}
                      </span>
                      <span className="tiny faint">{fmtMaybeTime(advisory.publishedAt)}</span>
                    </div>
                  </div>
                  <p style={{ margin: "0 0 6px", fontSize: 13.5, lineHeight: 1.75 }}>
                    {fmtMaybe(advisory.summary)}
                  </p>
                  <div className="tiny faint" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                    <span>影响区间：{advisory.affectedRange ?? "—"}</span>
                    <span>
                      修复版本：{fixed.length === 0 ? "—" : fixed.join("、")}
                    </span>
                    {advisory.url ? (
                      <a className="link" href={advisory.url} target="_blank" rel="noreferrer">
                        公告原文 ↗
                      </a>
                    ) : (
                      <span>公告链接：—</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <div className="callout warn" style={{ marginBottom: 0 }}>
          <b>未检出 ≠ 无漏洞。</b>{" "}
          公告匹配依赖生态的公开数据，可能滞后或漏报；安装前仍应自行审阅依赖与锁文件。
          同步时间：<span className="mono">{fmtMaybeTime(checkedAt)}</span>
          {checkedAt === null && "（从未同步，本次结果不代表当前安全状态）"}
        </div>
      </section>
    </>
  );
}
