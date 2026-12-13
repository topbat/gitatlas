/**
 * 架构 Tab（Server Component）：模块表 / 循环依赖告警 / 调用链 / 图 / 深读章节。
 * 所有列表字段缺失都显示「—」；cycles 为空不伪造「无循环」，交给 envelope notes 说明检测是否可用。
 */
import type {
  ArchData,
  ArchFlowStep,
  ArchModule,
  ChapterSummary,
  DiagramView,
  TabEnvelope,
} from "@gitatlas/shared";

import { asArray, fmtMaybe, fmtMaybeInt, fmtMaybePct, stringList } from "@/lib/dossier";

import { DiagramPreview } from "./diagram-view";

const CHAPTER_STATUS: Record<string, { cls: string; label: string }> = {
  final: { cls: "badge badge-ok", label: "定稿" },
  partial: { cls: "badge badge-warn", label: "部分" },
  stale: { cls: "badge badge-err", label: "过期" },
};

export function ArchTab({ env }: { env: TabEnvelope<unknown> }) {
  const data = (env.data ?? null) as Partial<ArchData> | null;
  const modules = asArray<ArchModule>(data?.modules);
  const cycles = asArray<string[]>(data?.cycles).filter((cycle) => Array.isArray(cycle) && cycle.length > 0);
  const flow = (data?.flow ?? null) as ArchFlowStep[] | null;
  const chapters = asArray<ChapterSummary>(data?.chapters);
  const diagrams = asArray<DiagramView>(data?.diagrams);

  return (
    <>
      {cycles.length > 0 ? (
        <div className="callout err" role="alert">
          <div className="t">检测到 {cycles.length} 组循环依赖</div>
          {cycles.map((cycle, i) => (
            <div key={i} className="mono small" style={{ marginTop: 4 }}>
              {[...cycle, cycle[0]].join(" → ")}
            </div>
          ))}
          <p className="faint tiny" style={{ margin: "6px 0 0" }}>
            循环依赖会让改动扩散、难以单测；这里只报告静态分析结果，不给出修复建议。
          </p>
        </div>
      ) : (
        <p className="faint tiny" style={{ margin: "4px 0 10px" }}>
          循环依赖：未检出（cycles 为空；若分析器不可用，envelope notes 会说明）。
        </p>
      )}

      <section className="card">
        <div className="card-head">
          <h2>模块</h2>
          <div className="card-extra">
            <span className="tiny faint">{modules.length} 个模块</span>
          </div>
        </div>

        {modules.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            模块切分结果为空（modules 缺失）。
          </p>
        ) : (
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>模块</th>
                  <th>路径</th>
                  <th>职责</th>
                  <th className="num">体量</th>
                  <th>依赖 →</th>
                </tr>
              </thead>
              <tbody>
                {modules.map((mod, i) => {
                  const deps = stringList(mod.deps);
                  return (
                    <tr key={`${mod.name}-${i}`}>
                      <td>
                        <span style={{ fontWeight: 600 }}>{fmtMaybe(mod.name)}</span>
                        {mod.entry && (
                          <span className="badge badge-signal tiny" style={{ marginLeft: 6 }}>
                            入口
                          </span>
                        )}
                      </td>
                      <td className="mono tiny">{fmtMaybe(mod.path)}</td>
                      <td style={{ maxWidth: 360 }}>{fmtMaybe(mod.responsibility)}</td>
                      <td className="num tiny">
                        {fmtMaybeInt(mod.files)} 文件
                        <br />
                        <span className="faint">
                          {mod.loc === null || mod.loc === undefined ? "—" : `${fmtMaybeInt(mod.loc)} 行`}
                        </span>
                      </td>
                      <td>
                        {deps.length === 0 ? (
                          <span className="faint">—</span>
                        ) : (
                          <span className="mono tiny">{deps.join("、")}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="faint tiny" style={{ marginBottom: 0, marginTop: 8 }}>
          文件数 / 行数来自静态统计；deps 方向为「本模块 → 依赖模块」。
        </p>
      </section>

      <div style={{ marginTop: 14 }}>
        <DiagramPreview diagrams={diagrams} />
      </div>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>调用链</h2>
          <div className="card-extra">
            {flow && flow.length > 0 ? (
              <span className="badge badge-plain">{flow.length} 步</span>
            ) : (
              <span className="badge badge-plain">未生成</span>
            )}
          </div>
        </div>

        {!flow || flow.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            请求调用链尚未生成（flow 为空）。不会用 LLM 推断补连线。
          </p>
        ) : (
          <ol className="path-steps">
            {[...flow]
              .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
              .map((step, i) => (
                <li key={`${step.order}-${step.from}-${step.to}-${i}`} className="path-step">
                  <span className="path-dot">{fmtMaybe(step.order)}</span>
                  <p className="path-title" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <span className="mono">{fmtMaybe(step.from)}</span>
                    <span className="faint">→</span>
                    <span className="mono">{fmtMaybe(step.to)}</span>
                  </p>
                  <p className="path-why" style={{ marginTop: 4 }}>
                    {fmtMaybe(step.label)}
                  </p>
                  {step.evidence && (
                    <p className="mono tiny" style={{ margin: "4px 0 0", color: "var(--blue)" }}>
                      evidence: {step.evidence}
                    </p>
                  )}
                </li>
              ))}
          </ol>
        )}
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>深读章节</h2>
          <div className="card-extra">
            <span className="tiny faint">A1–A7 · 每条结论都带证据</span>
          </div>
        </div>

        {chapters.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            章节列表为空（chapters 缺失）。
          </p>
        ) : (
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>章节</th>
                  <th>状态</th>
                  <th className="num">置信度</th>
                  <th>首条论断</th>
                </tr>
              </thead>
              <tbody>
                {chapters.map((chapter) => {
                  const status = CHAPTER_STATUS[chapter.status] ?? {
                    cls: "badge badge-plain",
                    label: fmtMaybe(chapter.status),
                  };
                  return (
                    <tr key={chapter.id}>
                      <td>
                        <span className="mono" style={{ fontWeight: 700 }}>
                          {chapter.id}
                        </span>{" "}
                        {fmtMaybe(chapter.title)}
                      </td>
                      <td>
                        <span className={status.cls}>{status.label}</span>
                      </td>
                      <td className="num tiny">
                        {chapter.confidence === null || chapter.confidence === undefined
                          ? "—"
                          : fmtMaybePct(chapter.confidence * 100, 0)}
                      </td>
                      <td style={{ maxWidth: 460 }}>
                        {chapter.summary ?? <span className="faint">—（无 fact 断言）</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
