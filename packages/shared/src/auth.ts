/**
 * 账号与会话契约（M3）。
 *
 * 边界（决策 §13-3）：未登录可浏览全部公开内容；登录只解锁跨设备同步
 * （订阅 / 收藏 / 笔记 / 通知）。因此这里只定义最小会话形状，不做角色/权限模型。
 *
 * GitHub OAuth 的具体实现放在 apps/api（routes-auth.ts），provider 可注入，
 * 测试不需要真实 client secret。
 */

export const SESSION_COOKIE = "gitatlas_session";
export const OAUTH_STATE_COOKIE = "gitatlas_oauth_state";
/** 会话 30 天；滑动续期由 API 负责 */
export const SESSION_TTL_DAYS = 30;

export type SessionUser = {
  id: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  provider: "github";
};

export type AuthStatus = {
  /** 是否已登录 */
  authed: boolean;
  user: SessionUser | null;
  /**
   * 服务端是否配置了 OAuth（GITHUB_CLIENT_ID/SECRET）。
   * false 时前端藏掉登录按钮，而不是给一个必然失败的入口。
   */
  authEnabled: boolean;
};

/** OAuth provider 解析出的用户资料（与 IDaaS 解耦的最小集） */
export type OAuthProfile = {
  providerUserId: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  email: string | null;
};

export type OAuthStartInput = {
  redirectUri: string;
  state: string;
};

/** 可注入的 OAuth 客户端：真实实现走 GitHub，测试注入替身 */
export type OAuthProvider = {
  /** 浏览器跳转地址 */
  authorizeUrl(input: OAuthStartInput): string;
  /** 用 code 换 token 并取用户资料 */
  exchange(code: string, redirectUri: string): Promise<OAuthProfile>;
};

/** 匿名身份的 userId（M1 兼容）：登录前的订阅/收藏都挂在这里 */
export const ANONYMOUS_USER_ID = "anonymous";

export function isSessionUser(value: unknown): value is SessionUser {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.login === "string" &&
    v.provider === "github"
  );
}
