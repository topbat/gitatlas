"use client";

import Link from "next/link";
import { useState } from "react";
import type {
  Claim,
  DeepDiveResponse,
  DiagramsListResponse,
  DocBlock,
  Evidence,
  RepoRow,
} from "@/lib/types";

/** GitHub 源码直达链接：https://github.com/{full_name}/blob/{commit}/{path}#L{n} */
function githubBlobUrl(fullName: string, commitSha: string, path: string, line?: number) {
  return `https://github.com/${fullName}/blob/${commitSha}/${path}${line ? `#L${line}` : ""}`;
}

function evidenceLabel(ev: Evidence) {
  if (!ev.lines) return ev.path;
  const [start, end] = ev.lines;
  return end !== start ? `${ev.path} #L${start}-L${end}` : `${ev.path} #L${start}`;
}

/* ================= 概览 ================= */

export function OverviewTab({ repo }: { repo: RepoRow }) {
  return (
    <section className="card">
      <h3>简介</h3>
      <p>{repo.description ?? "暂无简介。"}</p>

      <h3>Topics</h3>
      {repo.topics.length > 0 ? (
        <div className="topics">
          {repo.topics.map((t) => (
            <span key={t} className="topic">
              {t}
            </span>
          ))}
        </div>
      ) : (
        <p className="meta">暂无 topics。</p>
      )}

      <h3>仓库信息</h3>
      <dl className="kv">
        <dt>主语言</dt>
        <dd>{repo.primaryLanguage ?? "—"}</dd>
        <dt>默认分支</dt>
        <dd>{repo.defaultBranch}</dd>
        <dt>HEAD commit</dt>
        <dd className="mono">{repo.headSha ?? "—"}</dd>
        <dt>License</dt>
        <dd>{repo.licenseSpdx ?? "—"}</dd>
        <dt>Archived</dt>
        <dd>{repo.archived ? "是" : "否"}</dd>
      </dl>
    </section>
  );
}

/* ================= 深读 ================= */

export function DeepDiveTab({
  deep,
  fullName,
  live,
}: {
  deep: DeepDiveResponse;
  fullName: string;
  live: boolean;
}) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>深读报告</h2>
        <span className="meta">
          {!live && <span className="badge badge-demo">演示数据</span>} commit{" "}
          <span className="mono">{deep.report.sourceCommit.slice(0, 7)}</span> · 覆盖{" "}
          {deep.report.coverageCovered}/{deep.report.coverageTotal} · 状态 {deep.report.status}
        </span>
      </div>

      {deep.chapters.length === 0 && <p className="meta">暂无深读章节。</p>}

      {deep.chapters.map((ch) => (
        <details key={ch.chapterId} className="chapter">
          <summary>
            <strong>{ch.doc.title}</strong>
            <span className="badge badge-kind">{ch.chapterId}</span>
            <span className="badge badge-status">{ch.status}</span>
            <span className="confidence">
              置信度 {(ch.confidence * 100).toFixed(0)}% · {ch.model ?? "—"}
            </span>
          </summary>
          <div className="chapter-body">
            {ch.doc.claims.length === 0 && <p className="meta">本章暂无 claims。</p>}
            {ch.doc.claims.map((c, i) => (
              <ClaimCard key={i} claim={c} fullName={fullName} />
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}

function ClaimCard({ claim, fullName }: { claim: Claim; fullName: string }) {
  return (
    <div className="claim">
      <div className="claim-head">
        <span className="badge badge-kind">{claim.kind}</span>
        <span className={`badge ${claim.factOrInference === "fact" ? "badge-fact" : "badge-infer"}`}>
          {claim.factOrInference === "fact" ? "事实" : "推断"}
        </span>
        <span className="confidence">置信度 {(claim.confidence * 100).toFixed(0)}%</span>
      </div>
      <p>{claim.statement}</p>
      <div className="evidence">
        <span className="meta">证据链：</span>
        {claim.evidence.map((ev, i) => (
          <a
            key={i}
            href={githubBlobUrl(fullName, ev.commitSha, ev.path, ev.lines?.[0])}
            target="_blank"
            rel="noreferrer"
          >
            📎 {evidenceLabel(ev)}
          </a>
        ))}
      </div>
    </div>
  );
}

/* ================= 图表 ================= */

export function DiagramsTab({
  list,
  fullName,
  live,
}: {
  list: DiagramsListResponse;
  fullName: string;
  live: boolean;
}) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>图表中心</h2>
        <span className="meta">
          {!live && <span className="badge badge-demo">演示数据</span>} 共 {list.items.length} 张图
        </span>
      </div>

      {list.items.length === 0 && <p className="meta">该仓库暂无图 IR。</p>}

      <ul className="diagram-list">
        {list.items.map((it) => (
          <li key={`${it.diagramType}-${it.commitSha}`}>
            <Link href={`/repo/${fullName}/diagrams/${it.diagramType}`} className="btn">
              打开 {it.diagramType} →
            </Link>
            <span className="meta">
              {" "}
              commit <span className="mono">{it.commitSha.slice(0, 7)}</span> ·{" "}
              {it.hasLayout ? "含布局数据" : "自动布局"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ================= 文档（翻译视图占位，真实翻译 V1 W14 接入） ================= */

type DocView = "source" | "translation" | "bilingual";

const DOC_VIEWS: { key: DocView; label: string }[] = [
  { key: "source", label: "原文" },
  { key: "translation", label: "译文" },
  { key: "bilingual", label: "双语" },
];

export function DocsTab({ blocks, commitSha }: { blocks: DocBlock[]; commitSha: string }) {
  const [view, setView] = useState<DocView>("bilingual");
  const sha7 = commitSha.slice(0, 7);

  return (
    <section className="card">
      <div className="card-head">
        <h2>文档翻译视图</h2>
        <span className="meta">真实翻译流水线 V1 W14 接入，当前为占位文案</span>
      </div>

      <div className="doc-note">机器翻译 · deepseek-flash · commit {sha7}</div>

      <div className="doc-toolbar">
        {DOC_VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            className={`btn${view === v.key ? " btn-active" : ""}`}
            onClick={() => setView(v.key)}
          >
            {v.label}
          </button>
        ))}
      </div>

      {blocks.map((b, i) => (
        <article key={i} className="doc-block">
          <h3>{b.heading}</h3>
          {(view === "source" || view === "bilingual") && <p className="doc-src">{b.sourceText}</p>}
          {(view === "translation" || view === "bilingual") && <p className="doc-zh">{b.translatedText}</p>}
        </article>
      ))}
    </section>
  );
}
