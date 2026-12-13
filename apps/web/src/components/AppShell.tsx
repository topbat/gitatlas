"use client";

/**
 * 全局壳：顶栏（品牌 + 全局搜索 + 导航）+ 内容容器 + 页脚。
 * - 导航：首页 / 趋势 / 对比 / 关注 / 方法论 / 采集看板；当前项蓝墨下划线（aria-current）。
 * - 搜索：回车进 /search?q=；聚焦下拉展示 /v1/search 结果（失败静默）。
 * - <860px 折叠为汉堡（details/summary，无 JS 也能展开）。
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, type ReactNode } from "react";
import { AuthMenu } from "./auth-menu";
import { SiteSearch } from "./site-search";
import { Toaster } from "./ui";

type NavItem = { href?: string; label: string; match?: string; pending?: string };

const NAV: NavItem[] = [
  { href: "/", label: "首页", match: "/" },
  { href: "/trending/trending_d7", label: "趋势", match: "/trending" },
  { href: "/compare", label: "对比", match: "/compare" },
  { href: "/watch", label: "关注", match: "/watch" },
  { href: "/notifications", label: "通知", match: "/notifications" },
  { href: "/methodology", label: "方法论", match: "/methodology" },
  { href: "/collect", label: "采集看板", match: "/collect" },
];

function Logo() {
  return (
    <Link href="/" className="logo" aria-label="GitAtlas 码图志 首页">
      {/* 折叠地图 + 三节点路线 + 目的地图钉 */}
      <svg className="logo-mark" viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
        <rect
          x="2"
          y="2"
          width="28"
          height="28"
          rx="8"
          fill="rgba(29,78,216,0.07)"
          stroke="#1D4ED8"
          strokeWidth="1.2"
        />
        <path d="M9.5 10.5 16 7.5l6.5 3v11l-6.5 3-6.5-3z" fill="none" stroke="#1D4ED8" strokeWidth="1.5" />
        <path d="M16 7.5v14M9.5 10.5l6.5 3 6.5-3" fill="none" stroke="#1D4ED8" strokeWidth="1.1" opacity="0.6" />
        <circle cx="16" cy="17" r="1.7" fill="#B45309" />
      </svg>
      <span className="logo-name">GitAtlas</span>
      <span className="logo-zh">码图志</span>
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const burgerRef = useRef<HTMLDetailsElement>(null);

  function isActive(item: NavItem) {
    if (!item.match) return false;
    return item.match === "/" ? pathname === "/" : pathname.startsWith(item.match);
  }

  const navLinks = NAV.map((item) => {
    if (!item.href) {
      return (
        <span key={item.label} className="topnav-item nav-pending" title={item.pending} aria-disabled="true">
          {item.label}
        </span>
      );
    }
    const active = isActive(item);
    return (
      <Link
        key={item.href}
        href={item.href}
        className={`topnav-item${active ? " topnav-active" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => burgerRef.current?.removeAttribute("open")}
      >
        {item.label}
      </Link>
    );
  });

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Logo />
          <div className="topbar-search">
            <SiteSearch />
          </div>
          <nav className="topnav" aria-label="主导航">
            {navLinks}
          </nav>
          <AuthMenu />
          {/* 移动端汉堡：details/summary，无 JS 也能展开 */}
          <details className="burger" ref={burgerRef}>
            <summary aria-label="打开菜单">☰</summary>
            <div className="burger-panel">
              <SiteSearch id="global-search-mobile" />
              <AuthMenu mobile />
              <nav className="burger-nav" aria-label="移动端导航">
                {navLinks}
              </nav>
            </div>
          </details>
        </div>
      </header>

      <main className="content">{children}</main>

      <footer className="footer">
        <div className="footer-inner">
          <span>
            <b>GitAtlas · 码图志</b> — 读懂 GitHub：从「发现」到「跑起来」。
          </span>
          <nav className="footer-links" aria-label="页脚导航">
            <Link href="/methodology">指标口径</Link>
            <Link href="/docs">文档与端点</Link>
            <Link href="/ops">采集看板</Link>
            <Link href="/compare?a=vllm-project/vllm&b=openai/codex">仓库对比</Link>
          </nav>
        </div>
      </footer>

      <Toaster />
    </div>
  );
}
