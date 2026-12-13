/**
 * 仓库深读页 /repo/[owner]/[repo]（M2.1）：7 Tab 服务端渲染。
 *
 * 设计要点：
 * - 页头一次 `GET /v1/repos/:owner/:repo`；每个 Tab 服务端取
 *   `GET /v1/repos/:owner/:repo/tabs/:tab`，解析成 TabEnvelope；
 * - tab 状态写进 URL（`?tab=`），Link 切换，非法值回落 overview；
 * - 取数失败不回落到 demo 数据：显示「接口未连接 / 仓库未收录」错误卡；
 * - 缺失字段显示「—」，绝不补 0；partial/empty 由 envelope 的 notes 解释。
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { TabEnvelope } from "@gitatlas/shared";

import { ArchTab } from "@/components/dossier/arch-tab";
import { DocsTab } from "@/components/dossier/docs-tab";
import { EcoTab } from "@/components/dossier/eco-tab";
import { LearnTab } from "@/components/dossier/learn-tab";
import { OverviewTab } from "@/components/dossier/overview-tab";
import { EnvelopeNotes, TabEmpty, TabFetchError, TabStateBadge } from "@/components/dossier/parts";
import { RepoHeaderView } from "@/components/dossier/repo-header";
import { RunTab } from "@/components/dossier/run-tab";
import { TimelineTab } from "@/components/dossier/timeline-tab";
import {
  DEEP_DIVE_TABS,
  TAB_META,
  fmtMaybeTime,
  parseTab,
  tabHref,
  type RepoHeader,
} from "@/lib/dossier";
import {
  API_BASE,
  getRepoHeader,
  getTabEnvelope,
  type DossierFailure,
} from "@/lib/server-api";

/** 深读数据强动态 + tab 是 URL 参数：请求时渲染，构建期不访问后端 */
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ owner: string; repo: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { owner, repo } = await params;
  const sp = await searchParams;
  const tab = parseTab(sp?.tab);
  const meta = TAB_META[tab];
  const fullName = `${owner}/${repo}`;
  return {
    title: `${fullName} · ${meta.label} · 深读 · GitAtlas`,
    description: `${fullName} 的${meta.label}深读：${meta.question} 服务端渲染 7 Tab，缺失数据显式标注「—」，不用样例顶替。`,
  };
}

function TabContent({
  tab,
  env,
  description,
  fullName,
}: {
  tab: (typeof DEEP_DIVE_TABS)[number];
  env: TabEnvelope<unknown>;
  description: string | null;
  fullName: string;
}) {
  switch (tab) {
    case "overview":
      return <OverviewTab env={env} description={description} fullName={fullName} />;
    case "arch":
      return <ArchTab env={env} />;
    case "run":
      return <RunTab env={env} />;
    case "timeline":
      return <TimelineTab env={env} />;
    case "eco":
      return <EcoTab env={env} />;
    case "docs":
      return <DocsTab env={env} />;
    case "learn":
      return <LearnTab env={env} />;
    default:
      return null;
  }
}

const REPO_ERROR_TITLE: Record<DossierFailure, string> = {
  unreachable: "接口未连接",
  "not-found": "仓库未收录",
  "http-error": "接口返回异常",
  "bad-shape": "接口返回的数据无法识别",
};

function RepoErrorCard({
  reason,
  status,
  fullName,
}: {
  reason: DossierFailure;
  status: number | null;
  fullName: string;
}) {
  const detail =
    reason === "unreachable"
      ? `无法访问深读 API（${API_BASE}）。请确认 apps/api 已启动；本页不会用演示数据顶替真实仓库。`
      : reason === "not-found"
        ? `GitAtlas 还没有收录 ${fullName}，或该仓库已被移除。可以先去榜单找已深读的项目。`
        : reason === "http-error"
          ? `API 返回 HTTP ${status ?? "—"}，页面未渲染任何未经确认的数据。`
          : "响应缺少仓库必需字段（fullName / stars 等），页面拒绝渲染不可信内容。";

  return (
    <div className="empty" role="alert">
      <div className="empty-icon" aria-hidden="true">
        !
      </div>
      <p className="empty-title">{REPO_ERROR_TITLE[reason]}</p>
      <p className="empty-hint">{detail}</p>
      <div className="empty-action" style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
        <Link href="/trending/trending_d7" className="btn btn-primary btn-sm">
          返回榜单
        </Link>
        <a
          className="btn btn-outline btn-sm"
          href={`https://github.com/${fullName}`}
          target="_blank"
          rel="noreferrer"
        >
          在 GitHub 查看 ↗
        </a>
      </div>
    </div>
  );
}

export default async function RepoDeepDivePage({ params, searchParams }: PageProps) {
  const { owner, repo } = await params;
  if (!owner?.trim() || !repo?.trim()) notFound();

  const sp = await searchParams;
  const tab = parseTab(sp?.tab);
  const fullName = `${owner}/${repo}`;

  const [headerResult, tabResult] = await Promise.all([
    getRepoHeader(owner, repo),
    getTabEnvelope(owner, repo, tab),
  ]);

  if (!headerResult.ok) {
    return (
      <div className="container">
        <div className="crumbs">
          <Link href="/trending/trending_d7">← 返回榜单</Link>
        </div>
        <div className="page-head">
          <h1 className="page-h1">深读 · {fullName}</h1>
          <p className="page-sub">服务端渲染的 7 Tab 深读页；数据缺失时明确说明，不展示演示内容。</p>
        </div>
        <RepoErrorCard reason={headerResult.reason} status={headerResult.status} fullName={fullName} />
      </div>
    );
  }

  const header: RepoHeader = headerResult.data;

  return (
    <div className="container">
      <div className="crumbs">
        <Link href="/trending/trending_d7">← 返回榜单</Link>
        <span className="faint"> / </span>
        <span className="mono">{header.fullName}</span>
      </div>

      <RepoHeaderView header={header} />

      <nav className="tabs" aria-label="深读标签页">
        {DEEP_DIVE_TABS.map((item) => {
          const active = item === tab;
          return (
            <Link
              key={item}
              href={tabHref(header.owner, header.name, item)}
              className={`tab${active ? " tab-active" : ""}`}
              aria-current={active ? "page" : undefined}
              title={TAB_META[item].question}
            >
              {TAB_META[item].label}
            </Link>
          );
        })}
      </nav>

      <div className="toolbar" style={{ marginTop: 14 }}>
        <div>
          <b>{TAB_META[tab].label}</b>{" "}
          <span className="faint small">{TAB_META[tab].question}</span>
        </div>
        <span className="spacer" />
        {tabResult.ok ? (
          <>
            <span className="badge badge-plain tiny">
              数据截至 {fmtMaybeTime(tabResult.data.asOf)}
            </span>
            <TabStateBadge state={tabResult.data.state} />
          </>
        ) : (
          <span className="badge badge-err">取数失败</span>
        )}
      </div>

      {!tabResult.ok ? (
        <TabFetchError reason={tabResult.reason} status={tabResult.status} apiBase={API_BASE} />
      ) : tabResult.data.data === null ? (
        <>
          <EnvelopeNotes env={tabResult.data} />
          <TabEmpty env={tabResult.data} title={`${TAB_META[tab].label}暂无内容`} />
        </>
      ) : (
        <>
          <EnvelopeNotes env={tabResult.data} />
          <div style={{ marginTop: tabResult.data.notes.length > 0 ? 12 : 0 }}>
            <TabContent tab={tab} env={tabResult.data} description={header.description} fullName={header.fullName} />
          </div>
        </>
      )}

      <p className="data-note" style={{ marginTop: 18 }}>
        <span>
          页头数据截至 <span className="mono">{fmtMaybeTime(header.asOf)}</span>
        </span>
        <span>· 所有缺失字段显示「—」，不补 0</span>
        <span>· 问答入口在概览 Tab 底部（答案标注 AI 生成，引用可点开核对）</span>
      </p>
    </div>
  );
}
