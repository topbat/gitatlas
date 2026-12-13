"use client";

/**
 * 仓库详情页 /repo/[owner]/[repo]：
 * hero（名称 + 简介 + topics + 收藏 / 运行方案 / GitHub）+ StatCard 行 + 7 个 Tab：
 * 概览 / 深读 / 图表 / 文档 / 问答 / 学习路径 / 笔记。
 * 先取仓库行拿到数字 id，再用 id 请求深读 / 图表 / 问答等；后端不在时全量走演示数据。
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AskTab, DeepDiveTab, DiagramsTab, DocsTab, NotesTab, OverviewTab, PathTab } from "@/components/repo-tabs";
import { Btn, DemoBadge, StatCard, StatGrid, Tabs, TierBadge, toast, fmtNum } from "@/components/ui";
import { WatchButton } from "@/components/watch-button";
import { apiSend, readLocalJson, useApi, writeLocalJson } from "@/lib/api";
import { DEMO_DEEPDIVE, DEMO_DIAGRAMS_LIST, DEMO_DOC_BLOCKS, demoRepoBySlug } from "@/lib/demo-data";

const FAV_KEY = "gitatlas:favs";

const TABS = [
  { key: "overview", label: "概览" },
  { key: "deepdive", label: "深读" },
  { key: "diagrams", label: "图表" },
  { key: "docs", label: "文档" },
  { key: "ask", label: "问答", badge: "新" },
  { key: "path", label: "学习路径", badge: "新" },
  { key: "notes", label: "笔记", badge: "新" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function RepoDetailPage() {
  const params = useParams() as { owner: string; repo: string };
  const fullName = `${params.owner}/${params.repo}`;

  const repoQ = useApi(`/v1/repos/${params.owner}/${params.repo}`, demoRepoBySlug(fullName));
  const repo = repoQ.data;
  const deepQ = useApi(`/v1/repos/${repo.id}/deepdive`, DEMO_DEEPDIVE);
  const diagramsQ = useApi(`/v1/repos/${repo.id}/diagrams`, DEMO_DIAGRAMS_LIST);
  const [tab, setTab] = useState<TabKey>("overview");

  // 收藏：优先 POST /v1/collections；服务不在时保存在本地浏览器
  const [faved, setFaved] = useState(false);
  const [favBusy, setFavBusy] = useState(false);
  useEffect(() => {
    const favs = readLocalJson<string[]>(FAV_KEY, []);
    setFaved(favs.includes(fullName));
  }, [fullName]);

  async function toggleFav() {
    if (favBusy) return;
    setFavBusy(true);
    try {
      const next = !faved;
      const r = await apiSend("/v1/collections", { repoId: repo.id, fullName }, { ok: true });
      const favs = readLocalJson<string[]>(FAV_KEY, []).filter((f) => f !== fullName);
      if (next) favs.push(fullName);
      if (r.live) {
        toast(next ? "已收藏（已同步服务端）" : "已取消收藏（已同步服务端）");
      } else {
        writeLocalJson(FAV_KEY, favs);
        toast(next ? "收藏服务未连接：已保存在本地浏览器" : "已取消收藏（本地）", "warn");
      }
      setFaved(next);
    } finally {
      setFavBusy(false);
    }
  }

  return (
    <div className="container">
      <div className="crumbs">
        <Link href="/">← 返回榜单</Link>
      </div>

      <div className="repo-hero">
        <h1>
          {repo.fullName}
          <TierBadge tier={repo.tier} />
          {!repoQ.live && <DemoBadge />}
        </h1>
        {repo.description && <p className="repo-desc">{repo.description}</p>}
        {repo.topics.length > 0 && (
          <div className="topics">
            {repo.topics.map((t) => (
              <span key={t} className="topic">
                {t}
              </span>
            ))}
          </div>
        )}
        <div className="repo-actions">
          <Btn kind={faved ? "outline" : "primary"} loading={favBusy} onClick={toggleFav}>
            {faved ? "★ 已收藏" : "☆ 收藏"}
          </Btn>
          {/* 关注 = 本机订阅（localStorage），与上面的收藏并存：收藏是「稍后看」，关注是「持续跟进」 */}
          <WatchButton fullName={fullName} size="sm" />
          <Btn kind="outline" onClick={() => setTab("path")}>
            查看运行方案
          </Btn>
          <a
            className="btn btn-outline"
            href={`https://github.com/${fullName}`}
            target="_blank"
            rel="noreferrer"
          >
            在 GitHub 打开 ↗
          </a>
        </div>
      </div>

      <StatGrid>
        <StatCard label="★ Stars" value={fmtNum(repo.stars)} tone="signal" />
        <StatCard label="Forks" value={fmtNum(repo.forks)} />
        <StatCard label="Open Issues" value={fmtNum(repo.openIssues)} />
        <StatCard
          label="可运行度"
          value="—"
          trend="A/B/C/D 口径接入后展示，当前待评估"
        />
        <StatCard label="Tier" value={repo.tier} tone="amber" />
        <StatCard label="License" value={repo.licenseSpdx ?? "—"} />
      </StatGrid>

      <Tabs name={`repo:${fullName}`} tabs={[...TABS]} active={tab} onChange={(k) => setTab(k)} />

      {tab === "overview" && <OverviewTab repo={repo} />}
      {tab === "deepdive" && (
        <DeepDiveTab deep={deepQ.data} fullName={fullName} live={deepQ.live} settled={deepQ.settled} />
      )}
      {tab === "diagrams" && (
        <DiagramsTab list={diagramsQ.data} fullName={fullName} live={diagramsQ.live} settled={diagramsQ.settled} />
      )}
      {tab === "docs" && <DocsTab blocks={DEMO_DOC_BLOCKS} commitSha={repo.headSha ?? "abc1234"} />}
      {tab === "ask" && <AskTab repoId={repo.id} fullName={fullName} headSha={repo.headSha} />}
      {tab === "path" && <PathTab repoId={repo.id} fullName={fullName} headSha={repo.headSha} />}
      {tab === "notes" && <NotesTab repoId={repo.id} fullName={fullName} />}
    </div>
  );
}
