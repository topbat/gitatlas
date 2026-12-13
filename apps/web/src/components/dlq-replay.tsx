"use client";

/**
 * 死信队列重放（客户端组件）。
 *
 * 为什么单独拆出来：重放是页面里唯一的写操作，需要按钮态（重放中 / 已重放 / 失败），
 * 其余部分都是 Server Component 直出，不能为了一颗按钮把整页变成客户端渲染。
 * 请求走同源 /api/ops 代理，不直连后端地址。重放是幂等的：后端对已重放记录返回 409，
 * 这里如实显示「已重放」而不是假装成功。
 */
import { useState } from "react";
import { toast } from "./ui";
import type { DeadLetter } from "@/lib/ops";

type State = { status: "idle" | "busy" | "done" | "error"; message?: string };

export function DlqReplayButton({ letter }: { letter: DeadLetter }) {
  const [state, setState] = useState<State>({ status: "idle" });

  async function replay() {
    setState({ status: "busy" });
    try {
      const res = await fetch(`/api/ops/dlq/${letter.id}/replay`, {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      if (res.ok) {
        const body = (await res.json()) as { runId?: number };
        setState({ status: "done", message: body.runId ? `已重放 · run ${body.runId}` : "已重放" });
        toast(`死信 ${letter.id} 已重放`);
        return;
      }
      if (res.status === 409) {
        setState({ status: "done", message: "已重放过" });
        toast(`死信 ${letter.id} 已重放过`, "warn");
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { hint?: string; error?: string };
      const message = body.hint ?? body.error ?? `HTTP ${res.status}`;
      setState({ status: "error", message });
      toast(`重放失败：${message}`, "err");
    } catch {
      setState({ status: "error", message: "网络异常" });
      toast("重放失败：网络异常", "err");
    }
  }

  if (letter.replayedAt) {
    return <span className="faint tiny">已于 {letter.replayedAt.slice(0, 16).replace("T", " ")} 重放</span>;
  }
  if (state.status === "done") {
    return <span className="badge badge-ok">{state.message ?? "已重放"}</span>;
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-outline btn-sm"
        onClick={replay}
        disabled={state.status === "busy"}
      >
        {state.status === "busy" ? "重放中…" : "重放"}
      </button>
      {state.status === "error" && <span className="badge badge-err">{state.message}</span>}
    </>
  );
}
