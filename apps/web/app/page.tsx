"use client";

/**
 * 榜单页 /：Toolbar（本地筛选搜索框 + 语言 chips）+ 榜单表 + 「加载更多」。
 * 数据 GET /v1/rankings?limit=100；后端不在时渲染内置演示数据并带「演示数据」徽章。
 */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RankingTable } from "@/components/ranking-table";
import { Card, Chip, DemoBadge, EmptyState, SkeletonBlock, Toolbar, Btn } from "@/components/ui";
import { useApi } from "@/lib/api";
import { DEMO_RANKINGS } from "@/lib/demo-data";
import type { RankingsResponse } from "@/lib/types";

const LANGS = ["全部", "TypeScript", "Python", "Go", "Rust"] as const;
const PAGE_SIZE = 20;

export default function RankingsPage() {
  const router = useRouter();
  const { data, live, settled } = useApi<RankingsResponse>("/v1/rankings?limit=100", DEMO_RANKINGS);

  const [lang, setLang] = useState<(typeof LANGS)[number]>("全部");
  const [kw, setKw] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);

  const filtered = useMemo(() => {
    let rows = data.items;
    if (lang !== "全部") rows = rows.filter((r) => r.primaryLanguage === lang);
    const q = kw.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (r) =>
          r.fullName.toLowerCase().includes(q) ||
          (r.description ?? "").toLowerCase().includes(q) ||
          r.topics.some((t) => t.toLowerCase().includes(q)),
      );
    }
    return rows;
  }, [data, lang, kw]);

  const shown = filtered.slice(0, visible);

  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">热门仓库榜单</h1>
        <p className="page-sub">按 stars 近似排序的活跃仓库；点击任意一行进入深读、图表与问答。</p>
      </div>

      <Toolbar>
        <div className="toolbar-search">
          <input
            type="search"
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && kw.trim()) {
                router.push(`/search?q=${encodeURIComponent(kw.trim())}`);
              }
            }}
            placeholder="在榜单内筛选；回车转入全局搜索"
            aria-label="筛选榜单"
          />
        </div>
        <div className="chips" role="group" aria-label="语言筛选">
          {LANGS.map((l) => (
            <Chip key={l} active={lang === l} onClick={() => { setLang(l); setVisible(PAGE_SIZE); }}>
              {l}
            </Chip>
          ))}
        </div>
        <span className="card-extra" style={{ marginLeft: "auto" }}>
          {!live && <DemoBadge />} 数据截至 {data.asOf.slice(0, 16).replace("T", " ")}
        </span>
      </Toolbar>

      {!settled ? (
        <SkeletonBlock rows={8} />
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon="⌕"
            title={`「${kw || lang}」没有匹配的仓库`}
            hint="换个关键词，或切回「全部」语言；也可以回车转入全局搜索。"
            action={
              <Btn
                kind="outline"
                onClick={() => {
                  setKw("");
                  setLang("全部");
                  setVisible(PAGE_SIZE);
                }}
              >
                清除筛选
              </Btn>
            }
          />
        </Card>
      ) : (
        <Card
          title={
            <>
              <h2>
                榜单 <span className="badge badge-signal">{data.board}</span>
              </h2>
            </>
          }
          extra={
            <>
              共 {filtered.length} 个仓库 · 显示 {shown.length}
            </>
          }
        >
          <RankingTable items={shown} />
          {filtered.length > visible && (
            <div style={{ marginTop: 16, textAlign: "center" }}>
              <Btn kind="outline" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
                加载更多（还有 {filtered.length - visible} 个）
              </Btn>
            </div>
          )}
        </Card>
      )}

      <p className="meta" style={{ marginTop: 14 }}>
        API：<span className="mono">GET /v1/rankings?board=fastest_7d</span> · Tier 为可运行度分级（A 高 / B 中 / C 待评估），口径见
        「文档与口径」。
      </p>
    </div>
  );
}
