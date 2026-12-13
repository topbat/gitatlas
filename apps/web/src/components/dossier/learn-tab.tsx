/**
 * 学习 Tab（Server Component）：关键文件 / 阅读顺序 / 测验。
 * 测验是唯一的客户端交互（Quiz），只做本地判分。
 */
import type { KeyFile, LearnData, QuizQuestion, TabEnvelope } from "@gitatlas/shared";

import { asArray, fmtMaybe } from "@/lib/dossier";

import { Quiz } from "./quiz";

const ROLE: Record<string, { label: string; cls: string }> = {
  entry: { label: "入口", cls: "badge badge-signal" },
  core: { label: "核心", cls: "badge badge-info" },
  config: { label: "配置", cls: "badge badge-plain" },
  test: { label: "测试", cls: "badge badge-plain" },
  doc: { label: "文档", cls: "badge badge-plain" },
};

function pagerankText(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "—" : value.toFixed(4);
}

export function LearnTab({ env }: { env: TabEnvelope<unknown> }) {
  const data = (env.data ?? null) as Partial<LearnData> | null;
  const keyFiles = [...asArray<KeyFile>(data?.keyFiles)].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  );
  const readingOrder = asArray<string>(data?.readingOrder).filter(
    (path) => typeof path === "string" && path.trim() !== "",
  );
  const quiz = asArray<LearnData["quiz"][number]>(data?.quiz);

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>关键文件</h2>
          <div className="card-extra">
            <span className="tiny faint">{keyFiles.length} 个</span>
          </div>
        </div>

        {keyFiles.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            关键文件列表为空（keyFiles 缺失）。
          </p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {keyFiles.map((file, i) => {
              const role = ROLE[file.role] ?? { label: fmtMaybe(file.role), cls: "badge badge-plain" };
              return (
                <div
                  key={`${file.path}-${i}`}
                  style={{
                    display: "flex",
                    gap: 12,
                    alignItems: "flex-start",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--r8)",
                    padding: "10px 12px",
                  }}
                >
                  <span className="path-dot" style={{ position: "static", flex: "none" }}>
                    {fmtMaybe(file.order)}
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <span className="mono" style={{ fontWeight: 600, wordBreak: "break-all" }}>
                        {fmtMaybe(file.path)}
                      </span>
                      <span className={role.cls}>{role.label}</span>
                      <span className="badge badge-plain tiny" title="PageRank（0–1）">
                        pagerank {pagerankText(file.pagerank)}
                      </span>
                    </div>
                    <p className="small" style={{ margin: "4px 0 0", color: "var(--muted)" }}>
                      {file.reason ?? "—（无推荐理由）"}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>阅读顺序</h2>
          <div className="card-extra">
            <span className="tiny faint">按依赖与 import 关系排序</span>
          </div>
        </div>

        {readingOrder.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            阅读顺序为空（readingOrder 缺失）。
          </p>
        ) : (
          <ol className="path-steps">
            {readingOrder.map((path, i) => (
              <li key={`${path}-${i}`} className="path-step" style={{ paddingBottom: 14 }}>
                <span className="path-dot">{i + 1}</span>
                <p className="mono" style={{ margin: 0, paddingTop: 8, wordBreak: "break-all" }}>
                  {path}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <div style={{ marginTop: 14, display: "grid", gap: 14 }}>
        {quiz.length === 0 ? (
          <section className="card">
            <div className="card-head">
              <h2>测验</h2>
              <div className="card-extra">
                <span className="badge badge-plain">未生成</span>
              </div>
            </div>
            <p className="faint small" style={{ margin: 0 }}>
              该仓库还没有章节测验（quiz 为空）。
            </p>
          </section>
        ) : (
          quiz.map((chapter) => (
            <Quiz
              key={chapter.chapterId}
              chapterId={chapter.chapterId}
              questions={asArray<QuizQuestion>(chapter.questions)}
            />
          ))
        )}
      </div>
    </>
  );
}
