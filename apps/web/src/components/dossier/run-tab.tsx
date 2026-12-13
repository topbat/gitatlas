/**
 * 运行 Tab（Server Component）：评级大卡 + 步骤（命令可复制）+ 环境变量 / 外部服务 + 验证状态。
 * 命令复制复用 ui.tsx 的 CopyButton（客户端边界只在一个按钮上）。
 */
import type { RunData, RunStep, RunVerify, TabEnvelope } from "@gitatlas/shared";

import { CopyButton } from "@/components/ui";
import { asArray, fmtMaybe, fmtMaybePct, fmtMaybeTime } from "@/lib/dossier";

const RATING_COLOR: Record<string, string> = {
  A: "var(--ok)",
  B: "var(--blue)",
  C: "var(--amber)",
  D: "var(--err)",
};

const BASIS_LABEL: Record<string, string> = {
  static: "静态识别",
  verified: "沙箱验证",
};

const VERIFY_META: Record<string, { cls: string; label: string }> = {
  pass: { cls: "badge badge-ok", label: "通过" },
  fail: { cls: "badge badge-err", label: "失败" },
  timeout: { cls: "badge badge-warn", label: "超时" },
  unverified: { cls: "badge badge-plain", label: "未验证" },
};

function Command({ cmd }: { cmd: string | null }) {
  if (!cmd) return <span className="faint">—</span>;
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
      <pre
        className="mono"
        style={{
          margin: 0,
          padding: "8px 12px",
          background: "var(--surface2)",
          border: "1px solid var(--line)",
          borderRadius: "var(--r8)",
          overflowX: "auto",
          maxWidth: "100%",
          fontSize: 12.5,
          flex: "1 1 320px",
        }}
      >
        {cmd}
      </pre>
      <CopyButton text={cmd} label="复制" />
    </div>
  );
}

function VerifyCard({ verify }: { verify: RunVerify | null }) {
  if (!verify) {
    return (
      <section className="card">
        <div className="card-head">
          <h2>验证状态</h2>
          <div className="card-extra">
            <span className="badge badge-plain">未验证</span>
          </div>
        </div>
        <p className="faint small" style={{ margin: 0 }}>
          没有沙箱验证记录。未验证 ≠ 不可运行，也 ≠ 可运行。
        </p>
      </section>
    );
  }
  const meta = VERIFY_META[verify.status] ?? { cls: "badge badge-plain", label: fmtMaybe(verify.status) };
  return (
    <section className="card">
      <div className="card-head">
        <h2>验证状态</h2>
        <div className="card-extra">
          <span className={meta.cls}>{meta.label}</span>
          <span className="tiny faint">验证于 {fmtMaybeTime(verify.verifiedAt)}</span>
        </div>
      </div>
      <div style={{ display: "grid", gap: 8 }}>
        <div>
          <div className="faint tiny">验证命令</div>
          <Command cmd={verify.cmd} />
        </div>
        <div>
          <div className="faint tiny">结果</div>
          <pre
            className="mono"
            style={{
              margin: 0,
              padding: "8px 12px",
              background: "var(--surface2)",
              border: "1px solid var(--line)",
              borderRadius: "var(--r8)",
              overflowX: "auto",
              whiteSpace: "pre-wrap",
              fontSize: 12,
              maxHeight: 220,
            }}
          >
            {verify.result ?? "—"}
          </pre>
        </div>
      </div>
    </section>
  );
}

export function RunTab({ env }: { env: TabEnvelope<unknown> }) {
  const data = (env.data ?? null) as Partial<RunData> | null;
  const rating = data?.rating ?? null;
  const basis = data?.ratingBasis ?? null;
  const failReasons = asArray<string>(data?.failReasons).filter((reason) => typeof reason === "string");
  const steps = asArray<RunStep>(data?.steps);
  const envVars = asArray<RunData["env"][number]>(data?.env);
  const services = asArray<RunData["services"][number]>(data?.services);
  const verify = (data?.verify ?? null) as RunVerify | null;
  const confidence = data?.confidence ?? null;

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>可运行度</h2>
          <div className="card-extra">
            {basis ? (
              <span className="badge badge-info" title="评级依据">
                依据：{BASIS_LABEL[basis] ?? basis}
              </span>
            ) : (
              <span className="badge badge-plain">依据未知</span>
            )}
            <span className="badge badge-plain" title="运行方案识别置信度">
              置信度 {confidence === null || confidence === undefined ? "—" : fmtMaybePct(confidence * 100, 0)}
            </span>
          </div>
        </div>

        <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ minWidth: 132 }}>
            <div className="faint small">runbookRating</div>
            <div
              style={{
                fontSize: 54,
                fontWeight: 800,
                lineHeight: 1.05,
                color: rating ? RATING_COLOR[rating] : "var(--faint)",
                letterSpacing: "-2px",
              }}
              aria-label={rating ? `可运行度 ${rating}` : "可运行度未评估"}
            >
              {rating ?? "—"}
            </div>
            <div className="tiny faint">
              {rating ? "A 一键跑 · B 需配置 · C 部分验证 · D 不可运行" : "评级未生成：未评估"}
            </div>
          </div>

          <div style={{ flex: 1, minWidth: 260 }}>
            <h3 style={{ marginTop: 0 }}>阻断 / 扣分原因</h3>
            {failReasons.length === 0 ? (
              <p className="faint small" style={{ margin: 0 }}>
                未记录 failReasons。这不代表一定可运行，只代表没有已知阻断项。
              </p>
            ) : (
              <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
                {failReasons.map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>运行步骤</h2>
          <div className="card-extra">
            <span className="tiny faint">{steps.length} 步</span>
          </div>
        </div>

        {steps.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            没有可执行的运行步骤（steps 为空）。
          </p>
        ) : (
          <ol className="path-steps">
            {[...steps]
              .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
              .map((step, i) => (
                <li key={`${step.order}-${step.title}-${i}`} className="path-step">
                  <span className="path-dot">{fmtMaybe(step.order)}</span>
                  <p className="path-title">{fmtMaybe(step.title)}</p>
                  <div style={{ marginTop: 8 }}>
                    <Command cmd={step.cmd} />
                  </div>
                  {step.note && <p className="path-why">{step.note}</p>}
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

      <div className="grid g2" style={{ marginTop: 14 }}>
        <section className="card">
          <div className="card-head">
            <h2>环境变量</h2>
            <div className="card-extra">
              <span className="tiny faint">{envVars.length} 项</span>
            </div>
          </div>
          {envVars.length === 0 ? (
            <p className="faint small" style={{ margin: 0 }}>
              未识别到环境变量。
            </p>
          ) : (
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>变量</th>
                    <th>示例</th>
                    <th>必填</th>
                    <th>证据</th>
                  </tr>
                </thead>
                <tbody>
                  {envVars.map((item, i) => (
                    <tr key={`${item.key}-${i}`}>
                      <td className="mono tiny">{fmtMaybe(item.key)}</td>
                      <td className="mono tiny">{item.example ?? "—"}</td>
                      <td>
                        <span className={`badge ${item.required ? "badge-warn" : "badge-plain"}`}>
                          {item.required ? "必填" : "可选"}
                        </span>
                      </td>
                      <td className="mono tiny">{item.evidence ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>外部服务</h2>
            <div className="card-extra">
              <span className="tiny faint">{services.length} 项</span>
            </div>
          </div>
          {services.length === 0 ? (
            <p className="faint small" style={{ margin: 0 }}>
              未识别到外部服务依赖。
            </p>
          ) : (
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>服务</th>
                    <th>镜像</th>
                    <th>端口</th>
                    <th>必填</th>
                  </tr>
                </thead>
                <tbody>
                  {services.map((item, i) => (
                    <tr key={`${item.name}-${i}`}>
                      <td style={{ fontWeight: 600 }}>{fmtMaybe(item.name)}</td>
                      <td className="mono tiny">{item.image ?? "—"}</td>
                      <td className="mono tiny">{item.port ?? "—"}</td>
                      <td>
                        <span className={`badge ${item.required ? "badge-warn" : "badge-plain"}`}>
                          {item.required ? "必需" : "可选"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <div style={{ marginTop: 14 }}>
        <VerifyCard verify={verify} />
      </div>
    </>
  );
}
