"use client";

/**
 * 仓库详情页各 Tab：概览 / 深读 / 图表 / 文档 / 问答（新）/ 学习路径（新）/ 笔记（新）。
 * 全部区块遵循三态：Skeleton → 数据（或演示数据+徽章）/ EmptyState / ErrorBanner。
 */
import { useEffect, useState } from "react";
import type {
  AskResponse,
  Claim,
  DeepDiveResponse,
  DiagramsListResponse,
  DocBlock,
  NoteItem,
  PathStep,
  RepoRow,
  TranslatorDocResponse,
} from "@/lib/types";
import { apiSend, readLocalJson, useApi, writeLocalJson } from "@/lib/api";
import { demoAsk, demoPathSteps } from "@/lib/demo-data";
import { TRANSLATOR_BASE, translateDoc } from "@/lib/services";
import {
  Badge,
  Btn,
  Card,
  ConfidenceBadge,
  DemoBadge,
  EmptyState,
  FactBadge,
  Skeleton,
  SkeletonBlock,
  toast,
} from "./ui";

/** GitHub 源码直达链接：https://github.com/{full_name}/blob/{ref}/{path}#L{n} */
function githubBlobUrl(fullName: string, ref: string, path: string, line?: number) {
  return `https://github.com/${fullName}/blob/${ref}/${path}${line ? `#L${line}` : ""}`;
}

function evidenceLabel(ev: { path: string; lines?: [number, number] }) {
  if (!ev.lines) return ev.path;
  const [start, end] = ev.lines;
  return end !== start ? `${ev.path} #L${start}-L${end}` : `${ev.path} #L${start}`;
}

/* ================= 概览 ================= */

export function OverviewTab({ repo }: { repo: RepoRow }) {
  return (
    <Card title="简介">
      <p style={{ margin: "4px 0 8px" }}>{repo.description ?? "暂无简介。"}</p>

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
        <dt>最近推送</dt>
        <dd>{repo.pushedAt ? repo.pushedAt.slice(0, 16).replace("T", " ") : "—"}</dd>
        <dt>Archived</dt>
        <dd>{repo.archived ? "是（已归档，慎用于新项目）" : "否"}</dd>
      </dl>
    </Card>
  );
}

/* ================= 深读 ================= */

export function DeepDiveTab({
  deep,
  fullName,
  live,
  settled,
}: {
  deep: DeepDiveResponse;
  fullName: string;
  live: boolean;
  settled: boolean;
}) {
  if (!settled) return <SkeletonBlock rows={5} />;
  return (
    <Card
      title="深读报告"
      extra={
        <>
          {!live && <DemoBadge />} commit <span className="mono">{deep.report.sourceCommit.slice(0, 7)}</span> · 覆盖{" "}
          {deep.report.coverageCovered}/{deep.report.coverageTotal} · 状态 {deep.report.status}
        </>
      }
    >
      {deep.chapters.length === 0 ? (
        <EmptyState
          icon="◇"
          title="暂无深读章节"
          hint="深读报告由 analyze 流水线生成；后端就绪并运行 pnpm analyze 后，这里会列出带证据链的章节。"
        />
      ) : (
        deep.chapters.map((ch) => (
          <details key={ch.chapterId} className="chapter">
            <summary>
              <strong>{ch.doc.title}</strong>
              <Badge tone="signal">{ch.chapterId}</Badge>
              <Badge>{ch.status}</Badge>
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
        ))
      )}
    </Card>
  );
}

function ClaimCard({ claim, fullName }: { claim: Claim; fullName: string }) {
  return (
    <div className="claim">
      <div className="claim-head">
        <Badge tone="signal">{claim.kind}</Badge>
        <FactBadge fact={claim.factOrInference === "fact"} />
        <span className="confidence">置信度 {(claim.confidence * 100).toFixed(0)}%</span>
      </div>
      <p>{claim.statement}</p>
      <div className="evidence">
        <span className="meta">证据链（点击在 GitHub 核对）：</span>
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
  settled,
}: {
  list: DiagramsListResponse;
  fullName: string;
  live: boolean;
  settled: boolean;
}) {
  if (!settled) return <SkeletonBlock rows={3} />;
  return (
    <Card title="图表中心" extra={!live ? <DemoBadge /> : <>共 {list.items.length} 张图</>}>
      {list.items.length === 0 ? (
        <EmptyState
          icon="▦"
          title="该仓库暂无图 IR"
          hint="运行 pnpm analyze 生成图 IR（module_dep / c4 等类型）后，这里会列出可交互的图。"
        />
      ) : (
        <ul className="diagram-list">
          {list.items.map((it) => (
            <li key={`${it.diagramType}-${it.commitSha}`}>
              <a href={`/repo/${fullName}/diagrams/${it.diagramType}`} className="btn btn-outline btn-sm">
                打开 {it.diagramType} →
              </a>
              <span className="meta">
                commit <span className="mono">{it.commitSha.slice(0, 7)}</span> ·{" "}
                {it.hasLayout ? "含布局数据" : "自动布局"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ================= 问答（POST /v1/repos/:id/ask） ================= */

export function AskTab({ repoId, fullName, headSha }: { repoId: number; fullName: string; headSha: string | null }) {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ data: AskResponse; live: boolean } | null>(null);

  async function ask() {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    try {
      const r = await apiSend<AskResponse>(
        `/v1/repos/${repoId}/ask`,
        { question: q },
        demoAsk(q, fullName),
      );
      setResult(r);
    } finally {
      setBusy(false);
    }
  }

  const ref = headSha ?? "main";

  return (
    <Card title="向这个仓库提问">
      <p className="page-sub" style={{ marginTop: 0 }}>
        回答附源码引用（file:line）与置信度；引用可直接点开 GitHub 核对，不给证据的回答会明确标注。
      </p>

      <div className="ask-form">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") ask();
          }}
          placeholder="例如：请求从入口到执行核心经过哪些层？"
          aria-label="问题"
        />
        <Btn kind="primary" loading={busy} onClick={ask}>
          {busy ? "提问中…" : "提问"}
        </Btn>
      </div>

      {result && (
        <div className="answer-card">
          <div className="answer-head">
            <ConfidenceBadge confidence={result.data.confidence} />
            {!result.live && <DemoBadge />}
          </div>
          {!result.live && (
            <p className="meta" style={{ margin: "0 0 8px" }}>
              问答服务未连接：以下为内置演示答案，仅用于界面预览，不作为结论使用。
            </p>
          )}
          <p>{result.data.answer}</p>
          {result.data.citations?.length > 0 && (
            <>
              <h3>引用（点击核对源码）</h3>
              <ul className="citations">
                {result.data.citations.map((c, i) => (
                  <li key={i}>
                    <a href={githubBlobUrl(fullName, ref, c.path, c.lines?.[0])} target="_blank" rel="noreferrer">
                      📎 {evidenceLabel(c)}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

/* ================= 学习路径（GET /v1/repos/:id/path） ================= */

export function PathTab({ repoId, fullName, headSha }: { repoId: number; fullName: string; headSha: string | null }) {
  // 演示兜底：vllm 有内置路径步骤；未收录仓库返回 [] → EmptyState 引导先跑 analyze
  const { data: steps, live, settled } = useApi<PathStep[]>(
    `/v1/repos/${repoId}/path`,
    demoPathSteps(fullName),
  );
  const ref = headSha ?? "main";
  const sorted = [...steps].sort((a, b) => a.order - b.order);

  if (!settled) return <SkeletonBlock rows={4} />;

  if (sorted.length === 0) {
    return (
      <Card title="学习路径">
        <EmptyState
          icon="⤿"
          title="这个仓库还没有学习路径"
          hint={
            <>
              学习路径由 analyze 流水线生成。先在后端运行 <span className="mono">pnpm analyze</span>，
              再回到本页刷新即可看到分步阅读路线。
            </>
          }
        />
      </Card>
    );
  }

  return (
    <Card
      title="学习路径"
      extra={
        <>
          {!live && <DemoBadge />} {sorted.length} 步 · 按依赖顺序排列
        </>
      }
    >
      <ol className="path-steps">
        {sorted.map((s) => (
          <li key={s.order} className="path-step">
            <span className="path-dot" aria-hidden="true">
              {s.order}
            </span>
            <p className="path-title">{s.title}</p>
            <p className="path-why">{s.why}</p>
            <div className="path-file">
              <a href={githubBlobUrl(fullName, ref, s.path)} target="_blank" rel="noreferrer" className="mono">
                {s.path} ↗
              </a>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/* ================= 笔记（GET/POST /v1/repos/:id/notes） ================= */

const notesKey = (fullName: string) => `gitatlas:notes:${fullName}`;

type LocalNote = { id: number; body: string; createdAt: string };

export function NotesTab({ repoId, fullName }: { repoId: number; fullName: string }) {
  const { data: serverNotes, live, settled, retry } = useApi<NoteItem[]>(`/v1/repos/${repoId}/notes`, []);
  const [local, setLocal] = useState<LocalNote[]>([]);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  // 降级模式下合并本地保存的笔记
  useEffect(() => {
    setLocal(readLocalJson<LocalNote[]>(notesKey(fullName), []));
  }, [fullName]);

  const allNotes: LocalNote[] = live ? serverNotes : [...local, ...serverNotes];

  async function add() {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      const r = await apiSend<{ id: number }>(
        `/v1/repos/${repoId}/notes`,
        { body: text },
        { id: 0 },
      );
      if (r.live) {
        retry();
        toast("笔记已保存到服务端");
      } else {
        const note: LocalNote = { id: Date.now(), body: text, createdAt: new Date().toISOString() };
        const next = [note, ...local];
        setLocal(next);
        writeLocalJson(notesKey(fullName), next);
        toast("笔记服务未连接：已保存在本地浏览器", "warn");
      }
      setBody("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="阅读笔记"
      extra={
        <>
          {!live && <DemoBadge />} {allNotes.length} 条
        </>
      }
    >
      <div className="ask-form">
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
          placeholder="记下你验证过的结论，例如「EngineCore 的消息边界在 core.py:10」"
          aria-label="新笔记"
        />
        <Btn kind="primary" loading={busy} onClick={add}>
          {busy ? "保存中…" : "保存笔记"}
        </Btn>
      </div>

      {!settled ? (
        <div style={{ marginTop: 12 }}>
          <Skeleton h={14} w="70%" />
        </div>
      ) : allNotes.length === 0 ? (
        <EmptyState
          icon="✎"
          title="还没有笔记"
          hint="读源码时随手记一条；后端在线会同步到服务端，离线则保存在本地浏览器。"
        />
      ) : (
        <div style={{ marginTop: 8 }}>
          {allNotes.map((n) => (
            <div key={n.id} className="note-item">
              <p className="note-body">{n.body}</p>
              <div className="note-time">{n.createdAt.slice(0, 16).replace("T", " ")}</div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ================= 文档（真实翻译：services/translator POST /v1/translate/doc） ================= */

type DocView = "source" | "translation" | "bilingual";

const DOC_VIEWS: { key: DocView; label: string }[] = [
  { key: "source", label: "原文" },
  { key: "translation", label: "译文" },
  { key: "bilingual", label: "双语" },
];

/** 默认样例：含代码块 + 行内 code + 链接（覆盖 translator 红线校验三要素） */
const DOC_DEFAULT_MARKDOWN = [
  "# Atlas Sample",
  "",
  "A tiny library that wires the **plugin registry** to the runtime.",
  "",
  "## Installation",
  "",
  "Install with `pnpm add atlas-sample`. Node.js 20+ is required.",
  "",
  "```bash",
  "atlas-sample init --dir ./demo",
  "atlas-sample serve --port 3000",
  "```",
  "",
  "The [plugin registry](https://example.com/docs) discovers plugins lazily;",
  "see the [guide](https://example.com/guide) for details.",
  "",
].join("\n");

/** 标注条模型名：响应里没有任何模型名时兜底 */
const FALLBACK_MODEL = "deepseek-flash";

export function DocsTab({ blocks, commitSha }: { blocks: DocBlock[]; commitSha: string }) {
  const [view, setView] = useState<DocView>("bilingual");
  const [markdown, setMarkdown] = useState(DOC_DEFAULT_MARKDOWN);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TranslatorDocResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sha7 = commitSha.slice(0, 7);

  async function handleTranslate() {
    setBusy(true);
    setError(null);
    try {
      setResult(await translateDoc(markdown));
    } catch {
      // 服务不在/网络失败：清空结果回到占位模式，横幅给出服务地址
      setResult(null);
      setError(`翻译服务不可用（${TRANSLATOR_BASE}）`);
    } finally {
      setBusy(false);
    }
  }

  // 双语对照：blocks.sourceText 与 translations.text 按 blockHash 成对（增量/重试下顺序仍可靠）
  const translationByHash = new Map(
    (result?.translations ?? []).map((t) => [t.blockHash, t] as const),
  );
  const pairs = (result?.blocks ?? []).map((b) => ({
    block: b,
    tr: translationByHash.get(b.blockHash),
  }));
  const translations = result?.translations ?? [];
  // 标注条模型名：优先取真实翻译调用的模型（identity 为纯代码块的透传哨兵）
  const model =
    translations.find((t) => t.model !== "identity")?.model ??
    translations[0]?.model ??
    FALLBACK_MODEL;
  const allOk = translations.every((t) => t.status === "ok");
  const status = result ? (allOk ? "ok" : "partial") : null;

  return (
    <Card title="文档翻译视图" extra={<>实时调用 <span className="mono">POST {TRANSLATOR_BASE}/v1/translate/doc</span></>}>
      {error && <div className="doc-error">{error} · 已切换到占位模式</div>}
      <div className="doc-note">
        机器翻译 · {result ? model : FALLBACK_MODEL} ·{" "}
        {result ? `状态 ${status}` : `commit ${sha7}（占位内容，翻译后更新）`}
        {result && result.quality.termViolations > 0 && ` · 术语违规 ${result.quality.termViolations}`}
        {result && !result.quality.codeIntact && " · ⚠ 代码完整性校验失败"}
      </div>

      <h3>输入 / 粘贴 Markdown</h3>
      <textarea
        className="doc-input"
        value={markdown}
        onChange={(e) => setMarkdown(e.target.value)}
        rows={12}
        spellCheck={false}
      />

      <div className="doc-toolbar">
        {DOC_VIEWS.map((v) => (
          <Btn
            key={v.key}
            kind="ghost"
            className={view === v.key ? "btn-active" : ""}
            onClick={() => setView(v.key)}
          >
            {v.label}
          </Btn>
        ))}
        <span style={{ flex: 1 }} />
        <Btn kind="primary" loading={busy} onClick={handleTranslate}>
          {busy ? "翻译中…" : "翻译"}
        </Btn>
      </div>

      {result ? (
        view === "translation" ? (
          <pre className="doc-merged">{result.merged}</pre>
        ) : (
          pairs.map(({ block, tr }) => (
            <article key={block.blockHash} className="doc-block">
              {block.heading && <h3>{block.heading}</h3>}
              <Badge>
                #{block.blockIndex}
                {tr?.status === "partial" && " · partial 显原文"}
              </Badge>
              {/* 此分支 view 只可能是 source / bilingual（translation 单独渲染 merged） */}
              <p className="doc-src">{block.sourceText}</p>
              {view === "bilingual" && <p className="doc-zh">{tr?.text ?? block.sourceText}</p>}
            </article>
          ))
        )
      ) : (
        // 占位模式：未翻译或服务不可用时保留内置演示块
        blocks.map((b, i) => (
          <article key={i} className="doc-block">
            <h3>{b.heading}</h3>
            {(view === "source" || view === "bilingual") && <p className="doc-src">{b.sourceText}</p>}
            {(view === "translation" || view === "bilingual") && (
              <p className="doc-zh">{b.translatedText}</p>
            )}
          </article>
        ))
      )}
    </Card>
  );
}
