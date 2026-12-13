"use client";

/**
 * 仓库对比页 /compare?a=&b=：
 * 顶部双下拉选择（变更写入 URL，可分享）→ GET /v1/compare?a=&b=
 * 两仓并排 StatCard 对比 + 共同 topics 高亮（青底）。
 * 后端不在时用榜单数据本地拼装（演示数据徽章）。
 */
import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, DemoBadge, EmptyState, SkeletonBlock, StatCard, StatGrid, TierBadge, fmtNum } from "@/components/ui";
import { useApi } from "@/lib/api";
import { DEMO_RANKINGS, demoCompare } from "@/lib/demo-data";
import type { CompareResponse, RankingsResponse, RepoRow } from "@/lib/types";

const DEFAULT_A = "vllm-project/vllm";
const DEFAULT_B = "openai/codex";

type RawSide = Record<string, unknown>;

/**
 * 兼容两种后端字段形态：老契约 snake_case（full_name / open_issues / shared_topics）
 * 与当前实现的 camelCase（fullName / openIssues / sharedTopics）。
 * 形状不可用（没有 a/b）时返回 null，由调用方回退到演示拼装。
 */
function normalizeCompare(raw: unknown): CompareResponse | null {
  if (!raw || typeof raw !== "object") return null;
  const root = raw as Record<string, unknown>;
  const side = (v: unknown): RawSide | null => (v && typeof v === "object" ? (v as RawSide) : null);
  const ra = side(root.a);
  const rb = side(root.b);
  if (!ra || !rb) return null;
  const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === "string") : []);

  const toSide = (r: RawSide) => ({
    full_name: str(r.full_name) ?? str(r.fullName) ?? "",
    stars: num(r.stars),
    forks: num(r.forks),
    open_issues: num(r.open_issues ?? r.openIssues),
    primary_language: str(r.primary_language) ?? str(r.primaryLanguage),
    topics: arr(r.topics),
    description: str(r.description),
    tier: str(r.tier) as CompareResponse["a"]["tier"],
  });

  return {
    a: toSide(ra),
    b: toSide(rb),
    shared_topics: arr(root.shared_topics ?? root.sharedTopics),
  };
}

function CompareInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const a = sp.get("a") ?? DEFAULT_A;
  const b = sp.get("b") ?? DEFAULT_B;

  // 下拉选项来自榜单（后端不在时用演示榜单）
  const listQ = useApi<RankingsResponse>("/v1/rankings?limit=100", DEMO_RANKINGS);
  const options = listQ.data.items;

  // 对比数据：优先 /v1/compare；降级用当前列表本地拼装
  const cmpQ = useApi<CompareResponse>(
    `/v1/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`,
    demoCompare(a, b, options),
  );
  const liveCmp = cmpQ.live ? normalizeCompare(cmpQ.data) : null;
  const usedDemo = liveCmp === null;
  const { a: sa, b: sb, shared_topics } = liveCmp ?? demoCompare(a, b, options);

  function setSide(which: "a" | "b", value: string) {
    const na = which === "a" ? value : a;
    const nb = which === "b" ? value : b;
    router.replace(`/compare?a=${encodeURIComponent(na)}&b=${encodeURIComponent(nb)}`);
  }

  const sharedSet = new Set(shared_topics);
  const hasData = sa.stars > 0 || sb.stars > 0;

  function SideSelect({ which, value }: { which: "a" | "b"; value: string }) {
    const inOptions = options.some((r) => r.fullName === value);
    return (
      <div className="select-field">
        <label htmlFor={`cmp-${which}`}>{which === "a" ? "仓库 A" : "仓库 B"}</label>
        <select id={`cmp-${which}`} value={value} onChange={(e) => setSide(which, e.target.value)}>
          {!inOptions && value && <option value={value}>{value}（不在榜单）</option>}
          {options.map((r) => (
            <option key={r.fullName} value={r.fullName}>
              {r.fullName}
            </option>
          ))}
        </select>
      </div>
    );
  }

  function TopicRow({ topics }: { topics: string[] }) {
    return (
      <div className="topics">
        {topics.length === 0 ? (
          <span className="meta">无 topics</span>
        ) : (
          topics.map((t) => (
            <span key={t} className={`topic${sharedSet.has(t) ? " topic-shared" : ""}`}>
              {t}
            </span>
          ))
        )}
      </div>
    );
  }

  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">仓库对比</h1>
        <p className="page-sub">
          两仓并排看关键数字与共同主题；共同主题以青色高亮。选择写入 URL，可直接分享。
          {usedDemo && (
            <>
              {" "}
              <DemoBadge />
            </>
          )}
        </p>
      </div>

      <div className="compare-controls">
        <SideSelect which="a" value={a} />
        <SideSelect which="b" value={b} />
        <Link className="btn btn-outline" href={`/compare?a=${encodeURIComponent(b)}&b=${encodeURIComponent(a)}`}>
          ⇄ 交换
        </Link>
      </div>

      {!listQ.settled || !cmpQ.settled ? (
        <SkeletonBlock rows={4} />
      ) : !hasData ? (
        <Card>
          <EmptyState
            icon="⇄"
            title="暂无可对比的数据"
            hint="两个仓库都未收录（或后端未连接且演示数据中没有该仓库）。先从榜单选择已收录的仓库。"
            action={
              <Link href="/" className="btn btn-outline">
                去榜单选择
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <div className="compare-grid">
            {[sa, sb].map((s, i) => (
              <div key={i} className="compare-side">
                <h2>
                  {i === 0 ? "A · " : "B · "}
                  {s.full_name}
                </h2>
                {s.description && <p className="compare-desc">{s.description}</p>}
                <div style={{ marginTop: 12 }}>
                  {s.tier && <TierBadge tier={s.tier} />}
                  <span className="meta" style={{ marginLeft: 8 }}>
                    {s.primary_language ?? "语言未知"}
                  </span>
                </div>
                <StatGrid>
                  <StatCard label="★ Stars" value={fmtNum(s.stars)} tone="signal" />
                  <StatCard label="Forks" value={fmtNum(s.forks)} />
                  <StatCard label="Open Issues" value={fmtNum(s.open_issues ?? 0)} />
                </StatGrid>
                <h3>Topics{i === 0 && shared_topics.length > 0 ? "（青色为共同主题）" : ""}</h3>
                <TopicRow topics={s.topics ?? []} />
              </div>
            ))}
          </div>

          <Card title="差异速览">
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>指标</th>
                    <th className="num">{sa.full_name}</th>
                    <th className="num">{sb.full_name}</th>
                    <th className="num">差值（A − B）</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>★ Stars</td>
                    <td className="num num-strong">{fmtNum(sa.stars)}</td>
                    <td className="num num-strong">{fmtNum(sb.stars)}</td>
                    <td className="num">{fmtNum(sa.stars - sb.stars)}</td>
                  </tr>
                  <tr>
                    <td>Forks</td>
                    <td className="num">{fmtNum(sa.forks)}</td>
                    <td className="num">{fmtNum(sb.forks)}</td>
                    <td className="num">{fmtNum(sa.forks - sb.forks)}</td>
                  </tr>
                  <tr>
                    <td>Open Issues</td>
                    <td className="num">{fmtNum(sa.open_issues ?? 0)}</td>
                    <td className="num">{fmtNum(sb.open_issues ?? 0)}</td>
                    <td className="num">{fmtNum((sa.open_issues ?? 0) - (sb.open_issues ?? 0))}</td>
                  </tr>
                  <tr>
                    <td>共同 topics</td>
                    <td className="num" colSpan={2}>
                      {shared_topics.length > 0 ? shared_topics.join("、") : "无共同主题"}
                    </td>
                    <td className="num">{shared_topics.length}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

export default function ComparePage() {
  return (
    <Suspense fallback={<div className="container"><SkeletonBlock rows={4} /></div>}>
      <CompareInner />
    </Suspense>
  );
}
