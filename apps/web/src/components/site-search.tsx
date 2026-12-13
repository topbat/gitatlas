"use client";

/**
 * 全局搜索（顶栏）：回车进 /search?q=；聚焦/输入时请求 /v1/search 展示下拉。
 * 后端不可达时静默（不留错误提示，也不阻断输入与回车跳转）。
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:4000";

type Hit = { fullName: string; description: string | null; stars: number | null };

function normalizeHits(raw: unknown): Hit[] {
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
      ? ((raw as { items: unknown[] }).items as unknown[])
      : [];
  return arr
    .map((v): Hit | null => {
      if (!v || typeof v !== "object") return null;
      const o = v as Record<string, unknown>;
      const fullName = typeof o.fullName === "string" ? o.fullName : typeof o.full_name === "string" ? o.full_name : null;
      if (!fullName) return null;
      return {
        fullName,
        description: typeof o.description === "string" ? o.description : null,
        stars: typeof o.stars === "number" && Number.isFinite(o.stars) ? o.stars : null,
      };
    })
    .filter((h): h is Hit => h !== null)
    .slice(0, 6);
}

export function SiteSearch({ autoFocus = false, id = "global-search" }: { autoFocus?: boolean; id?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function query(next: string) {
    setQ(next);
    if (timer.current) clearTimeout(timer.current);
    const kw = next.trim();
    if (!kw) {
      setHits(null);
      return;
    }
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`${API_BASE}/v1/search?q=${encodeURIComponent(kw)}`, {
          signal: AbortSignal.timeout(3000),
          headers: { Accept: "application/json" },
        });
        if (!res.ok) return; // 静默降级：保留输入，不弹错误
        setHits(normalizeHits(await res.json()));
      } catch {
        /* 后端不可达：静默 */
      }
    }, 220);
  }

  function goSearch() {
    const kw = q.trim();
    setOpen(false);
    if (kw) router.push(`/search?q=${encodeURIComponent(kw)}`);
  }

  return (
    <div className="global-search" ref={boxRef}>
      <span className="global-search-icon" aria-hidden="true">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </span>
      <input
        id={id}
        type="search"
        value={q}
        autoFocus={autoFocus}
        autoComplete="off"
        onChange={(e) => {
          query(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === "Enter") {
            e.preventDefault();
            goSearch();
          }
        }}
        placeholder="搜索仓库、主题、组织…"
        aria-label="全局搜索（回车查看完整结果）"
        aria-expanded={open}
        aria-controls={`${id}-drop`}
      />
      {open && q.trim().length > 0 && (
        <div className="search-drop" id={`${id}-drop`} role="listbox" aria-label="搜索建议">
          {hits === null ? (
            <div className="sr-empty">输入中…</div>
          ) : hits.length === 0 ? (
            <div className="sr-empty">
              没有匹配项（试试 vllm、agent、mcp）· 回车查看完整搜索结果
            </div>
          ) : (
            hits.map((h) => (
              <a
                key={h.fullName}
                className="sr-item"
                href={`/repo/${h.fullName}`}
                role="option"
                aria-selected="false"
                onClick={() => setOpen(false)}
              >
                <span style={{ minWidth: 0 }}>
                  <span className="sr-name">{h.fullName}</span>
                  <span className="sr-desc" style={{ display: "block" }}>
                    {h.description ?? "暂无描述"}
                  </span>
                </span>
                <span className="badge badge-plain tiny">{h.stars === null ? "★ —" : `★ ${h.stars}`}</span>
              </a>
            ))
          )}
        </div>
      )}
    </div>
  );
}
