"use client";

/**
 * /watch 关注列表（客户端）：
 * - 订阅来自 localStorage（lib/watchlist.ts），本组件不做登录、不请求账号端点；
 * - 逐个 GET /v1/repos/:owner/:repo（并发 + Promise.allSettled + 3s 超时），单个失败只影响该行；
 * - 7 日增量优先用后端字段，缺失时按日序列推算（见 lib/watch-metrics.ts），推不出显示「—」；
 * - 徽标口径与 components/metrics.tsx 一致（阈值见 docs/METRICS.md），这里内联一份避免依赖整合分支。
 */
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Btn, toast } from "@/components/ui";
import { normalizeRepoDetail, type RepoDetailView } from "@/lib/watch-metrics";
import {
  WATCH_EVENT,
  addWatch,
  isValidRepoName,
  normalizeRepoName,
  readWatchlist,
  removeWatch,
  sortByAddedDesc,
  syncWatchSubscription,
  type WatchEntry,
} from "@/lib/watchlist";

const FETCH_TIMEOUT_MS = 3000;

type DetailState =
  | { status: "loading" }
  | { status: "ok"; detail: RepoDetailView }
  | { status: "error"; message: string };

async function fetchRepoDetail(fullName: string): Promise<RepoDetailView> {
  let res: Response;
  try {
    /*
     * 走同源 /api/repos 代理：后端地址是服务端配置，前端 bundle 里拿不到；
     * 直连 API_BASE 会让「后端在 4100」这类本地配置失效。
     */
    res = await fetch(`/api/repos/${fullName}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    throw new Error(name === "TimeoutError" || name === "AbortError" ? "3 秒内没有响应" : "接口不可达");
  }
  if (!res.ok) {
    if (res.status === 404) throw new Error("库里还没有这个仓库");
    throw new Error(`服务返回 ${res.status}`);
  }
  const view = normalizeRepoDetail(await res.json());
  if (!view) throw new Error("返回数据形状不可用");
  return view;
}

/* ------------------------------ 格式化（缺失一律「—」） ------------------------------ */

function fmtInt(n: number | null): string {
  return n === null ? "—" : n.toLocaleString("en-US");
}

function fmtSigned(n: number | null): string {
  if (n === null) return "—";
  const abs = Math.abs(n).toLocaleString("en-US");
  return n > 0 ? `+${abs}` : n < 0 ? `-${abs}` : "0";
}

function fmtGrowth(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  const pct = ratio * 100;
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function fmtAdded(iso: string): string {
  if (!iso) return "时间未知";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "时间未知";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtClock(d: Date | null): string {
  if (!d) return "—";
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/* ------------------------------ 徽标（与 metrics.tsx 同口径） ------------------------------ */

function healthBadge(value: number | null): ReactNode {
  if (value === null) {
    return (
      <span className="badge badge-plain" title="健康度暂无数据">
        健康 —
      </span>
    );
  }
  const tone = value >= 90 ? "ok" : value >= 80 ? "info" : "warn";
  return (
    <span className={`badge badge-${tone}`} title="健康度：8 维加权 0–100（口径见方法论）">
      健康 {Math.round(value)}
    </span>
  );
}

function learnBadge(value: number | null): ReactNode {
  if (value === null) {
    return (
      <span className="badge badge-plain" title="可学习性暂无数据">
        可学 —
      </span>
    );
  }
  const tone = value >= 85 ? "ok" : value >= 75 ? "info" : "warn";
  return (
    <span className={`badge badge-${tone}`} title="可学习性：7 维加权 0–100（口径见方法论）">
      可学 {Math.round(value)}
    </span>
  );
}

function confBadge(value: number | null): ReactNode {
  if (value === null) {
    return (
      <span className="badge badge-plain" title="可信度由榜单计算，详情端点暂未返回">
        可信度 —
      </span>
    );
  }
  const tone = value >= 0.8 ? "ok" : value >= 0.6 ? "info" : "warn";
  return (
    <span className={`badge badge-${tone}`} title="C = 数据完整度 × 来源一致性 × 防刷信号">
      可信度 {value.toFixed(2)}
    </span>
  );
}

function deltaBadge(detail: RepoDetailView): ReactNode {
  if (detail.delta7d === null && detail.growth7d === null) {
    return (
      <span className="badge badge-plain" title="日序列不足 7 天，无法给出 7 日增量">
        7 日 —
      </span>
    );
  }
  const tone = detail.delta7d === null || detail.delta7d === 0 ? "plain" : detail.delta7d > 0 ? "ok" : "err";
  return (
    <span
      className={`badge badge-${tone}`}
      title={detail.derived ? "按仓库 30 日 star 日序列推算" : "后端返回的 7 日增量"}
    >
      7 日 {fmtSigned(detail.delta7d)} · {fmtGrowth(detail.growth7d)}
    </span>
  );
}

/* ------------------------------ 单行卡片 ------------------------------ */

function WatchCard({
  entry,
  state,
  onRemove,
  onRetry,
}: {
  entry: WatchEntry;
  state: DetailState | undefined;
  onRemove: (fullName: string) => void;
  onRetry: () => void;
}) {
  const slash = entry.fullName.indexOf("/");
  const owner = slash > 0 ? entry.fullName.slice(0, slash) : entry.fullName;
  const name = slash > 0 ? entry.fullName.slice(slash + 1) : "";
  const detail = state?.status === "ok" ? state.detail : null;

  return (
    <article className="card tight">
      <div className="card-head" style={{ marginBottom: 6 }}>
        <h2 style={{ fontSize: 15 }}>
          <Link href={`/repo/${entry.fullName}`} className="link mono">
            {owner}
            <span className="faint">/</span>
            {name}
          </Link>
          {detail?.archived && (
            <span className="badge badge-warn" style={{ marginLeft: 8 }}>
              已归档
            </span>
          )}
        </h2>
        <div className="card-extra">
          <span className="tiny">添加于 {fmtAdded(entry.addedAt)}</span>
          <Btn
            kind="ghost"
            className="btn-sm"
            onClick={() => onRemove(entry.fullName)}
            aria-label={`移除关注 ${entry.fullName}`}
          >
            移除
          </Btn>
        </div>
      </div>

      {state?.status === "loading" && (
        <div className="faint tiny" aria-live="polite">
          取数中…
        </div>
      )}

      {state?.status === "error" && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="badge badge-err">取数失败</span>
          <span className="faint tiny">{state.message}（其它订阅不受影响）</span>
          <Btn kind="ghost" className="btn-sm" onClick={onRetry}>
            重试
          </Btn>
        </div>
      )}

      {detail && (
        <>
          <p className="faint" style={{ margin: "0 0 10px", fontSize: 13 }}>
            {detail.description ?? "暂无描述"}
          </p>
          <div className="chips">
            <span className="badge badge-plain">{detail.primaryLanguage ?? "语言 —"}</span>
            <span className="badge badge-plain">★ {fmtInt(detail.stars)}</span>
            {deltaBadge(detail)}
            {healthBadge(detail.health)}
            {learnBadge(detail.learn)}
            {confBadge(detail.confidence)}
          </div>
          <div
            style={{ marginTop: 10, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}
          >
            <Link href={`/repo/${entry.fullName}`} className="link tiny">
              进入深读 →
            </Link>
            <span className="faint tiny">
              {detail.seriesEnd ? `序列截至 ${detail.seriesEnd}` : "该仓库暂无日序列"}
              {detail.derived ? " · 7 日增量按日序列推算" : ""}
            </span>
          </div>
        </>
      )}
    </article>
  );
}

/* ------------------------------ 页面主体 ------------------------------ */

export function WatchList() {
  /** null = 还没读过本机存储（SSR 首帧），避免水合前后数字不一致 */
  const [entries, setEntries] = useState<WatchEntry[] | null>(null);
  const [details, setDetails] = useState<Record<string, DetailState>>({});
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  /** 单行重试：记录要强制刷新的一行（n 只用来触发 effect 重跑） */
  const [retry, setRetry] = useState<{ name: string; n: number } | null>(null);

  /* 读存储 + 监听其它页面 / 本页的写操作 */
  useEffect(() => {
    const sync = () => setEntries(readWatchlist());
    sync();
    window.addEventListener(WATCH_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(WATCH_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  /* 并发取数：每个订阅独立成败 */
  useEffect(() => {
    if (!entries) return;
    if (entries.length === 0) {
      setDetails({});
      setFetchedAt(null);
      return;
    }
    let cancelled = false;
    /* 已有成功结果的仓库不重复取数（删除/新增时不会整页闪回 skeleton）；重试的那一行强制重新取 */
    setDetails((prev) => {
      const next: Record<string, DetailState> = {};
      for (const e of entries) {
        const old = prev[e.fullName];
        next[e.fullName] =
          old?.status === "ok" && retry?.name !== e.fullName ? old : { status: "loading" };
      }
      return next;
    });
    setFetchedAt(null);

    Promise.allSettled(entries.map((e) => fetchRepoDetail(e.fullName))).then((results) => {
      if (cancelled) return;
      const next: Record<string, DetailState> = {};
      results.forEach((res, i) => {
        const fullName = entries[i].fullName;
        if (res.status === "fulfilled") {
          next[fullName] = { status: "ok", detail: res.value };
        } else {
          const reason: unknown = res.reason;
          next[fullName] = {
            status: "error",
            message: reason instanceof Error ? reason.message : "请求失败",
          };
        }
      });
      setDetails(next);
      setFetchedAt(new Date());
    });

    return () => {
      cancelled = true;
    };
  }, [entries, retry]);

  const sorted = useMemo(() => sortByAddedDesc(entries ?? []), [entries]);

  const stats = useMemo(() => {
    let with7d = 0;
    let asOf: string | null = null;
    for (const e of sorted) {
      const state = details[e.fullName];
      if (state?.status !== "ok") continue;
      if (state.detail.delta7d !== null) with7d += 1;
      const end = state.detail.seriesEnd;
      if (end && (asOf === null || end > asOf)) asOf = end;
    }
    const failed = sorted.filter((e) => details[e.fullName]?.status === "error").length;
    return { total: sorted.length, with7d, failed, asOf };
  }, [sorted, details]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = input.trim();
    if (raw === "") {
      setInputError("请输入 owner/repo，例如 vllm-project/vllm");
      return;
    }
    if (!isValidRepoName(raw)) {
      setInputError("格式不对：应为 owner/repo（owner 与仓库名各一段，只能含字母、数字、- . _）");
      return;
    }
    const name = normalizeRepoName(raw);
    if (readWatchlist().some((e) => e.fullName.toLowerCase() === name.toLowerCase())) {
      setInputError(`${name} 已经在关注列表里`);
      return;
    }
    addWatch(name);
    setInput("");
    setInputError(null);
    toast(`已关注 ${name}（仅存在这台设备）`);
  }

  function handleRemove(fullName: string) {
    removeWatch(fullName);
    syncWatchSubscription(fullName, "unsubscribe");
    toast(`已取消关注 ${fullName}`, "warn");
  }

  const loaded = entries !== null;

  return (
    <>
      <div className="stat-grid">
        <div className="statcard">
          <div className="statcard-label">订阅仓库</div>
          <div className="statcard-value">{loaded ? stats.total : "—"}</div>
          <div className="faint tiny">
            按添加时间倒序排列{loaded && stats.failed > 0 ? ` · ${stats.failed} 个取数失败` : ""}
          </div>
        </div>
        <div className="statcard">
          <div className="statcard-label">有 7 日数据</div>
          <div className={`statcard-value${stats.with7d > 0 ? " statcard-signal" : ""}`}>
            {loaded ? stats.with7d : "—"}
            <span className="unit">/ {loaded ? stats.total : "—"}</span>
          </div>
          <div className="faint tiny">
            {!loaded
              ? "等待读取本机订阅"
              : stats.total === 0
                ? "还没有订阅任何仓库"
                : stats.failed > 0
                  ? "取数失败的仓库不计入"
                  : stats.with7d === 0
                    ? "日序列不足 7 天，显示「—」"
                    : "增量按 30 日 star 序列推算"}
          </div>
        </div>
        <div className="statcard">
          <div className="statcard-label">取数时间</div>
          <div className="statcard-value" style={{ fontSize: 18 }}>
            {fmtClock(fetchedAt)}
          </div>
          <div className="faint tiny">
            {stats.asOf ? `数据截至 ${stats.asOf}` : "数据截至 —"} · 刷新页面重新取数
          </div>
        </div>
      </div>

      <form className="toolbar" onSubmit={handleSubmit} noValidate>
        <input
          type="search"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (inputError) setInputError(null);
          }}
          placeholder="粘贴 owner/repo 手动添加"
          aria-label="要关注的仓库（owner/repo）"
          aria-invalid={inputError !== null}
          aria-describedby={inputError !== null ? "watch-add-error" : undefined}
          style={{ minWidth: 260, flex: "1 1 260px", maxWidth: 380 }}
        />
        <Btn kind="primary" type="submit">
          加入关注
        </Btn>
        <span className="faint tiny">只校验格式，不改动你的订阅</span>
      </form>

      {inputError && (
        <div className="badge badge-err" id="watch-add-error" role="alert" style={{ marginBottom: 12 }}>
          {inputError}
        </div>
      )}

      {!loaded && <div className="empty">正在读取本机订阅…</div>}

      {loaded && sorted.length === 0 && (
        <div className="empty">
          <div className="empty-icon" aria-hidden="true">
            ☆
          </div>
          <b>还没有关注任何仓库</b>
          <p className="empty-hint">
            在仓库页点「☆ 关注」即可加入，也可以在上方粘贴 <span className="mono">owner/repo</span> 手动添加。
            订阅以本机为准，不需要登录；匿名同步到服务端后才会出现在通知页。
          </p>
          <div className="empty-action">
            <Link href="/trending/trending_d7" className="btn btn-primary btn-sm">
              去看 7 日增长榜
            </Link>
          </div>
        </div>
      )}

      {loaded && sorted.length > 0 && (
        <div style={{ display: "grid", gap: 12, marginTop: 4 }}>
          {sorted.map((entry) => (
            <WatchCard
              key={entry.fullName}
              entry={entry}
              state={details[entry.fullName]}
              onRemove={handleRemove}
              onRetry={() => setRetry((r) => ({ name: entry.fullName, n: (r?.n ?? 0) + 1 }))}
            />
          ))}
        </div>
      )}

      <div className="data-note">
        <span>
          取数时间 <span className="mono">{fmtClock(fetchedAt)}</span>（本机）
        </span>
        <span>· 逐个请求 /v1/repos/:owner/:repo，3s 超时，单个失败不影响其它行</span>
        <span>· 订阅存在本机 localStorage（gitatlas.watch.v1），并 best-effort 同步给服务端；跨设备同步待接入</span>
      </div>

      <div className="callout">
        <b>这里的数字不是承诺。</b>
        健康 / 可学来自评分台账，可信度来自榜单计算；详情端点暂时不返回可信度时显示「—」，不补造。
        7 日增量优先用后端字段，缺失时按 30 日 star 日序列推算并标注来源；序列跨不满 7 天就显示「—」。
        通知在 /notifications 查看；本页不发任何通知。
      </div>
    </>
  );
}
