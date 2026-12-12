"use client";

/**
 * 榜单页：/v1/rankings → 表格（名称/语言/★/forks/Tier）。
 * 数据经 useApi 客户端拉取；后端不在时渲染内置演示数据并带「演示数据」徽章。
 */
import Link from "next/link";
import { Brand } from "@/components/Brand";
import { useApi } from "@/lib/api";
import { DEMO_RANKINGS } from "@/lib/demo-data";
import type { RepoRow } from "@/lib/types";

const TIER_CLASS = { A: "tier-A", B: "tier-B", C: "tier-C" } as const;

function formatNumber(n: number) {
  return n.toLocaleString("en-US");
}

function Row({ repo, index }: { repo: RepoRow; index: number }) {
  return (
    <tr>
      <td className="num">{index + 1}</td>
      <td>
        <Link href={`/repo/${repo.fullName}`}>{repo.fullName}</Link>
      </td>
      <td>{repo.primaryLanguage ?? "—"}</td>
      <td className="num">★ {formatNumber(repo.stars)}</td>
      <td className="num">{formatNumber(repo.forks)}</td>
      <td>
        <span className={`tier ${TIER_CLASS[repo.tier] ?? "tier-C"}`}>{repo.tier}</span>
      </td>
    </tr>
  );
}

export default function RankingsPage() {
  const { data, live } = useApi("/v1/rankings", DEMO_RANKINGS);

  return (
    <div className="container">
      <Brand />
      <section className="card">
        <div className="card-head">
          <h2>
            热门仓库榜单 <span className="badge badge-kind">{data.board}</span>
          </h2>
          <span className="meta">
            {!live && <span className="badge badge-demo">演示数据</span>} 数据截至{" "}
            {data.asOf.slice(0, 16).replace("T", " ")}
          </span>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>名称</th>
              <th>语言</th>
              <th className="num">★ Stars</th>
              <th className="num">Forks</th>
              <th>Tier</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((r, i) => (
              <Row key={r.id} repo={r} index={i} />
            ))}
          </tbody>
        </table>
      </section>
      <p className="meta" style={{ marginTop: 14 }}>
        API：<span className="mono">GET /v1/rankings?board=fastest_7d</span> · 点击仓库名进入详情（概览 / 深读 / 图表 / 文档）
      </p>
    </div>
  );
}
