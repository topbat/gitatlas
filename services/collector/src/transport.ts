/**
 * Transport 抽象（docs/ARCHITECTURE.md §4.2–4.3）。
 *
 * GitHubClient 只依赖 `Transport` 接口：
 * - `FetchTransport`：真实请求 api.github.com（生产用）；
 * - `MockTransport`：内存路由表 + fixtures（测试全走它，零真实网络）。
 */

/** 统一的小写响应头 + 文本 body。 */
export interface TransportResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface Transport {
  get(url: string, headers?: Record<string, string>): Promise<TransportResponse>;
}

export interface FetchTransportOptions {
  /** PAT / GitHub App installation token，带 Bearer 前缀交给 Authorization。 */
  token?: string;
  baseUrl?: string;
  /** REST 已版本化（docs/RESEARCH.md §9.2）。 */
  apiVersion?: string;
  /** 注入 fetch 实现（默认 globalThis.fetch），测试可替换。 */
  fetchImpl?: typeof fetch;
  userAgent?: string;
}

/** 真实 GitHub REST 传输层。 */
export class FetchTransport implements Transport {
  private readonly baseUrl: string;
  private readonly token?: string;
  private readonly apiVersion: string;
  private readonly fetchImpl: typeof fetch;
  private readonly userAgent: string;

  constructor(options: FetchTransportOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "https://api.github.com").replace(/\/$/, "");
    this.token = options.token;
    this.apiVersion = options.apiVersion ?? "2026-03-10";
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.userAgent = options.userAgent ?? "gitatlas-collector";
  }

  async get(url: string, headers: Record<string, string> = {}): Promise<TransportResponse> {
    const fullUrl = url.startsWith("/") ? `${this.baseUrl}${url}` : url;
    const requestHeaders: Record<string, string> = {
      accept: "application/vnd.github+json",
      "x-github-api-version": this.apiVersion,
      "user-agent": this.userAgent,
      ...headers,
    };
    if (this.token) requestHeaders.authorization = `Bearer ${this.token}`;

    const res = await this.fetchImpl(fullUrl, { method: "GET", headers: requestHeaders });
    const flatHeaders: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      flatHeaders[key.toLowerCase()] = value;
    });
    return { status: res.status, headers: flatHeaders, body: await res.text() };
  }
}

export interface MockRequest {
  url: URL;
  headers: Record<string, string>;
}

export interface MockReply {
  status?: number;
  headers?: Record<string, string>;
  /** 任意 JSON 值；字符串则原样作为 body，其余 JSON.stringify。 */
  body?: unknown;
}

export type MockHandler = (req: MockRequest) => MockReply | Promise<MockReply>;

interface MockRoute {
  pathname: string;
  handler: MockHandler;
}

/**
 * 内存路由表传输层：按 pathname（忽略 query）注册 handler，
 * handler 自己读取 `req.url.searchParams` 处理翻页等逻辑。
 * 记录全部请求供测试断言（如 If-None-Match 头、翻页次数）。
 */
export class MockTransport implements Transport {
  readonly requests: MockRequest[] = [];
  private readonly routes: MockRoute[] = [];

  /** 注册路由；pathname 精确匹配（query 不参与匹配）。重复注册覆盖旧路由。 */
  on(pathname: string, handler: MockHandler): this {
    this.routes.push({ pathname, handler });
    return this;
  }

  async get(url: string, headers: Record<string, string> = {}): Promise<TransportResponse> {
    const parsed = new URL(url, "https://api.github.com");
    const request: MockRequest = {
      url: parsed,
      headers: Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
      ),
    };
    this.requests.push(request);

    const route = [...this.routes].reverse().find((r) => r.pathname === parsed.pathname);
    if (!route) {
      return {
        status: 404,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: `MockTransport: no route for ${parsed.pathname}` }),
      };
    }

    const reply = await route.handler(request);
    const responseHeaders: Record<string, string> = { "content-type": "application/json" };
    for (const [k, v] of Object.entries(reply.headers ?? {})) {
      responseHeaders[k.toLowerCase()] = v;
    }
    const body =
      typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body ?? null);
    return { status: reply.status ?? 200, headers: responseHeaders, body };
  }
}

/** 构造 x-ratelimit-* 响应头（docs/RESEARCH.md §9.2：响应头才是权威值）。 */
export function rateLimitHeaders(options: {
  limit?: number;
  remaining?: number;
  /** 距重置秒数，默认 3600。 */
  resetInSec?: number;
  resource?: string;
}): Record<string, string> {
  const resetIn = options.resetInSec ?? 3600;
  const headers: Record<string, string> = {
    "x-ratelimit-limit": String(options.limit ?? 5000),
    "x-ratelimit-remaining": String(options.remaining ?? 4999),
    "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + resetIn),
  };
  if (options.resource) headers["x-ratelimit-resource"] = options.resource;
  return headers;
}
