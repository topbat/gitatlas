import Link from "next/link";
import { Sparkline } from "@/components/sparkline";
import { DEMO_ORGS } from "@/lib/demo-rankings";
import { fmtAsOf, fmtCompact, fmtInt, fmtPercent, fmtRatio, fmtSigned } from "@/lib/format";
import { BOARD_META, type RankingItem } from "@/lib/ranking";
import { getHomeMeta, getMovers, getRankingBoard } from "@/lib/server-api";

/** 首页依赖实时榜单：no-store 拉取，构建期不访问后端 */
export const dynamic = "force-dynamic";

function StatCard({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "signal" | "ok" | "amber";
}) {
  return (
    <div className={`statcard${tone ? ` statcard-${tone}` : ""}`}>
      <div className="statcard-label">{label}</div>
      <div className="statcard-value">{value}</div>
      <div className="statcard-trend">{sub}</div>
    </div>
  );
}

function splitName(fullName: string): { owner: string; name: string } {
  const i = fullName.indexOf("/");
  return i < 0 ? { owner: "", name: fullName } : { owner: fullName.slice(0, i), name: fullName.slice(i + 1) };
}

function NewCard({ item }: { item: RankingItem }) {
  const { owner, name } = splitName(item.fullName);
  return (
    <Link href={`/repo/${item.fullName}`} className="card tight new-card">
      <Sparkline values={item.series.map((p) => p.stars)} width={60} height={26} label={`${item.fullName} 的 star 走势`} />
      <div className="new-main">
        <div className="new-name">
          <span>
            {owner}
            <span className="faint">/</span>
            {name}
          </span>
          <span className="badge badge-ok tiny">NEW</span>
        </div>
        <div className="new-desc">{item.description ?? "暂无描述"}</div>
      </div>
      <div className="new-right">
        <div className="signal" style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
          ★ {fmtCompact(item.stars)}
        </div>
        <div className="delta-up tiny">{fmtSigned(item.starsDelta7d)} /7d</div>
      </div>
    </Link>
  );
}

export default async function HomePage() {
  const [homeMeta, movers, newBoard] = await Promise.all([
    getHomeMeta(),
    getMovers(5),
    getRankingBoard("new"),
  ]);

  const demo = homeMeta.demo || !movers.live || !newBoard.live;
  const stats = homeMeta.data;
  const moverItems = movers.data.items;
  const newItems = newBoard.data.items;
  const asOf = movers.data.asOf || newBoard.data.asOf || stats.asOf;

  return (
    <div className="container">
      <section className="hero">
        <div className="hero-badges">
          <span className="badge badge-signal">M1 · 发现与榜单</span>
          <span className="badge badge-plain">数据每 15 分钟刷新 · 榜单每小时重算</span>
          {demo && <span className="badge badge-demo">演示数据</span>}
        </div>
        <h1>
          读懂 GitHub：<span className="teal">从「发现」到「跑起来」</span>
        </h1>
        <p className="hero-sub">
          发现值得学的项目 → 看懂架构与数据流 → 在本地真正跑起来 → 持续追踪它的变化。每个结论都有数据来源、置信度与{" "}
          <span className="mono">file:line</span> 证据。
        </p>
        <div className="hero-actions">
          <Link href="/search" className="btn btn-primary">
            🔍 搜索一个仓库，开始深读
          </Link>
          <Link href="/trending/trending_d7" className="btn btn-outline">
            查看 7 日增长榜
          </Link>
          <Link href="/methodology" className="btn btn-outline">
            榜单口径怎么算
          </Link>
        </div>

        <div className="stat-grid">
          <StatCard
            label="收录公开仓库"
            value={stats.repos === null ? "—" : fmtInt(stats.repos)}
            sub={demo ? "演示数据 · 每日快照" : "每日快照 · 每小时榜单"}
            tone="signal"
          />
          <StatCard
            label="今日入库事件"
            value={stats.eventsToday === null ? "—" : fmtInt(stats.eventsToday)}
            sub="release / commit / advisory"
          />
          <StatCard
            label="深读页已生成"
            value={stats.deepDives === null ? "—" : fmtInt(stats.deepDives)}
            sub="Tier A 全量 · B 按需"
          />
          <StatCard
            label="采集任务成功率 · 24h"
            value={stats.successRate === null ? "—" : fmtPercent(stats.successRate)}
            sub="失败 100% 进死信队列，可重放"
            tone={stats.successRate !== null && stats.successRate >= 99 ? "ok" : undefined}
          />
        </div>
      </section>

      <div className="grid g2" style={{ marginTop: 14, alignItems: "start" }}>
        <section className="card" style={{ padding: "16px 16px 8px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
            <h2 className="section-title" style={{ margin: 0, fontSize: 16 }}>
              🔥 今日增长最快
            </h2>
            <Link href="/trending/trending_d7" className="link small">
              全部榜单 →
            </Link>
          </div>
          {!movers.live && (
            <div className="data-note">
              <span className="badge badge-demo">演示数据</span> 后端未连接，展示内置样例
            </div>
          )}
          <div style={{ marginTop: 6 }}>
            {moverItems.length === 0 ? (
              <div className="empty" style={{ border: "none" }}>
                <b>暂无增长数据</b>
                榜单服务尚未返回 7 日增量；可稍后刷新或先浏览全部榜单。
              </div>
            ) : (
              moverItems.map((item) => {
                const { owner, name } = splitName(item.fullName);
                return (
                  <Link key={item.fullName} href={`/repo/${item.fullName}`} className="mover-row">
                    <div className="mover-main">
                      <div className="mover-name">
                        {owner}
                        <span className="faint">/</span>
                        {name}
                      </div>
                      <div className="mover-desc">{item.description ?? "暂无描述"}</div>
                    </div>
                    <Sparkline
                      values={item.series.map((p) => p.stars)}
                      label={`${item.fullName} 的 star 走势`}
                    />
                    <div className="mover-right">
                      <div className="delta-up">{fmtSigned(item.starsDelta7d)}</div>
                      <div className="faint tiny">{fmtRatio(item.growth7d)} / 7d</div>
                    </div>
                  </Link>
                );
              })
            )}
          </div>
        </section>

        <section className="card" style={{ padding: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
            <h2 className="section-title" style={{ margin: 0, fontSize: 16 }}>
              🛰️ AI 组织雷达
            </h2>
            <span className="badge badge-plain tiny">组织白名单</span>
          </div>
          <div>
            {DEMO_ORGS.map((org) => (
              <div className="org-row" key={org.name}>
                <div className="org-head">
                  <span className="org-name">
                    {org.label} <span className="faint tiny mono">{org.name}</span>
                  </span>
                  <span className="badge badge-plain tiny">{org.tag}</span>
                </div>
                <div className="org-note">
                  {org.repos} 个仓库 · 今日：{org.today}
                </div>
              </div>
            ))}
          </div>
          <div className="data-note">
            来源：GitHub 组织公开信息（白名单静态展示，不随榜单实时变化）
          </div>
        </section>
      </div>

      <h2 className="section-title">
        从「发现」到「跑起来」<span className="hint">任选一个入口，走完整闭环</span>
      </h2>
      <div className="grid g3">
        <Link href="/trending/fastest" className="card entry-card">
          <span className="badge badge-info">① 发现</span>
          <h3>增长榜 + 为什么上榜</h3>
          <p>
            每个榜单条目解释贡献最大的 2 个因子，并给出同类百分位；可信度 <span className="mono">C</span>{" "}
            低于阈值的项目不进入主榜。
          </p>
        </Link>
        <Link href="/repo/vllm-project/vllm" className="card entry-card">
          <span className="badge badge-info">② 理解</span>
          <h3>深读页 7 个 Tab</h3>
          <p>
            架构图 / 状态机 / 数据流 / 关键文件导读 / 七维可学习性，结论带{" "}
            <span className="mono">file:line</span> 证据。
          </p>
        </Link>
        <Link href="/repo/vllm-project/vllm?tab=run" className="card entry-card">
          <span className="badge badge-info">③ 运行</span>
          <h3>可运行度 + 卡点诊断</h3>
          <p>A/B/C/D 评级、中间件与环境变量清单、常见失败原因与修复命令。</p>
        </Link>
      </div>

      <h2 className="section-title">
        新上榜
        <span className="hint">创建 ≤ 180 天，0.4×增长 + 0.3×可学习性 + 0.3×健康</span>
        {!newBoard.live && <span className="badge badge-demo">演示数据</span>}
      </h2>
      {newItems.length === 0 ? (
        <div className="card">
          <div className="empty">
            <b>本期没有符合条件的新项目</b>
            准入：创建 ≤ 180 天、star ≥ 100、可信度 C ≥ 0.4；放宽后可去{" "}
            <Link href="/trending/new" className="link">
              新项目榜
            </Link>{" "}
            查看全部。
          </div>
        </div>
      ) : (
        <div className="new-list">
          {newItems.map((item) => (
            <NewCard key={item.fullName} item={item} />
          ))}
        </div>
      )}

      <div className="data-note">
        数据截至 <span className="mono">{fmtAsOf(asOf)}</span> · 榜单口径见{" "}
        <Link href="/methodology" className="link">
          方法论
        </Link>{" "}
        · 缺失值显示「—」，不以 0 或估算值代替
        {demo && (
          <>
            {" "}
            · <span className="badge badge-demo">演示数据</span>
          </>
        )}
      </div>

      <div className="callout" style={{ marginTop: 18 }}>
        <b>为什么不是又一个 Trending？</b>{" "}
        每条榜单都给出可复算的因子与可信度（{BOARD_META.trending_d7.formula}），而不是只给一个排名；
        排序用收缩增长率 × C，展示的百分比是裸增长率，两者显式区分。
      </div>
    </div>
  );
}
