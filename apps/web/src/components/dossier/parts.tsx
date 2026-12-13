/**
 * 深读页共用的小视图（Server Component）：状态徽标 / 数据截至 / notes / 空态 / 取数错误。
 * 只使用 app/globals.css 现有类，不引入新的设计系统。
 */
import Link from "next/link";
import type { TabEnvelope } from "@gitatlas/shared";

import { fmtMaybeTime, TAB_STATE_LABEL } from "@/lib/dossier";
import type { DossierFailure } from "@/lib/server-api";

const STATE_CLASS: Record<TabEnvelope<unknown>["state"], string> = {
  ready: "badge badge-ok",
  partial: "badge badge-warn",
  empty: "badge badge-plain",
};

export function TabStateBadge({ state }: { state: TabEnvelope<unknown>["state"] }) {
  return (
    <span className={STATE_CLASS[state]} title="该 Tab 的数据完整度">
      {TAB_STATE_LABEL[state]}
    </span>
  );
}

export function DataStamp({
  asOf,
  children,
}: {
  asOf: string | null | undefined;
  children?: React.ReactNode;
}) {
  return (
    <div className="data-note">
      <span>
        数据截至 <span className="mono">{fmtMaybeTime(asOf)}</span>
      </span>
      {children}
    </div>
  );
}

/** partial / empty 的说明：API 的 notes 原样展示，不替后端编理由 */
export function EnvelopeNotes({ env }: { env: TabEnvelope<unknown> }) {
  if (env.notes.length === 0) return null;
  return (
    <div className={`callout${env.state === "empty" ? " err" : " warn"}`} role="status">
      <div className="t">{env.state === "empty" ? "该 Tab 暂无内容" : "该 Tab 有缺项"}</div>
      <ul style={{ margin: "2px 0 0", paddingLeft: 18 }}>
        {env.notes.map((note, i) => (
          <li key={`${note}-${i}`}>{note}</li>
        ))}
      </ul>
    </div>
  );
}

/** Tab 级空态：保留说明，不渲染一屏空白卡片 */
export function TabEmpty({ env, title }: { env: TabEnvelope<unknown>; title: string }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true">
        ◇
      </div>
      <p className="empty-title">{title}</p>
      <p className="empty-hint">
        {env.notes[0] ??
          "该 Tab 已收录但暂无数据（state = empty）。数据生成后会自动出现，不展示推测内容。"}
      </p>
      <div className="empty-action">
        <span className="badge badge-plain tiny">
          数据截至 {fmtMaybeTime(env.asOf)}
        </span>
      </div>
    </div>
  );
}

const FAILURE_TITLE: Record<DossierFailure, string> = {
  unreachable: "接口未连接",
  "not-found": "该 Tab 尚未生成",
  "http-error": "接口返回异常",
  "bad-shape": "接口返回的数据无法识别",
};

/** 单个 Tab 取数失败：明确告知原因 + 返回榜单，绝不回落到演示数据 */
export function TabFetchError({
  reason,
  status,
  apiBase,
}: {
  reason: DossierFailure;
  status: number | null;
  apiBase?: string;
}) {
  const detail =
    reason === "unreachable"
      ? `无法访问 API${apiBase ? `（${apiBase}）` : ""}。请确认 apps/api 已启动后刷新。`
      : reason === "not-found"
        ? "该仓库的深读 Tab 接口返回 404：可能刚收录、尚未生成，或该 Tab 不受支持。"
        : reason === "http-error"
          ? `API 返回 HTTP ${status ?? "—"}，本页不会用样例数据顶替。`
          : "响应缺少 TabEnvelope 必需的结构（tab/asOf/state/data），本页拒绝渲染不可信数据。";
  return (
    <div className="empty" role="alert">
      <div className="empty-icon" aria-hidden="true">
        !
      </div>
      <p className="empty-title">{FAILURE_TITLE[reason]}</p>
      <p className="empty-hint">{detail}</p>
      <div className="empty-action">
        <Link href="/trending/trending_d7" className="btn btn-outline btn-sm">
          返回榜单
        </Link>
      </div>
    </div>
  );
}
