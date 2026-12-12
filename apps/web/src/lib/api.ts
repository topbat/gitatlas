"use client";

/**
 * 数据层：所有页面经由 apiFetch 访问 apps/api（默认 http://localhost:4000）。
 * 后端不可达或非 2xx 时返回内置演示数据（fallback），页面永不白屏。
 *
 * 数据获取策略：客户端组件 + useEffect（而非 server 组件 try/catch），理由：
 *  1. next build 预渲染时不发起网络请求 —— 构建不依赖 localhost:4000 是否在线，恒定全绿；
 *     若用 server 组件 fetch，构建期每次预渲染都会真的去连后端（超时拖慢构建、404/异常路径也要兜底）。
 *  2. 首屏先把 fallback 内容渲染出来（fetch 不阻塞 SSR shell），真实数据到达后热替换；
 *  3. 榜单/指标是强动态数据，客户端拉取 + no-store 语义更合适。
 */
import { useEffect, useState } from "react";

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

/** 客户端数据钩子：初始即渲染 fallback，后端数据到达后替换；path 为 null 表示暂不可取（等待依赖） */
export function useApi<T>(path: string | null, fallback: T): ApiResult<T> & { loading: boolean } {
  const [state, setState] = useState<ApiResult<T> & { loading: boolean }>({
    data: fallback,
    live: false,
    loading: path !== null,
  });

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    apiFetch(path, fallback).then((r) => {
      if (!cancelled) setState({ data: r.data, live: r.live, loading: false });
    });
    return () => {
      cancelled = true;
    };
    // fallback 为稳定的模块级常量，不需要进依赖数组
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  return state;
}
