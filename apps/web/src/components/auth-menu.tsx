"use client";

/**
 * 顶栏账号入口（M3）。
 *
 * - 未登录且 `authEnabled` → 「用 GitHub 登录」，整页跳到 /api/auth/github/start（BFF 原样 302 到 GitHub）；
 * - 已登录 → 头像 + login + 「退出」；
 * - `authEnabled:false`（demo API 未配置 OAuth）或状态接口不可达 → **什么都不渲染**，
 *   保证页头不会出现一个必然失败的死按钮；
 * - 桌面与移动端各挂一份，共享同一个 /api/auth/status 请求（模块级 Promise 去重）。
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AuthStatus, SessionUser } from "@gitatlas/shared";

import { toast } from "./ui";

function asUser(raw: unknown): SessionUser | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string" || typeof obj.login !== "string" || obj.provider !== "github") return null;
  return {
    id: obj.id,
    login: obj.login,
    name: typeof obj.name === "string" ? obj.name : null,
    avatarUrl: typeof obj.avatarUrl === "string" && obj.avatarUrl !== "" ? obj.avatarUrl : null,
    provider: "github",
  };
}

function normalizeStatus(raw: unknown): AuthStatus | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const user = asUser(obj.user);
  const authed = obj.authed === true && user !== null;
  return {
    authed,
    user: authed ? user : null,
    /** 缺失一律按「未开启」处理：宁可少一个入口，也不给死按钮 */
    authEnabled: obj.authEnabled === true,
  };
}

let statusPromise: Promise<AuthStatus | null> | null = null;

/** 桌面 / 移动两份菜单共享登录态：退出后广播，另一份立即同步 */
const AUTH_EVENT = "gitatlas:auth-changed";

function loadStatus(): Promise<AuthStatus | null> {
  if (!statusPromise) {
    statusPromise = (async () => {
      try {
        const res = await fetch("/api/auth/status", {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!res.ok) return null;
        return normalizeStatus((await res.json()) as unknown);
      } catch {
        return null;
      }
    })();
  }
  return statusPromise;
}

/** 退出成功后重置缓存，避免另一份菜单还显示旧登录态 */
function resetStatus(next: AuthStatus | null) {
  statusPromise = next ? Promise.resolve(next) : null;
  try {
    window.dispatchEvent(new Event(AUTH_EVENT));
  } catch {
    /* 非浏览器环境忽略 */
  }
}

async function requestLogout(): Promise<void> {
  const opts: RequestInit = {
    cache: "no-store",
    redirect: "manual",
    headers: { Accept: "application/json" },
  };
  /* 先 POST（常规语义）；服务只登记了 GET 时再补一次 */
  let res = await fetch("/api/auth/logout", { ...opts, method: "POST" });
  if (res.status === 405 || res.status === 404) {
    res = await fetch("/api/auth/logout", { ...opts, method: "GET" });
  }
  /* redirect: "manual" 下浏览器把 3xx 变成 opaqueredirect（status 0），视为成功 */
  if (res.type !== "opaqueredirect" && !res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
}

export function AuthMenu({ mobile = false }: { mobile?: boolean }) {
  /** undefined = 状态未知（首帧不渲染，避免 SSR / hydration 不一致） */
  const [status, setStatus] = useState<AuthStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    const sync = () => {
      loadStatus().then((next) => {
        if (alive) setStatus(next);
      });
    };
    sync();
    window.addEventListener(AUTH_EVENT, sync);
    return () => {
      alive = false;
      window.removeEventListener(AUTH_EVENT, sync);
    };
  }, []);

  if (status === undefined) return null;
  if (!status || !status.authEnabled) return null;

  const wrapStyle = {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap" as const,
    ...(mobile
      ? { padding: "10px 4px 4px", borderTop: "1px dashed var(--line)" }
      : { marginLeft: 4 }),
  };

  if (!status.authed || !status.user) {
    return (
      <div style={wrapStyle} aria-label="账号">
        <a
          className="btn btn-outline btn-sm"
          href="/api/auth/github/start"
          title="使用 GitHub OAuth 登录：订阅与通知跨设备同步"
        >
          用 GitHub 登录
        </a>
      </div>
    );
  }

  const user = status.user;

  async function logout() {
    if (busy) return;
    setBusy(true);
    try {
      await requestLogout();
      resetStatus({ authed: false, user: null, authEnabled: true });
      setStatus({ authed: false, user: null, authEnabled: true });
      toast("已退出登录，回到本机匿名数据", "warn");
      router.refresh();
    } catch {
      toast("退出失败：认证服务未连接，稍后重试", "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={wrapStyle} aria-label="账号">
      <Link
        href="/notifications"
        style={{ display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none" }}
        title={`已登录 @${user.login}，查看我的通知`}
      >
        {user.avatarUrl ? (
          <img
            src={user.avatarUrl}
            alt=""
            width={24}
            height={24}
            referrerPolicy="no-referrer"
            style={{ width: 24, height: 24, borderRadius: 999, border: "1px solid var(--line)", display: "block" }}
          />
        ) : (
          <span
            aria-hidden="true"
            style={{
              width: 24,
              height: 24,
              borderRadius: 999,
              border: "1px solid var(--line)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--blue)",
              background: "var(--surface2)",
            }}
          >
            {user.login.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="mono small">@{user.login}</span>
      </Link>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={logout}
        disabled={busy}
        aria-busy={busy}
        title="退出登录（清除服务端会话 cookie）"
      >
        {busy ? "退出中…" : "退出"}
      </button>
    </div>
  );
}
