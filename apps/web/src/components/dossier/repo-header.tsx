/**
 * 深读页页头（Server Component）：一次 GET /v1/repos/:owner/:repo 的展示层。
 * 缺失字段显示「—」；贡献者数 / 可运行度是 M2 新字段，旧数据缺失时明确「—」/「未评估」。
 */
import Link from "next/link";

import { ConfBadge, HealthBadge, LearnBadge } from "@/components/metrics";
import { WatchButton } from "@/components/watch-button";
import { buildGithubUrl, fmtMaybeInt, fmtMaybeTime, type RepoHeader } from "@/lib/dossier";

import { FavButton } from "./fav-button";

const RUN_TONE = { A: "ok", B: "info", C: "warn", D: "err" } as const;

function RunRatingBadge({ rating }: { rating: RepoHeader["runbookRating"] }) {
  if (!rating) {
    return (
      <span className="badge badge-plain" title="runbookRating 缺失：尚未生成或未通过验证">
        可运行度 未评估
      </span>
    );
  }
  return (
    <span
      className={`badge badge-${RUN_TONE[rating]}`}
      title="A 一键跑 / B 需配置 / C 部分验证 / D 不可运行（runbookRating）"
    >
      可运行度 {rating}
    </span>
  );
}

export function RepoHeaderView({ header }: { header: RepoHeader }) {
  const stats = [
    { label: "★ Stars", value: fmtMaybeInt(header.stars), tone: "signal" },
    { label: "Forks", value: fmtMaybeInt(header.forks), tone: "" },
    { label: "Open Issues", value: fmtMaybeInt(header.openIssues), tone: "" },
    { label: "贡献者", value: fmtMaybeInt(header.contributorsCount), tone: "" },
  ];

  return (
    <>
      <header className="repo-hero">
        <h1>
          {header.fullName}
          {header.tier ? (
            <span className="badge badge-signal" title="收录分级（Tier A/B/C）">
              Tier {header.tier}
            </span>
          ) : (
            <span className="badge badge-plain">Tier —</span>
          )}
          {header.archived && (
            <span className="badge badge-warn" title="GitHub 上已归档">
              已归档
            </span>
          )}
        </h1>

        <p className="repo-desc">
          {header.description ?? "—（GitHub 未返回简介）"}
        </p>

        {header.topics.length > 0 && (
          <div className="topics">
            {header.topics.map((topic) => (
              <span key={topic} className="topic">
                {topic}
              </span>
            ))}
          </div>
        )}

        <div className="badge-row" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <HealthBadge value={header.health} />
          <LearnBadge value={header.learn} />
          <ConfBadge value={header.confidence} />
          <RunRatingBadge rating={header.runbookRating} />
        </div>

        <div className="repo-actions">
          <FavButton fullName={header.fullName} />
          <WatchButton fullName={header.fullName} size="sm" />
          <a
            className="btn btn-outline btn-sm"
            href={buildGithubUrl(header.fullName)}
            target="_blank"
            rel="noreferrer"
          >
            在 GitHub 打开 ↗
          </a>
        </div>

        <div className="data-note">
          <span>
            数据截至 <span className="mono">{fmtMaybeTime(header.asOf)}</span>
          </span>
          <span>· 语言 {header.language ?? "—"}</span>
          <span>· License {header.license ?? "—"}</span>
        </div>
      </header>

      <div className="stat-grid">
        {stats.map((stat) => (
          <div key={stat.label} className={`statcard${stat.tone ? ` statcard-${stat.tone}` : ""}`}>
            <div className="statcard-label">{stat.label}</div>
            <div className="statcard-value">{stat.value}</div>
          </div>
        ))}
      </div>

      {header.contributorsCount === null && (
        <p className="faint tiny" style={{ marginTop: 8 }}>
          贡献者数：接口未返回 contributorsCount，显示「—」而非 0。
        </p>
      )}

      <div style={{ marginTop: 12 }}>
        <Link href="/watch" className="link small">
          关注列表与 7 日变化 →
        </Link>
      </div>
    </>
  );
}
