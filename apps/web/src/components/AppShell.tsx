"use client";

/**
 * 全局壳：顶栏（Logo + 全局搜索 + 导航）+ 内容容器（max-width 1200）+ 页脚。
 * - 当前导航项高亮（信号青下划线，aria-current）；
 * - 全局搜索回车进 /search?q=；
 * - <768px 折叠为汉堡（details/summary）。
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Toaster } from "./ui";

const NAV = [
  { href: "/", label: "榜单" },
  { href: "/skills", label: "技能目录" },
  { href: "/ops", label: "运维看板" },
] as const;

function Logo() {
  return (
    <Link href="/" className="logo" aria-label="GitAtlas 码图志 首页">
      {/* 折叠地图 + 三节点路线 + 琥珀图钉（BRAND §2 概念的极简版） */}
      <svg className="logo-mark" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <rect x="2.5" y="4" width="19" height="16" rx="3" fill="none" stroke="#2DD4BF" strokeWidth="1.6" />
        <path d="M8.8 4.4v15.2M15.2 4.4v15.2" stroke="#2DD4BF" strokeWidth="1.1" opacity="0.55" />
        <path d="M6 15.5 10 11l3.4 2.6L18 9" fill="none" stroke="#38BDF8" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="18" cy="9" r="1.8" fill="#F59E0B" stroke="#0B1220" strokeWidth="0.8" />
      </svg>
      <span className="logo-name">GitAtlas</span>
      <span className="logo-zh">码图志</span>
    </Link>
  );
}

function SearchForm({ autoFocus = false }: { autoFocus?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      className="global-search"
      role="search"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        const query = q.trim();
        if (query) router.push(`/search?q=${encodeURIComponent(query)}`);
      }}
    >
      <span className="global-search-icon" aria-hidden="true">
        ⌕
      </span>
      <input
        type="search"
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => setQ(e.target.value)}
        placeholder="搜索仓库、主题，回车确认"
        aria-label="全局搜索"
      />
    </form>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const burgerRef = useRef<HTMLDetailsElement>(null);

  function isActive(href: string) {
    return href === "/" ? pathname === "/" : pathname.startsWith(href);
  }

  const navLinks = NAV.map((n) => (
    <Link
      key={n.href}
      href={n.href}
      className={`topnav-item${isActive(n.href) ? " topnav-active" : ""}`}
      aria-current={isActive(n.href) ? "page" : undefined}
      onClick={() => burgerRef.current?.removeAttribute("open")}
    >
      {n.label}
    </Link>
  ));

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Logo />
          <div className="topbar-search">
            <SearchForm />
          </div>
          <nav className="topnav" aria-label="主导航">
            {navLinks}
          </nav>
          {/* 移动端汉堡：details/summary，无 JS 也能展开 */}
          <details className="burger" ref={burgerRef}>
            <summary aria-label="打开菜单">☰</summary>
            <div className="burger-panel">
              <SearchForm />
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
          <span className="footer-slogan">读懂 GitHub，从发现到跑起来。</span>
          <nav className="footer-links" aria-label="页脚导航">
            <Link href="/docs">文档与口径</Link>
            <Link href="/ops">运维看板</Link>
            <Link href="/compare?a=vllm-project/vllm&b=openai/codex">仓库对比</Link>
          </nav>
        </div>
      </footer>

      <Toaster />
    </div>
  );
}
