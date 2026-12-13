"use client";

/**
 * 深读测验（客户端）：选答案后立即显示对错与 `file:line` 证据，不发任何请求。
 * 证据来自契约 quiz[].evidence，前端不生成新证据。
 */
import { useState } from "react";
import type { QuizQuestion } from "@gitatlas/shared";

export function Quiz({ chapterId, questions }: { chapterId: string; questions: QuizQuestion[] }) {
  const [picked, setPicked] = useState<Record<number, number>>({});

  if (questions.length === 0) return null;

  return (
    <section className="card">
      <div className="card-head">
        <h2>
          章节测验 <span className="faint tiny">· {chapterId}</span>
        </h2>
        <div className="card-extra">
          <span className="tiny faint">{questions.length} 题 · 本地判分</span>
        </div>
      </div>

      <div style={{ display: "grid", gap: 14 }}>
        {questions.map((question, qi) => {
          const choice = picked[qi];
          const answered = choice !== undefined;
          const correct = answered && choice === question.answer;
          return (
            <div key={`${chapterId}-${qi}`}>
              <p style={{ margin: "0 0 6px", fontSize: 13.5, fontWeight: 600 }}>
                {qi + 1}. {question.question}
              </p>
              <div style={{ display: "grid", gap: 6 }}>
                {(question.options ?? []).map((option, oi) => {
                  const isPicked = choice === oi;
                  const isAnswer = question.answer === oi;
                  const stateStyle = !answered
                    ? undefined
                    : isAnswer
                      ? { borderColor: "rgba(21, 128, 61, 0.5)", color: "var(--ok)" }
                      : isPicked
                        ? { borderColor: "rgba(185, 28, 28, 0.5)", color: "var(--err)" }
                        : undefined;
                  return (
                    <button
                      key={oi}
                      type="button"
                      className="btn btn-outline btn-sm"
                      aria-pressed={isPicked}
                      style={{
                        width: "100%",
                        justifyContent: "flex-start",
                        textAlign: "left",
                        whiteSpace: "normal",
                        lineHeight: 1.6,
                        opacity: answered && !isAnswer && !isPicked ? 0.6 : 1,
                        ...stateStyle,
                      }}
                      onClick={() => setPicked((prev) => ({ ...prev, [qi]: oi }))}
                    >
                      <span className="mono tiny" style={{ marginRight: 6 }}>
                        {String.fromCharCode(65 + oi)}
                      </span>
                      {option}
                    </button>
                  );
                })}
              </div>

              {answered && (
                <div className="data-note" style={{ marginTop: 6 }}>
                  <span className={`badge ${correct ? "badge-ok" : "badge-err"}`}>
                    {correct ? "答对" : "答错"}
                  </span>
                  <span>
                    证据 <span className="mono">{question.evidence || "—"}</span>
                  </span>
                  {!correct && (
                    <button
                      type="button"
                      className="link tiny"
                      style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}
                      onClick={() =>
                        setPicked((prev) => {
                          const next = { ...prev };
                          delete next[qi];
                          return next;
                        })
                      }
                    >
                      重做
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="faint tiny" style={{ marginBottom: 0 }}>
        判分只在本机完成，不记录你的答案；证据链接可在对应文件行号核实。
      </p>
    </section>
  );
}
