/**
 * 概览 Tab（Server Component）。
 * summary 为 null 时只展示仓库原始 description +「AI 摘要未生成」，不伪造摘要。
 */
import type { OverviewData, Positioning, ScoreView, TechStackItem, TabEnvelope } from "@gitatlas/shared";

import { asArray, fmtMaybeInt, fmtMaybePct, fmtMaybeTime, shortSha } from "@/lib/dossier";

import { AskPanel } from "./ask-panel";
import { ScorePanel } from "./score-panel";

const KIND_LABEL: Record<string, string> = {
  language: "语言",
  framework: "框架",
  build: "构建",
  runtime: "运行时",
  other: "其他",
};

export function OverviewTab({
  env,
  description,
  fullName,
}: {
  env: TabEnvelope<unknown>;
  description: string | null;
  fullName: string;
}) {
  const data = (env.data ?? null) as Partial<OverviewData> | null;
  const summary = data?.summary ?? null;
  const positioning = (data?.positioning ?? null) as Positioning | null;
  const techStack = asArray<TechStackItem>(data?.techStack);
  const health = (data?.health ?? null) as ScoreView | null;
  const learn = (data?.learn ?? null) as ScoreView | null;

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>AI 摘要</h2>
          <div className="card-extra">
            {summary ? (
              <>
                <span className="badge badge-infer" title="由模型根据代码与 README 生成">
                  AI 生成
                </span>
                <span className="mono tiny">commit {shortSha(summary.sourceCommit)}</span>
                <span className="tiny faint">{fmtMaybeTime(summary.generatedAt)}</span>
                <span className="tiny faint">· {summary.model}</span>
              </>
            ) : (
              <span className="badge badge-plain">AI 摘要未生成</span>
            )}
          </div>
        </div>

        {summary ? (
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.85, whiteSpace: "pre-wrap" }}>
            {summary.text}
          </p>
        ) : (
          <>
            <p style={{ margin: "0 0 8px", fontSize: 14, lineHeight: 1.85 }}>
              {description ?? "—（GitHub 未返回简介）"}
            </p>
            <p className="faint small" style={{ margin: 0 }}>
              以上是仓库原始描述，不是 AI 摘要。摘要生成后会在本卡显示，并标注
              commit 与生成时间。
            </p>
          </>
        )}
      </section>

      <div style={{ display: "grid", gap: 14, marginTop: 14 }}>
        <section className="card">
          <div className="card-head">
            <h2>定位</h2>
            <div className="card-extra">
              {positioning ? (
                <span className="badge badge-infer">AI 推断 · 需自行验证</span>
              ) : (
                <span className="badge badge-plain">未生成</span>
              )}
            </div>
          </div>

          {positioning ? (
            <>
              <p style={{ margin: "0 0 12px", fontSize: 14, lineHeight: 1.8 }}>
                {positioning.what || "—"}
              </p>
              <div style={{ display: "grid", gap: 10 }}>
                <div>
                  <h3 style={{ marginTop: 0 }}>适合谁</h3>
                  {asArray<string>(positioning.fit).length === 0 ? (
                    <p className="faint small" style={{ margin: 0 }}>
                      —
                    </p>
                  ) : (
                    <div className="chips">
                      {asArray<string>(positioning.fit).map((item) => (
                        <span key={item} className="chip" style={{ cursor: "default", color: "var(--ok)" }}>
                          {item}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <h3>不适合谁</h3>
                  {asArray<string>(positioning.notFit).length === 0 ? (
                    <p className="faint small" style={{ margin: 0 }}>
                      —
                    </p>
                  ) : (
                    <div className="chips">
                      {asArray<string>(positioning.notFit).map((item) => (
                        <span
                          key={item}
                          className="chip"
                          style={{ cursor: "default", color: "var(--amber)" }}
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <p className="faint small" style={{ margin: 0 }}>
              定位（what / fit / notFit）尚未生成。等 L1 深读任务产出后显示。
            </p>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>技术栈</h2>
            <div className="card-extra">
              <span className="tiny faint">{techStack.length} 项</span>
            </div>
          </div>
          {techStack.length === 0 ? (
            <p className="faint small" style={{ margin: 0 }}>
              技术栈识别结果为空，显示「—」而不是猜测。
            </p>
          ) : (
            <div className="chips">
              {techStack.map((item) => (
                <span
                  key={`${item.kind}-${item.name}`}
                  className="chip"
                  style={{ cursor: "default" }}
                  title={`${KIND_LABEL[item.kind] ?? item.kind} · 置信度 ${
                    item.confidence === null || item.confidence === undefined
                      ? "—"
                      : fmtMaybePct(item.confidence * 100, 0)
                  }`}
                >
                  {item.name}
                  <span className="faint tiny">{KIND_LABEL[item.kind] ?? item.kind}</span>
                </span>
              ))}
            </div>
          )}
          <p className="faint tiny" style={{ marginBottom: 0 }}>
            置信度来自静态识别；悬停可看单项置信度。共 {fmtMaybeInt(techStack.length)} 项。
          </p>
        </section>

        <div className="grid g2">
          <ScorePanel
            title="健康度"
            score={health}
            emptyHint="健康度评分尚未计算（scores.health 缺失）。8 维加权口径见方法论。"
          />
          <ScorePanel
            title="可学习性"
            score={learn}
            emptyHint="可学习性评分尚未计算（scores.learn 缺失）。7 维加权口径见方法论。"
          />
        </div>
      </div>

      {/* M3：仓库问答放在概览底部；未登录也可用，答案带 AI 标注与引用 */}
      <div style={{ marginTop: 14 }}>
        <AskPanel repoFullName={fullName} />
      </div>
    </>
  );
}
