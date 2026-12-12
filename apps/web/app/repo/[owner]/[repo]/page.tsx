"use client";

/**
 * 仓库详情页 /repo/[owner]/[repo]：
 * 指标卡（★/forks/issues/license/tier）+ 四个 Tab：概览 / 深读 / 图表 / 文档。
 * 先取仓库行拿到数字 id，再用 id 请求 deepdive 与 diagrams；后端不在时全量走演示数据。
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Brand } from "@/components/Brand";
import { DeepDiveTab, DiagramsTab, DocsTab, OverviewTab } from "@/components/repo-tabs";
import { useApi } from "@/lib/api";
import {
  DEMO_DEEPDIVE,
  DEMO_DIAGRAMS_LIST,
  DEMO_DOC_BLOCKS,
  demoRepoBySlug,
} from "@/lib/demo-data";

const TABS = [
  { key: "overview", label: "概览" },
  { key: "deepdive", label: "深读" },
  { key: "diagrams", label: "图表" },
  { key: "docs", label: "文档" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

function formatNumber(n: number) {
  return n.toLocaleString("en-US");
}

function Metric({ k, v }: { k: string; v: string }) {
  return (
    <div className="metric">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
    </div>
  );
}

export default function RepoDetailPage() {
  const params = useParams() as { owner: string; repo: string };
  const fullName = `${params.owner}/${params.repo}`;

  const repoQ = useApi(`/v1/repos/${params.owner}/${params.repo}`, demoRepoBySlug(fullName));
  const repo = repoQ.data;
  const deepQ = useApi(`/v1/repos/${repo.id}/deepdive`, DEMO_DEEPDIVE);
  const diagramsQ = useApi(`/v1/repos/${repo.id}/diagrams`, DEMO_DIAGRAMS_LIST);
  const [tab, setTab] = useState<TabKey>("overview");

  return (
    <div className="container">
      <Brand subtitle={fullName} />
      <div className="crumbs">
        <Link href="/">← 返回榜单</Link>
      </div>

      <h2 className="repo-title">
        {repo.fullName}
        <span className={`tier tier-${repo.tier}`}>{repo.tier} 级</span>
      </h2>

      <div className="metrics">
        <Metric k="★ Stars" v={formatNumber(repo.stars)} />
        <Metric k="Forks" v={formatNumber(repo.forks)} />
        <Metric k="Open Issues" v={formatNumber(repo.openIssues)} />
        <Metric k="License" v={repo.licenseSpdx ?? "—"} />
        <Metric k="Tier" v={repo.tier} />
      </div>

      {!repoQ.live && (
        <p className="meta" style={{ marginTop: 10 }}>
          <span className="badge badge-demo">演示数据</span> 后端未连接（或仓库未收录），当前展示内置演示内容。
        </p>
      )}

      <nav className="tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`tab${tab === t.key ? " tab-active" : ""}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "overview" && <OverviewTab repo={repo} />}
      {tab === "deepdive" && <DeepDiveTab deep={deepQ.data} fullName={fullName} live={deepQ.live} />}
      {tab === "diagrams" && (
        <DiagramsTab list={diagramsQ.data} fullName={fullName} live={diagramsQ.live} />
      )}
      {tab === "docs" && <DocsTab blocks={DEMO_DOC_BLOCKS} commitSha={repo.headSha ?? "abc1234"} />}
    </div>
  );
}
