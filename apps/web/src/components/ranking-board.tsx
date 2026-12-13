"use client";

/**
 * 榜单表格（客户端）：整行链接 + 「为什么上榜」可展开因子行。
 * 数据由榜单页服务端按 URL 筛选后传入；这里只负责交互与渲染。
 */
import { Fragment, useState } from "react";
import Link from "next/link";
import { fmtInt, fmtRatio, fmtSigned } from "@/lib/format";
import type { RankingItem } from "@/lib/ranking";
import { ConfBadge, HealthBadge, LearnBadge, RunBadge } from "./metrics";
import { Sparkline } from "./sparkline";

function splitName(fullName: string): { owner: string; name: string } {
  const idx = fullName.indexOf("/");
  if (idx < 0) return { owner: "", name: fullName };
  return { owner: fullName.slice(0, idx), name: fullName.slice(idx + 1) };
}

export function RankingBoardTable({
  items,
  entryRule,
}: {
  items: RankingItem[];
  entryRule: string;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});

  function toggle(fullName: string) {
    setOpen((s) => ({ ...s, [fullName]: !s[fullName] }));
  }

  return (
    <div className="table-scroll">
      <table className="data">
        <thead>
          <tr>
            <th>#</th>
            <th>仓库</th>
            <th>语言</th>
            <th className="num">Stars</th>
            <th>趋势</th>
            <th className="num">7 日</th>
            <th>健康 · 可学</th>
            <th>运行</th>
            <th>可信度</th>
            <th>为什么上榜</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const { owner, name } = splitName(item.fullName);
            const isOpen = !!open[item.fullName];
            const rowId = `why-${item.repoId}-${i}`;
            const stars = item.series.map((p) => p.stars);
            return (
              <Fragment key={`${item.fullName}-${item.repoId}`}>
                <tr className="click">
                  <td className="rank num">{i + 1}</td>
                  <td>
                    <Link href={`/repo/${item.fullName}`} className="repo">
                      {owner}
                      <span className="owner">/</span>
                      {name}
                    </Link>{" "}
                    {item.archived && <span className="badge badge-warn">已归档</span>}
                    <div className="table-desc" title={item.description ?? undefined}>
                      {item.description ?? "暂无描述"}
                    </div>
                  </td>
                  <td className="small">{item.primaryLanguage ?? "—"}</td>
                  <td className="num teal" style={{ fontWeight: 700 }}>
                    {fmtInt(item.stars)}
                  </td>
                  <td>
                    <Sparkline values={stars} label={`${item.fullName} 的 star 走势`} />
                  </td>
                  <td className="num">
                    <div className={item.starsDelta7d !== null && item.starsDelta7d < 0 ? "delta-down" : "delta-up"}>
                      {fmtSigned(item.starsDelta7d)}
                    </div>
                    <div className="faint tiny">{fmtRatio(item.growth7d)}</div>
                  </td>
                  <td>
                    <span className="badge-row">
                      <HealthBadge value={item.healthScore} />
                      <LearnBadge value={item.learnScore} />
                    </span>
                  </td>
                  <td>
                    <RunBadge grade={item.runGrade} />
                  </td>
                  <td>
                    <ConfBadge value={item.confidence} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="why-toggle"
                      aria-expanded={isOpen}
                      aria-controls={rowId}
                      onClick={() => toggle(item.fullName)}
                    >
                      {isOpen ? "收起因子 ▴" : "为什么上榜 ▾"}
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="whyrow" id={rowId}>
                    <td colSpan={10}>
                      <div className="why-panel">
                        {item.why.length > 0 ? (
                          item.why.slice(0, 2).map((f) => (
                            <div className="why-factor" key={f.key}>
                              <div className="fk">{f.label}</div>
                              <div className="fv">{f.value}</div>
                              <div
                                className={`bar${f.percentile >= 95 ? "" : " amber"}`}
                                style={{ marginTop: 6 }}
                                role="img"
                                aria-label={`同类百分位 P${Math.round(f.percentile)}`}
                              >
                                <i style={{ width: `${Math.max(0, Math.min(100, f.percentile))}%` }} />
                              </div>
                              <div className="faint tiny" style={{ marginTop: 3 }}>
                                同类百分位 P{Math.round(f.percentile)}
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="why-factor faint">
                            后端尚未返回该仓库的因子明细；排名分仍按 rank/v1 计算，这里不补造解释。
                          </div>
                        )}
                        <div className="why-formula">
                          进入榜单条件：{entryRule} · 因子定义与权重见{" "}
                          <Link href="/methodology" className="link">
                            口径说明
                          </Link>{" "}
                          · 可信度{" "}
                          <span className="mono">
                            C = {item.confidence === null ? "—" : item.confidence.toFixed(2)}
                          </span>{" "}
                          （数据完整度 × 来源一致性 × 防刷信号）
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
