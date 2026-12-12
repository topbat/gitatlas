"use client";

/**
 * 技能目录页 /skills：kind 切换（Skill / MCP）+ 安全评级图例 + 卡片网格。
 * GET /v1/skills?kind=skill|mcp → [{slug,name,source_repo,install_cmd,security_rating,stars}]
 * 后端不在时用演示数据；安装命令一键复制。
 */
import { useState } from "react";
import Link from "next/link";
import {
  Card,
  CopyButton,
  DemoBadge,
  EmptyState,
  RatingBadge,
  Skeleton,
  Tabs,
  fmtNum,
} from "@/components/ui";
import { useApi } from "@/lib/api";
import { DEMO_MCPS, DEMO_SKILLS } from "@/lib/demo-data";
import type { SkillItem, SkillKind } from "@/lib/types";

const TAB_DEFS = [
  { key: "skill" as const, label: "Skill" },
  { key: "mcp" as const, label: "MCP" },
];

function SkillCard({ s }: { s: SkillItem & { rating: string; install_cmd: string } }) {
  return (
    <article className="skill-card">
      <div className="skill-head">
        <h2>{s.name}</h2>
        <RatingBadge rating={s.rating} />
      </div>
      <div className="skill-repo">{s.source_repo}</div>
      <div className="skill-install">
        <code>{s.install_cmd}</code>
        <CopyButton text={s.install_cmd} />
      </div>
      <div className="skill-meta">
        <span className="skill-stars">★ {fmtNum(s.stars)}</span>
        <span className="mono">{s.slug}</span>
      </div>
    </article>
  );
}

export default function SkillsPage() {
  const [kind, setKind] = useState<SkillKind>("skill");
  const { data: raw, live, settled } = useApi<SkillItem[] | { items: SkillItem[] }>(
    `/v1/skills?kind=${kind}`,
    kind === "skill" ? DEMO_SKILLS : DEMO_MCPS,
  );
  // API 形状 {items:[]}（securityRating snake/snug 混用）；fallback 为裸数组（rating）—— 统一归一
  const rawItems: Array<SkillItem & { security_rating?: string; securityRating?: string; rating?: string; installCmd?: string }> =
    Array.isArray(raw) ? raw : (raw?.items ?? (kind === "skill" ? DEMO_SKILLS : DEMO_MCPS));
  const data: Array<SkillItem & { rating: string; install_cmd: string }> = rawItems.map((s) => ({
    ...s,
    rating: s.securityRating ?? s.security_rating ?? s.rating ?? "unrated",
    install_cmd: s.installCmd ?? s.install_cmd ?? "",
  }));

  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">技能目录</h1>
        <p className="page-sub">
          可直接安装到本地 Agent 的 Skill 与 MCP 服务；每条都标安全评级与安装命令，安装前建议先看评级口径。
          {!live && (
            <>
              {" "}
              <DemoBadge />
            </>
          )}
        </p>
      </div>

      <Tabs name="skills:kind" tabs={TAB_DEFS} active={kind} onChange={(k) => setKind(k)} />

      <Card
        title={`${kind === "skill" ? "Skill" : "MCP"} 目录`}
        extra={<>{data.length} 个条目</>}
      >
        <div className="skill-legend">
          <span>评级口径：</span>
          <RatingBadge rating="high" />
          <span>静态审计未发现风险</span>
          <RatingBadge rating="medium" />
          <span>人工复核通过</span>
          <RatingBadge rating="caution" />
          <span>含外部下载或脚本执行，安装前请自行审阅</span>
        </div>

        {!settled ? (
          <div className="skill-grid">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="skill-card" aria-busy="true">
                <Skeleton h={20} w="60%" />
                <Skeleton h={12} w="40%" />
                <Skeleton h={36} />
                <Skeleton h={12} w="30%" />
              </div>
            ))}
          </div>
        ) : data.length === 0 ? (
          <EmptyState
            icon="▦"
            title={`暂无 ${kind === "skill" ? "Skill" : "MCP"} 条目`}
            hint="目录由采集任务入库；服务接入后这里会展示安全评级与安装命令。"
            action={
              <Link href="/ops" className="btn btn-outline">
                去运维看板看采集状态
              </Link>
            }
          />
        ) : (
          <div className="skill-grid">
            {data.map((s) => (
              <SkillCard key={s.slug} s={s} />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
