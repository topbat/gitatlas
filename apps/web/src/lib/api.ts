"use client";

/**
 * 数据层：所有页面经由 apiFetch / apiSend 访问 apps/api（默认 http://localhost:4000）。
 * 后端不可达或非 2xx 时返回内置演示数据（fallback），页面永不白屏。
 *
 * 数据获取策略：客户端组件 + useEffect（而非 server 组件 try/catch），理由：
 *  1. next build 预渲染时不发起网络请求 —— 构建不依赖 localhost:4000 是否在线，恒定全绿；
 *     若用 server 组件 fetch，构建期每次预渲染都会真的去连后端（超时拖慢构建、404/异常路径也要兜底）。
 *  2. 首屏先把 fallback 内容渲染出来（fetch 不阻塞 SSR shell），真实数据到达后热替换；
 *  3. 榜单/指标是强动态数据，客户端拉取 + no-store 语义更合适。
 */
import { useCallback, useEffect, useState } from "react";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:4000";

export type ApiResult<T> = { data: T; live: boolean };

export async function apiFetch<T>(path: string, fallback: T): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return { data: fallback, live: false };
    const data = (await res.json()) as T;
    return { data, live: true };
  } catch {
    return { data: fallback, live: false };
  }
}

/** POST JSON：写操作（提问 / 笔记 / 收藏）同样走降级模式，失败返回 fallback + live=false */
export async function apiSend<T>(path: string, body: unknown, fallback: T): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      cache: "no-store",
      body: JSON.stringify(body),
    });
    if (!res.ok) return { data: fallback, live: false };
    const data = (await res.json()) as T;
    return { data, live: true };
  } catch {
    return { data: fallback, live: false };
  }
}

/**
 * 客户端数据钩子：初始即渲染 fallback，后端数据到达后替换；path 为 null 表示暂不可取（等待依赖）。
 * settled：首次请求是否已结束 —— false 时页面渲染 Skeleton，避免「骨架屏 → 演示数据」闪烁错位。
 * retry：手动重新拉取（ErrorBanner 的重试按钮用）。
 */
export function useApi<T>(path: string | null, fallback: T): ApiResult<T> & {
  loading: boolean;
  settled: boolean;
  retry: () => void;
} {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<ApiResult<T> & { loading: boolean; settled: boolean }>({
    data: fallback,
    live: false,
    loading: path !== null,
    settled: false,
  });

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, settled: false }));
    apiFetch(path, fallback).then((r) => {
      if (!cancelled) setState({ data: r.data, live: r.live, loading: false, settled: true });
    });
    return () => {
      cancelled = true;
    };
    // fallback 为稳定的模块级常量，不需要进依赖数组
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, nonce]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);

  return { ...state, retry };
}

/* ---------- 本地降级存储（写操作服务不可用时落 localStorage，配合「演示数据」提示） ---------- */

export function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocalJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 隐私模式等场景写不进就放弃，页面照常渲染 */
  }
}
