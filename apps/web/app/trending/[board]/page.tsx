import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RankingBoardTable } from "@/components/ranking-board";
import { fmtAsOf } from "@/lib/format";
import {
  BOARD_META,
  boardHref,
  CONF_THRESHOLD,
  facetValues,
  filterRankingItems,
  isRankingBoard,
  parseBoardFilters,
  RANKING_BOARDS,
  toggleConfHref,
  toggleFilterHref,
  type BoardFilters,
  type RankingBoard,
} from "@/lib/ranking";
import { getRankingBoard } from "@/lib/server-api";

/** 榜单是强动态数据 + URL 筛选：请求时渲染，构建期不访问后端 */
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ board: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { board } = await params;
  if (!isRankingBoard(board)) return { title: "榜单不存在 · GitAtlas" };
  return {
    title: `${BOARD_META[board].label} · 趋势榜单 · GitAtlas`,
    description: BOARD_META[board].desc,
  };
}

function FilterChips({
  board,
  filters,
  languages,
  categories,
}: {
  board: RankingBoard;
  filters: BoardFilters;
  languages: string[];
  categories: string[];
}) {
  return (
    <div className="toolbar" style={{ marginTop: 0 }}>
      {languages.length > 1 && (
        <div className="chips" role="group" aria-label="语言筛选">
          <span className="chip-group-label">语言</span>
          <Link
            href={boardHref(board, { ...filters, lang: null })}
            className={`chip${filters.lang === null ? " chip-active" : ""}`}
            aria-current={filters.lang === null ? "true" : undefined}
          >
            全部
          </Link>
          {languages.map((lang) => (
            <Link
              key={lang}
              href={toggleFilterHref(board, filters, "lang", lang)}
              className={`chip${filters.lang === lang ? " chip-active" : ""}`}
              aria-current={filters.lang === lang ? "true" : undefined}
            >
              {lang}
            </Link>
          ))}
        </div>
      )}

      {categories.length > 1 && (
        <div className="chips" role="group" aria-label="分类筛选">
          <span className="chip-group-label">分类</span>
          <Link
            href={boardHref(board, { ...filters, category: null })}
            className={`chip${filters.category === null ? " chip-active" : ""}`}
            aria-current={filters.category === null ? "true" : undefined}
          >
            全部
          </Link>
          {categories.map((cat) => (
            <Link
              key={cat}
              href={toggleFilterHref(board, filters, "category", cat)}
              className={`chip${filters.category === cat ? " chip-active" : ""}`}
              aria-current={filters.category === cat ? "true" : undefined}
            >
              {cat}
            </Link>
          ))}
        </div>
      )}

      <Link
        href={toggleConfHref(board, filters)}
        className="switch-label"
        aria-pressed={filters.conf}
        role="switch"
        aria-checked={filters.conf}
        title={`仅看可信度 C ≥ ${CONF_THRESHOLD}`}
      >
        <span className={`switch${filters.conf ? " on" : ""}`} aria-hidden="true" />
        仅看高可信（C ≥ {CONF_THRESHOLD}）
      </Link>
    </div>
  );
}

function EmptyBoard({ board, filters }: { board: RankingBoard; filters: BoardFilters }) {
  const hasFilter = filters.lang !== null || filters.category !== null || filters.conf;
  return (
    <div className="empty" style={{ border: "none" }}>
      <b>{hasFilter ? "没有符合筛选的项目" : "该榜单暂无项目"}</b>
      {hasFilter ? (
        <>
          试试放宽语言 / 分类，或关闭「仅看高可信」。
          <div className="empty-action" style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            <Link href={boardHref(board)} className="btn btn-primary btn-sm">
              清除全部筛选
            </Link>
            {filters.conf && (
              <Link href={boardHref(board, { ...filters, conf: false })} className="btn btn-outline btn-sm">
                关闭「仅看高可信」
              </Link>
            )}
            {filters.lang && (
              <Link href={boardHref(board, { ...filters, lang: null })} className="btn btn-outline btn-sm">
                全部语言
              </Link>
            )}
            {filters.category && (
              <Link href={boardHref(board, { ...filters, category: null })} className="btn btn-outline btn-sm">
                全部分类
              </Link>
            )}
          </div>
        </>
      ) : (
        <>
          榜单服务尚未返回任何条目（准入条件：{BOARD_META[board].desc.replace(/。$/, "")}）。
          可稍后刷新，或先看{" "}
          <Link href="/trending/trending_d7" className="link">
            7 日增长榜
          </Link>
          。
        </>
      )}
    </div>
  );
}

export default async function TrendingPage({ params, searchParams }: PageProps) {
  const { board: boardRaw } = await params;
  if (!isRankingBoard(boardRaw)) notFound();
  const board = boardRaw;

  const sp = await searchParams;
  const filters = parseBoardFilters(sp);
  const { data, live } = await getRankingBoard(board);
  const filtered = filterRankingItems(data.items, filters);
  const facets = facetValues(data.items);
  const meta = BOARD_META[board];

  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">趋势榜单</h1>
        <p className="page-sub">{meta.desc}</p>
      </div>

      <div className="toolbar">
        <div className="chips" role="group" aria-label="榜单切换">
          {RANKING_BOARDS.map((b) => (
            <Link
              key={b}
              href={boardHref(b, filters)}
              className={`chip${b === board ? " chip-active" : ""}`}
              aria-current={b === board ? "true" : undefined}
              title={BOARD_META[b].desc}
            >
              {BOARD_META[b].label}
            </Link>
          ))}
        </div>
        <span className="spacer" />
        <span className="badge badge-plain tiny">
          数据截至 {fmtAsOf(data.asOf)} · 每小时重算
        </span>
      </div>

      <FilterChips
        board={board}
        filters={filters}
        languages={facets.languages}
        categories={facets.categories}
      />

      <div className="card" style={{ padding: "4px 6px" }}>
        <div className="card-head" style={{ padding: "12px 10px 0", marginBottom: 0 }}>
          <h2>{meta.label}</h2>
          <div className="card-extra">
            {live ? (
              <span className="badge badge-ok">实时计算 · rank/v1</span>
            ) : (
              <span className="badge badge-demo">演示数据</span>
            )}
            <span>
              {filtered.length} / {data.items.length} 个项目
            </span>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyBoard board={board} filters={filters} />
        ) : (
          <RankingBoardTable items={filtered} entryRule={meta.desc} />
        )}

        <div className="data-note" style={{ padding: "10px 10px 12px", marginTop: 0 }}>
          <span>
            数据截至 <span className="mono">{fmtAsOf(data.asOf)}</span>
          </span>
          {live ? (
            <span>· 实时计算（{data.scoring?.version ?? "rank/v1"}）</span>
          ) : (
            <span>
              · 演示数据（后端未连接，展示内置样例）
            </span>
          )}
          {data.items.length > 0 && (
            <span>· 公式 {data.scoring?.formula ?? meta.formula}</span>
          )}
        </div>
      </div>

      <div className="callout">
        <b>为什么不是又一个 Trending？</b> 每个条目都给出可验证的因子与置信度，而不是只给一个排名；
        排序只用本榜的 <span className="mono">rank_score</span>（见上方公式），展示的增量与百分比是裸数据，不当排序依据。
        <span className="mono">C &lt; 0.4</span> 的仓库不进入主榜，防刷检测会标记异常增长形态。完整公式见{" "}
        <Link href="/methodology" className="link">
          方法论
        </Link>
        。
      </div>
    </div>
  );
}
