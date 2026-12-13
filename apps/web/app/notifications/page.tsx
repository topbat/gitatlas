import type { Metadata } from "next";

import { NotificationsList } from "@/components/notifications-list";
import { getAuthStatus, getNotifications } from "@/lib/user-api";

/**
 * /notifications 站内通知（M3）。
 *
 * - SSR 取数：服务端读取当前请求的 cookie / x-user-id，转发给 `/v1/me/notifications`
 *   （与 app/api/me/* 共用同一份透传逻辑，浏览器拿不到 API_BASE）；
 * - 接口失败不回落 demo：渲染「通知服务未连接」错误卡；
 * - 空列表区分「没有订阅」/「有订阅但无事件」，说明文字来自后端 notes；
 * - OAuth 未配置时只说明「本部署未配置 GitHub OAuth」，页头也不会出现登录按钮。
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "站内通知 · GitAtlas 码图志",
  description: "订阅仓库的新版本、安全公告、趋势、归档与重要提交通知；匿名数据只在本机，登录后跨设备同步。",
};

type ModeCopy = { badge: string; body: string; extra?: string };

function modeCopy(auth: Awaited<ReturnType<typeof getAuthStatus>>): ModeCopy {
  if (auth === null) {
    return {
      badge: "认证服务未连接",
      body: "匿名数据仅保存在这台浏览器；登录后订阅与通知才会跨设备同步。",
      extra: "暂时无法读取 /v1/auth/status，因此不显示登录入口，也不假设登录态。",
    };
  }
  if (!auth.authEnabled) {
    return {
      badge: "本部署未配置 GitHub OAuth",
      body: "匿名数据仅保存在这台浏览器；本部署没有开启 OAuth，无法跨设备同步。",
      extra: "页头不会显示登录按钮 —— 这里不给一个必然失败的入口。",
    };
  }
  if (auth.authed && auth.user) {
    return {
      badge: `已登录 @${auth.user.login}`,
      body: "订阅与通知跟随账号跨设备同步；退出登录后回到本机匿名数据。",
    };
  }
  return {
    badge: "匿名模式",
    body: "匿名数据仅保存在这台浏览器；登录后订阅与通知跨设备同步。",
    extra: "页头右上角提供「用 GitHub 登录」。",
  };
}

export default async function NotificationsPage() {
  const [result, auth] = await Promise.all([getNotifications(), getAuthStatus()]);
  const mode = modeCopy(auth);

  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">站内通知</h1>
        <p className="page-sub">
          订阅仓库的事件（新版本 / 安全公告 / 明显 star 增长 / 归档 / 重要提交）按发生时间倒序汇总在这里。
          未读数以每条通知的 readAt 为准；缺失字段显示「—」，不用占位内容凑数。
        </p>
      </div>

      <div className="callout" role="status">
        <b>{mode.badge}</b>
        <div>{mode.body}</div>
        {mode.extra && (
          <div className="faint small" style={{ marginTop: 2 }}>
            {mode.extra}
          </div>
        )}
      </div>

      <NotificationsList
        initial={result.ok ? result.data : null}
        failure={result.ok ? null : { reason: result.reason, status: result.status }}
      />

      <div className="data-note">
        <span>时间按 UTC 显示，避免服务端 / 浏览器时区不一致</span>
        <span>· 标记已读会乐观更新，失败时回滚并提示</span>
        <span>· 不轮询：未读数在页面内展示，刷新后重新取数</span>
      </div>
    </div>
  );
}
