"use client";

/**
 * UI 组件库（纯 CSS，无第三方组件库）。
 * 设计 token 见 app/globals.css：墨 #0B1220 / 信号青 #2DD4BF / 琥珀 #F59E0B。
 * 信息层级：每页一个 H1（.page-h1）；关键数字 StatCard 28px；辅助说明 muted 13px；
 * 按钮两级：主（青底墨字 .btn-primary）/ 次（描边 .btn-outline）。
 */
import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";

/* ---------- 数字格式 ---------- */

export function fmtNum(n: number) {
  return n.toLocaleString("en-US");
}

/* ---------- 按钮 ---------- */

type BtnKind = "primary" | "outline" | "ghost";

export function Btn({
  kind = "outline",
  loading = false,
  className = "",
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind; loading?: boolean }) {
  return (
    <button
      className={`btn btn-${kind}${loading ? " is-loading" : ""} ${className}`.trim()}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <span className="btn-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

/* ---------- 徽章 ---------- */

export type BadgeTone = "plain" | "info" | "ok" | "warn" | "err" | "infer" | "demo" | "signal";

const TONE_CLASS: Record<BadgeTone, string> = {
  plain: "badge-plain",
  info: "badge-info",
  ok: "badge-ok",
  warn: "badge-warn",
  err: "badge-err",
  infer: "badge-infer",
  demo: "badge-demo",
  signal: "badge-signal",
};

export function Badge({
  tone = "plain",
  children,
  title,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span className={`badge ${TONE_CLASS[tone]}`} title={title}>
      {children}
    </span>
  );
}

/** Tier 徽章：A=可运行度高（绿）/ B=中等（琥珀）/ C=待评估（灰） */
export function TierBadge({ tier }: { tier: "A" | "B" | "C" }) {
  const tone: BadgeTone = tier === "A" ? "ok" : tier === "B" ? "warn" : "plain";
  return (
    <Badge tone={tone} title={`可运行度 ${tier} 级`}>
      Tier {tier}
    </Badge>
  );
}

/** 安全评级徽章：high=静态审计未发现风险 / medium=人工复核通过 / caution=安装前请自行审阅 */
export function RatingBadge({ rating }: { rating?: string }) {
  const r = (rating ?? "unrated").toLowerCase();
  const tone: BadgeTone =
    ["high", "safe", "verified"].includes(r)
      ? "ok"
      : ["medium", "reviewed"].includes(r)
        ? "info"
        : ["caution", "low", "warn", "flagged"].includes(r)
          ? "warn"
          : "plain";
  const label = tone === "ok" ? "评级 高" : tone === "info" ? "评级 中" : tone === "warn" ? "评级 谨慎" : "未评级";
  return (
    <Badge tone={tone} title="安全评级">
      {label}
    </Badge>
  );
}

/** 置信度徽章：≥0.8 高（绿）/ ≥0.6 中（琥珀）/ 其余 低（灰） */
export function ConfidenceBadge({ confidence }: { confidence: number }) {
  const pct = Math.round(confidence * 100);
  const tone: BadgeTone = confidence >= 0.8 ? "ok" : confidence >= 0.6 ? "warn" : "plain";
  const level = tone === "ok" ? "高" : tone === "warn" ? "中" : "低";
  return (
    <Badge tone={tone} title="置信度">
      置信度 {level} · {pct}%
    </Badge>
  );
}

/** 事实 / 推断标记（BRAND §5：说不出证据就标注「推断」） */
export function FactBadge({ fact }: { fact: boolean }) {
  return <Badge tone={fact ? "ok" : "infer"}>{fact ? "事实" : "推断"}</Badge>;
}

export function DemoBadge() {
  return (
    <Badge tone="demo" title="后端未连接，当前展示内置演示内容">
      演示数据
    </Badge>
  );
}

/* ---------- 卡片 ---------- */

export function Card({
  title,
  extra,
  children,
  className = "",
}: {
  title?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`.trim()}>
      {(title || extra) && (
        <div className="card-head">
          {typeof title === "string" ? <h2>{title}</h2> : title}
          {extra && <div className="card-extra">{extra}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/* ---------- StatCard：大数字 28px + 标签 + 趋势位 ---------- */

export function StatCard({
  label,
  value,
  trend,
  tone = "plain",
}: {
  label: string;
  value: ReactNode;
  trend?: ReactNode;
  tone?: "plain" | "signal" | "amber";
}) {
  return (
    <div className={`statcard statcard-${tone}`}>
      <div className="statcard-label">{label}</div>
      <div className="statcard-value">{value}</div>
      {trend && <div className="statcard-trend">{trend}</div>}
    </div>
  );
}

/** StatCard 行：桌面自适应多列，<768px 两列 */
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="stat-grid">{children}</div>;
}

/* ---------- Skeleton：加载骨架（shimmer 动画，respects prefers-reduced-motion） ---------- */

export function Skeleton({ h = 16, w = "100%", className = "" }: { h?: number; w?: number | string; className?: string }) {
  return <span className={`skeleton ${className}`.trim()} style={{ height: h, width: w }} aria-hidden="true" />;
}

/** 区块级骨架：标题行 + N 行内容 */
export function SkeletonBlock({ rows = 4, title = true }: { rows?: number; title?: boolean }) {
  return (
    <section className="card" aria-busy="true" aria-label="加载中">
      {title && (
        <div className="skeleton-line">
          <Skeleton h={20} w={180} />
        </div>
      )}
      <div className="skeleton-lines">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} h={14} w={`${88 - i * 12}%`} />
        ))}
      </div>
    </section>
  );
}

/* ---------- EmptyState：图标 + 一句话 + CTA ---------- */

export function EmptyState({
  icon = "◇",
  title,
  hint,
  action,
}: {
  icon?: ReactNode;
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true">
        {icon}
      </div>
      <p className="empty-title">{title}</p>
      {hint && <p className="empty-hint">{hint}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

/* ---------- ErrorBanner：可重试错误横幅 ---------- */

export function ErrorBanner({ message, onRetry }: { message: ReactNode; onRetry?: () => void }) {
  return (
    <div className="error-banner" role="alert">
      <span>{message}</span>
      {onRetry && (
        <Btn kind="outline" className="btn-sm" onClick={onRetry}>
          重试
        </Btn>
      )}
    </div>
  );
}

/* ---------- Toolbar：页面级工具行（搜索 / 筛选 chips / 元信息） ---------- */

export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="toolbar">{children}</div>;
}

export function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className={`chip${active ? " chip-active" : ""}`} aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  );
}

/* ---------- Tabs：键盘可达（roving tabindex + 方向键）+ data-tab 记忆（localStorage） ---------- */

export type TabDef<K extends string> = { key: K; label: string; badge?: string };

export function Tabs<K extends string>({
  name,
  tabs,
  active,
  onChange,
}: {
  name: string;
  tabs: TabDef<K>[];
  active: K;
  onChange: (key: K) => void;
}) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // 记忆：进入页面时恢复上次停留的 tab（按 data-tab 值存取）
  useEffect(() => {
    try {
      const saved = localStorage.getItem(`gitatlas:tab:${name}`);
      if (saved && saved !== active && tabs.some((t) => t.key === saved)) {
        onChange(saved as K);
      }
    } catch {
      /* localStorage 不可用时跳过记忆 */
    }
    // 仅在挂载与 name 变化时恢复一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  useEffect(() => {
    try {
      localStorage.setItem(`gitatlas:tab:${name}`, active);
    } catch {
      /* ignore */
    }
  }, [name, active]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const idx = tabs.findIndex((t) => t.key === active);
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].key);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="tabs" role="tablist" aria-label={`${name} 标签页`} onKeyDown={onKeyDown}>
      {tabs.map((t, i) => (
        <button
          key={t.key}
          ref={(el) => {
            tabRefs.current[i] = el;
          }}
          type="button"
          role="tab"
          data-tab={t.key}
          aria-selected={active === t.key}
          tabIndex={active === t.key ? 0 : -1}
          className={`tab${active === t.key ? " tab-active" : ""}`}
          onClick={() => onChange(t.key)}
        >
          {t.label}
          {t.badge && <span className="tab-badge">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------- Toast：右上角自动消失（3.2s） ---------- */

export type ToastTone = "ok" | "warn" | "err";
type ToastItem = { id: number; text: string; tone: ToastTone };

const toastListeners = new Set<(t: ToastItem) => void>();
let toastSeq = 0;

export function toast(text: string, tone: ToastTone = "ok") {
  const item = { id: ++toastSeq, text, tone };
  toastListeners.forEach((l) => l(item));
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const listener = (t: ToastItem) => {
      setItems((xs) => [...xs, t]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), 3200);
    };
    toastListeners.add(listener);
    return () => {
      toastListeners.delete(listener);
    };
  }, []);

  if (items.length === 0) return null;
  return (
    <div className="toaster" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/* ---------- CopyButton：安装命令一键复制（含 execCommand 兜底） ---------- */

export function CopyButton({ text, label = "复制" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);

  async function copy() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // 剪贴板 API 不可用（http / 旧浏览器）：execCommand 兜底
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch {
        ok = false;
      }
    }
    if (ok) {
      toast("已复制到剪贴板");
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } else {
      toast("复制失败：请手动选中复制", "warn");
    }
  }

  return (
    <Btn kind="outline" className="btn-sm" onClick={copy}>
      {done ? "已复制" : label}
    </Btn>
  );
}
