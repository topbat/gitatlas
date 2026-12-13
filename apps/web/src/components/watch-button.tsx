"use client";

/**
 * 关注按钮（M1 匿名单机）：
 * - 只读写 localStorage（见 lib/watchlist.ts），不请求 /v1/subscriptions；
 * - 首帧不知道状态时按钮保持不可见且 disabled，避免「已关注」的仓库先闪一下「☆ 关注」；
 * - 挂载后读一次，并监听 WATCH_EVENT / storage，让 /watch 列表里的移除能即时反映到这里。
 */
import { useEffect, useState } from "react";
import { Btn, toast } from "@/components/ui";
import { WATCH_EVENT, isWatched, removeWatch, addWatch } from "@/lib/watchlist";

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

  function toggle() {
    if (watched === null) return;
    if (watched) {
      removeWatch(fullName);
      setWatched(false);
      toast("已取消关注（仅本机）", "warn");
    } else {
      addWatch(fullName);
      setWatched(true);
      toast("已关注（仅存在这台设备）");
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
      title="订阅只保存在这台设备（匿名），不上传、不发通知"
      style={unknown ? { visibility: "hidden" } : undefined}
    >
      {label}
    </Btn>
  );
}
