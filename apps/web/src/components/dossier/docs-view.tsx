"use client";

/**
 * 文档三态切换（原文 / 译文 / 双语）。纯客户端状态，不发请求。
 * 代码块用 `<pre>` 原样输出；文本不经过 HTML 渲染，避免把 README 当 HTML 执行。
 */
import { useState } from "react";
import type { DocBlockView, DocsData } from "@gitatlas/shared";

import { splitDocSegments, type DocsMode, type DocsModeAvailability } from "@/lib/dossier";

const MODES: Array<{ key: DocsMode; label: string }> = [
  { key: "source", label: "原文" },
  { key: "translated", label: "译文" },
  { key: "bilingual", label: "双语" },
];

function Segments({ text }: { text: string }) {
  const segments = splitDocSegments(text);
  return (
    <>
      {segments.map((seg, i) =>
        seg.kind === "code" ? (
          <pre
            key={i}
            className="mono"
            style={{
              margin: "8px 0",
              padding: "10px 12px",
              background: "var(--surface2)",
              border: "1px solid var(--line)",
              borderRadius: "var(--r8)",
              overflowX: "auto",
              fontSize: 12.5,
              lineHeight: 1.6,
            }}
          >
            {seg.text}
          </pre>
        ) : (
          <div
            key={i}
            style={{ whiteSpace: "pre-wrap", fontSize: 13.5, lineHeight: 1.85 }}
          >
            {seg.text}
          </div>
        ),
      )}
    </>
  );
}

function Block({ block }: { block: DocBlockView }) {
  return (
    <article style={{ padding: "12px 0", borderBottom: "1px solid var(--line)" }}>
      {block.heading && (
        <h3 style={{ margin: "0 0 4px", fontSize: 14, color: "var(--text)" }}>{block.heading}</h3>
      )}
      <Segments text={block.sourceText ?? ""} />
    </article>
  );
}

function TranslatedBlock({ block }: { block: DocBlockView }) {
  const translated = typeof block.translated === "string" ? block.translated : "";
  if (translated.trim() === "") {
    return (
      <div style={{ padding: "12px 0", borderBottom: "1px solid var(--line)" }}>
        {block.heading && (
          <h3 style={{ margin: "0 0 4px", fontSize: 14, color: "var(--text)" }}>{block.heading}</h3>
        )}
        <p className="faint tiny" style={{ margin: "0 0 4px" }}>
          该块未翻译，显示原文
        </p>
        <Segments text={block.sourceText ?? ""} />
      </div>
    );
  }
  return (
    <article style={{ padding: "12px 0", borderBottom: "1px solid var(--line)" }}>
      {block.heading && (
        <h3 style={{ margin: "0 0 4px", fontSize: 14, color: "var(--text)" }}>{block.heading}</h3>
      )}
      <Segments text={translated} />
    </article>
  );
}

export function DocsView({
  docs,
  availability,
}: {
  docs: DocsData;
  availability: DocsModeAvailability;
}) {
  const [mode, setMode] = useState<DocsMode>("source");
  const blocks = Array.isArray(docs.blocks) ? docs.blocks : [];

  const ratio = docs.translatedRatio;
  const ratioPct =
    ratio === null || ratio === undefined
      ? "—"
      : `${(ratio <= 1 ? ratio * 100 : ratio).toFixed(0)}%`;

  return (
    <section className="card">
      <div className="card-head">
        <h2>README 文档</h2>
        <div className="card-extra">
          <span className="mono tiny">{docs.path || "—"}</span>
          <span className="mono tiny">commit {(docs.commitSha || "").slice(0, 7) || "—"}</span>
          <span className="badge badge-plain" title="已翻译块占比">
            译出 {ratioPct}
          </span>
        </div>
      </div>

      <div className="toolbar" style={{ marginTop: 0 }}>
        <div className="chips" role="group" aria-label="文档显示模式">
          {MODES.map((item) => {
            const enabled = availability[item.key];
            const active = mode === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`chip${active ? " chip-active" : ""}`}
                aria-pressed={active}
                disabled={!enabled}
                title={enabled ? undefined : (availability.reason ?? "该模式不可用")}
                style={enabled ? undefined : { cursor: "not-allowed", opacity: 0.55 }}
                onClick={() => enabled && setMode(item.key)}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        {!availability.translated && (
          <span className="badge badge-plain" title="M2 未接入翻译服务">
            {availability.reason}
          </span>
        )}
      </div>

      {blocks.length === 0 ? (
        <p className="faint small" style={{ margin: 0 }}>
          文档块为空（blocks 缺失）。
        </p>
      ) : mode === "bilingual" ? (
        <div className="grid g2">
          <div>
            <h3 style={{ marginTop: 0 }}>原文</h3>
            {blocks.map((block, bi) => (
              <Block key={`${block.index}-${bi}`} block={block} />
            ))}
          </div>
          <div>
            <h3 style={{ marginTop: 0 }}>中文译文</h3>
            {blocks.map((block, bi) => (
              <TranslatedBlock key={`${block.index}-${bi}`} block={block} />
            ))}
          </div>
        </div>
      ) : mode === "translated" ? (
        <div>
          {blocks.map((block, bi) => (
            <TranslatedBlock key={`${block.index}-${bi}`} block={block} />
          ))}
        </div>
      ) : (
        <div>
          {blocks.map((block, bi) => (
            <Block key={`${block.index}-${bi}`} block={block} />
          ))}
        </div>
      )}

      <div className="data-note">
        <span>共 {blocks.length} 块</span>
        {docs.note && <span>· {docs.note}</span>}
        <span>· 代码块原样渲染，不执行 HTML</span>
      </div>
    </section>
  );
}
