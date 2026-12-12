"use client";

/**
 * 榜单行组件：榜单页与搜索页共用。
 * 行 hover 高亮 + 整行可点击进详情；排名徽章（前 3 名青色）；★ 右对齐等宽数字。
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TierBadge, fmtNum } from "./ui";
import type { RepoRow } from "@/lib/types";

export function RankingTable({ items, startIndex = 0 }: { items: RepoRow[]; startIndex?: number }) {
  const router = useRouter();
  return (
    <div className="table-scroll">
      <table className="table table-click">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>仓库</th>
            <th>语言</th>
            <th className="num">★ Stars</th>
            <th className="num">Forks</th>
            <th>Tier</th>
          </tr>
        </thead>
        <tbody>
          {items.map((r, i) => {
            const rank = startIndex + i + 1;
            return (
              <tr
                key={r.id}
                onClick={() => router.push(`/repo/${r.fullName}`)}
                title={`进入 ${r.fullName} 详情`}
              >
                <td className="num">
                  <span className={`rank-badge${rank <= 3 ? " rank-top" : ""}`}>{rank}</span>
                </td>
                <td>
                  <Link
                    href={`/repo/${r.fullName}`}
                    className="repo-link"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {r.fullName}
                    {r.description && <span className="table-sub">{r.description}</span>}
                  </Link>
                </td>
                <td>{r.primaryLanguage ?? "—"}</td>
                <td className="num num-strong">★ {fmtNum(r.stars)}</td>
                <td className="num">{fmtNum(r.forks)}</td>
                <td>
                  <TierBadge tier={r.tier} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
