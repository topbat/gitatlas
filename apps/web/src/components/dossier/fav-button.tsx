"use client";

/**
 * 收藏按钮（localStorage，沿用 v1 的 `gitatlas:favs` 键）：
 * 首帧不读存储、按钮隐藏，避免 SSR 与客户端状态不一致导致闪烁。
 */
import { useEffect, useState } from "react";

import { Btn, toast } from "@/components/ui";
import { readLocalJson, writeLocalJson } from "@/lib/api";

const FAV_KEY = "gitatlas:favs";

export function FavButton({ fullName }: { fullName: string }) {
  const [faved, setFaved] = useState<boolean | null>(null);

  useEffect(() => {
    setFaved(readLocalJson<string[]>(FAV_KEY, []).includes(fullName));
  }, [fullName]);

  function toggle() {
    if (faved === null) return;
    const next = !faved;
    const favs = readLocalJson<string[]>(FAV_KEY, []).filter((name) => name !== fullName);
    if (next) favs.push(fullName);
    writeLocalJson(FAV_KEY, favs);
    setFaved(next);
    toast(next ? "已收藏（保存在这台设备）" : "已取消收藏", next ? "ok" : "warn");
  }

  const unknown = faved === null;
  return (
    <Btn
      kind={faved ? "outline" : "primary"}
      className="btn-sm"
      onClick={toggle}
      disabled={unknown}
      aria-pressed={faved === true}
      title="收藏只保存在这台设备（匿名），不上传"
      style={unknown ? { visibility: "hidden" } : undefined}
    >
      {faved ? "★ 已收藏" : "☆ 收藏"}
    </Btn>
  );
}
