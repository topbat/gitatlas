"use client";

/**
 * 仓库问答面板（M3，放在深读页 overview Tab 底部）。
 *
 * - POST /api/ask（同源 BFF）→ 后端 `/v1/repos/:id/ask`；未登录也可用（公开内容）；
 * - 答案必须带「AI 生成 · 可能出错」标注；degraded 时再加「未证实 / 降级」角标；
 * - 引用按 verdict 展示，`path:line` 链到 GitHub blob（行号为 null 时显示「文件级」）；
 * - 失败显示「问答服务不可用」，不编造答案；旧接口缺 queryId / citationStats 时不崩。
 */
import { useState, type FormEvent } from "react";

import { Btn } from "@/components/ui";
import {
  ASK_QUESTION_LIMIT,
  citationHref,
  citationLabel,
  describeCitationStats,
  isDegradedCitation,
  normalizeAskResponse,
  type AskView,
} from "@/lib/ask";

const AI_LABEL = "AI 生成 · 可能出错";

function AnswerBody({ view, repoFullName }: { view: AskView; repoFullName: string }) {
  return (
    <div className="answer-card" aria-live="polite">
      <div className="answer-head">
        <span className="badge badge-infer" title="答案由模型生成，请按引用自行核对">
          {AI_LABEL}
        </span>
        {view.degraded ? (
          <span className="badge badge-warn" title="AI 网关不可用或引用校验未通过，答案未经证实">
            未证实 / 降级
          </span>
        ) : (
          <span className="badge badge-ok" title="引用路径与行号均通过校验">
            引用已核实
          </span>
        )}
        <span className="faint tiny">{describeCitationStats(view.stats)}</span>
        {view.confidence !== null && (
          <span className="badge badge-plain" title="模型自报置信度，仅供参考">
            置信度 {Math.round(view.confidence * 100)}%
          </span>
        )}
        {view.attempts !== null && view.attempts > 1 && (
          <span className="faint tiny">尝试 {view.attempts} 次</span>
        )}
      </div>

      <p style={{ whiteSpace: "pre-wrap" }}>{view.answer}</p>

      {view.citations.length > 0 ? (
        <ul className="citations" aria-label="引用">
          {view.citations.map((citation, index) => {
            const href = citationHref(repoFullName, citation);
            return (
              <li key={`${citation.path}-${index}`} style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                {href ? (
                  <a href={href} target="_blank" rel="noreferrer">
                    {citationLabel(citation)} ↗
                  </a>
                ) : (
                  <span className="mono small">{citationLabel(citation)}</span>
                )}
                {isDegradedCitation(citation) && (
                  <span className="badge badge-warn tiny" title="该引用的行号发生漂移或已被丢弃">
                    {citation.verdict === "invalid" ? "已丢弃" : "未证实"}
                  </span>
                )}
                {citation.quote && (
                  <span className="faint small" title={citation.quote}>
                    {citation.quote.length > 160 ? `${citation.quote.slice(0, 160)}…` : citation.quote}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="faint small" style={{ margin: "8px 0 0" }}>
          这条答案没有给出可核实的代码位置，请把它当作线索而不是结论。
        </p>
      )}

      {view.queryId && (
        <p className="faint tiny" style={{ marginBottom: 0, marginTop: 8 }}>
          记录号 <span className="mono">{view.queryId}</span>
        </p>
      )}
    </div>
  );
}

export function AskPanel({ repoFullName }: { repoFullName: string }) {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<AskView | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = question.trim();
    if (busy || !q) return;

    setBusy(true);
    setError(null);
    setView(null);

    let res: Response;
    try {
      res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json", Accept: "application/json" },
        cache: "no-store",
        body: JSON.stringify({ repo: repoFullName, question: q }),
      });
    } catch {
      setError("问答服务不可用：请求没有送达。请确认 apps/api 已启动后重试。");
      setBusy(false);
      return;
    }

    if (!res.ok) {
      let hint = "";
      try {
        const body = (await res.json()) as { hint?: unknown };
        if (typeof body.hint === "string") hint = body.hint;
      } catch {
        /* 非 JSON 错误体：只显示状态码 */
      }
      setError(`问答服务不可用（HTTP ${res.status}）${hint ? `：${hint}` : ""}`);
      setBusy(false);
      return;
    }

    let raw: unknown;
    try {
      raw = (await res.json()) as unknown;
    } catch {
      setError("问答服务返回了无法解析的响应，未展示任何答案。");
      setBusy(false);
      return;
    }

    const next = normalizeAskResponse(raw);
    if (!next) {
      setError("问答服务返回的结构无法识别（缺少 answer），未展示任何答案。");
      setBusy(false);
      return;
    }

    setView(next);
    setBusy(false);
  }

  return (
    <section className="card" aria-busy={busy} aria-label="仓库问答">
      <div className="card-head">
        <h2>问这个仓库</h2>
        <div className="card-extra">
          <span className="badge badge-infer" title="答案由模型生成，请按引用核对">
            {AI_LABEL}
          </span>
        </div>
      </div>

      <p className="faint small" style={{ margin: "0 0 8px" }}>
        基于已检索的代码与文档回答，并给出 <span className="mono">path:line</span> 引用。未登录也可用；
        答案不是事实，请点开引用核对。
      </p>

      <form className="ask-form" onSubmit={onSubmit}>
        <input
          type="text"
          value={question}
          onChange={(event) => {
            setQuestion(event.target.value);
            if (error) setError(null);
          }}
          placeholder="例如：推理调度入口在哪个文件？"
          aria-label="向这个仓库提问"
          maxLength={ASK_QUESTION_LIMIT}
          disabled={busy}
        />
        <Btn kind="primary" type="submit" loading={busy} disabled={busy || question.trim() === ""} aria-busy={busy}>
          {busy ? "回答中…" : "提问"}
        </Btn>
      </form>

      {error && (
        <div className="error-banner" role="alert" style={{ marginTop: 10 }}>
          {error}
        </div>
      )}

      {busy && (
        <p className="faint tiny" style={{ margin: "10px 0 0" }} aria-live="polite">
          正在检索并核对引用，可能需要十几秒…
        </p>
      )}

      {view && <AnswerBody view={view} repoFullName={repoFullName} />}
    </section>
  );
}
