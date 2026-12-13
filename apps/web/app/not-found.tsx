import Link from "next/link";

/**
 * 全站 404：非法榜单（/trending/xxx）与未收录路径都落到这里。
 * 保留 AppShell 的顶栏与页脚，给出可继续的入口，而不是浏览器默认错误页。
 */
export default function NotFound() {
  return (
    <div className="container">
      <div className="empty" style={{ maxWidth: 640, margin: "48px auto", padding: "44px 26px" }}>
        <div className="empty-icon" aria-hidden="true">
          ⌘
        </div>
        <h1 className="page-h1" style={{ marginBottom: 8 }}>
          404 · 没有这个页面
        </h1>
        <p className="empty-hint">
          链接可能拼错了，或该榜单 / 仓库尚未收录。GitAtlas 的榜单只有六个：
          今日热门、7 日最快增长、增长最快（30d）、使用最广、新项目、最活跃。
        </p>
        <div
          className="empty-action"
          style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}
        >
          <Link href="/" className="btn btn-primary">
            回到首页
          </Link>
          <Link href="/trending/trending_d7" className="btn btn-outline">
            看 7 日增长榜
          </Link>
          <Link href="/methodology" className="btn btn-outline">
            指标口径
          </Link>
        </div>
      </div>
    </div>
  );
}
