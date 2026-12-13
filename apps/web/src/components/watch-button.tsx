"use client";

/**
 * 关注按钮（匿名，本机 + 服务端 best-effort）：
 * - 本机状态只读写 localStorage（见 lib/watchlist.ts），离线也照常工作；
 * - 同时 best-effort 同步服务端订阅：/notifications 的通知是按服务端
 *   `subscriptions` 投影的，只写本机就永远收不到通知；失败不回滚本机状态，
 *   也不弹错误（按钮的语义仍是「本机关注」）。
 * - 首帧不知道状态时按钮保持不可见且 disabled，避免「已关注」的仓库先闪一下「☆ 关注」；
 * - 挂载后读一次，并监听 WATCH_EVENT / storage，让 /watch 列表里的移除能即时反映到这里。
 */
import { useEffect, useState } from "react";
import { Btn, toast } from "@/components/ui";
import { WATCH_EVENT, isWatched, removeWatch, addWatch, syncWatchSubscription } from "@/lib/watchlist";

export function WatchButton({
  fullName,
  size = "md",
  className = "",
}: {
  fullName: string;
  size?: "sm" | "md";
  className?: string;
}) {
  /** null = 尚未读取本机存储（SSR 首帧 / 水合前） */
  const [watched, setWatched] = useState<boolean | null>(null);

  useEffect(() => {
    const sync = () => setWatched(isWatched(fullName));
    sync();
    window.addEventListener(WATCH_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(WATCH_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [fullName]);

  /** 服务端订阅是 best-effort：失败只影响「会不会收到通知」，不改本机状态 */
  function syncSubscription(action: "subscribe" | "unsubscribe") {
    syncWatchSubscription(fullName, action);
  }

  function toggle() {
    if (watched === null) return;
    if (watched) {
      removeWatch(fullName);
      setWatched(false);
      syncSubscription("unsubscribe");
      toast("已取消关注（仅本机）", "warn");
    } else {
      addWatch(fullName);
      setWatched(true);
      syncSubscription("subscribe");
      toast("已关注（本机；版本与公告会出现在通知页）");
    }
  }

  const unknown = watched === null;
  const label = watched ? "★ 已关注" : "☆ 关注";

  return (
    <Btn
      kind={watched ? "outline" : "ghost"}
      className={`${size === "sm" ? "btn-sm" : ""} ${className}`.trim()}
      onClick={toggle}
      disabled={unknown}
      aria-pressed={watched === true}
      aria-label={watched ? `取消关注 ${fullName}` : `关注 ${fullName}`}
      title="关注后，该仓库的版本 / 安全公告会出现在通知页（匿名，仅本机身份）"
      style={unknown ? { visibility: "hidden" } : undefined}
    >
      {label}
    </Btn>
  );
}
