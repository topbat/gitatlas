/**
 * 文档与口径页 /docs（静态，不依赖后端）：
 * 收录本站使用的 API 端点、品牌要点与文案口径，作为页脚「文档与口径」链接的落点。
 */
import Link from "next/link";
import type { ReactNode } from "react";

const ENDPOINTS: { method: string; path: string; use: string; page: string }[] = [
  { method: "GET", path: "/v1/rankings", use: "热门仓库榜单", page: "榜单" },
  { method: "GET", path: "/v1/repos/:owner/:repo", use: "仓库详情", page: "详情页" },
  { method: "GET", path: "/v1/repos/:id/deepdive", use: "深读报告与章节", page: "详情 · 深读" },
  { method: "GET", path: "/v1/repos/:id/diagrams", use: "图 IR 清单", page: "详情 · 图表" },
  { method: "GET", path: "/v1/search?q=", use: "全局搜索", page: "搜索" },
  { method: "POST", path: "/v1/repos/:id/ask", use: "仓库问答（带引用与置信度）", page: "详情 · 问答" },
  { method: "GET", path: "/v1/repos/:id/path", use: "学习路径", page: "详情 · 学习路径" },
  { method: "GET/POST", path: "/v1/repos/:id/notes", use: "阅读笔记", page: "详情 · 笔记" },
  { method: "POST", path: "/v1/collections", use: "收藏仓库", page: "详情页" },
  { method: "GET", path: "/v1/compare?a=&b=", use: "两仓对比与共同主题", page: "仓库对比" },
  { method: "GET", path: "/v1/repos/:id/similar", use: "相似仓库", page: "详情页（接入中）" },
  { method: "GET", path: "/v1/skills?kind=skill|mcp", use: "Skill / MCP 目录", page: "技能目录" },
  { method: "GET", path: "/v1/ops/usage", use: "任务用量台账（可能降级）", page: "运维看板" },
  { method: "GET", path: "/v1/ops/stats", use: "调用总览", page: "运维看板" },
  { method: "POST", path: ":4100/v1/translate/doc", use: "文档翻译流水线", page: "详情 · 文档" },
  { method: "POST", path: ":4310/v1/export/mermaid", use: "图 IR → Mermaid 导出", page: "图视图" },
];

const SWATCHES: { name: string; hex: string; use: string }[] = [
  { name: "墨 Ink", hex: "#0B1220", use: "背景 / Badge" },
  { name: "信号青 Signal", hex: "#2DD4BF", use: "品牌 / 链接 / 已验证" },
  { name: "图蓝 Atlas Blue", hex: "#38BDF8", use: "数据可视化 / topics" },
  { name: "琥珀 Beacon", hex: "#F59E0B", use: "目的地 / 警示 / 演示数据" },
  { name: "纸白 Paper", hex: "#F8FAFC", use: "深色背景正文" },
  { name: "石墨 Slate", hex: "#94A3B8", use: "次要文字" },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
      </div>
      {children}
    </section>
  );
}

export default function DocsPage() {
  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">文档与口径</h1>
        <p className="page-sub">本站用到的端点、数据口径与文案规则；结论必须可核对，说不出证据就标注「推断」。</p>
      </div>

      <Section title="API 端点一览">
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>方法</th>
                <th>端点</th>
                <th>用途</th>
                <th>页面</th>
              </tr>
            </thead>
            <tbody>
              {ENDPOINTS.map((e) => (
                <tr key={e.path}>
                  <td className="mono">{e.method}</td>
                  <td className="mono">{e.path}</td>
                  <td>{e.use}</td>
                  <td>{e.page}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="meta" style={{ marginTop: 12 }}>
          所有端点服务不可用时，页面回落内置演示数据并标注「演示数据」徽章，永不白屏。
        </p>
      </Section>

      <Section title="色彩（BRAND §3）">
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>色</th>
                <th>HEX</th>
                <th>用途</th>
              </tr>
            </thead>
            <tbody>
              {SWATCHES.map((s) => (
                <tr key={s.hex}>
                  <td>
                    <span
                      style={{
                        display: "inline-block",
                        width: 16,
                        height: 16,
                        borderRadius: 4,
                        background: s.hex,
                        border: "1px solid rgba(148,163,184,.35)",
                        verticalAlign: "-3px",
                        marginRight: 8,
                      }}
                      aria-hidden="true"
                    />
                    {s.name}
                  </td>
                  <td className="mono">{s.hex}</td>
                  <td>{s.use}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="文案口径（BRAND §5）">
        <dl className="kv">
          <dt>直接</dt>
          <dd>说「能不能跑、卡在哪」，不说「一键部署、极速体验」。</dd>
          <dt>可验证</dt>
          <dd>结论必须带证据（file:line、数字、来源）；说不出证据就标注「推断」。</dd>
          <dt>诚实</dt>
          <dd>承认不确定性；「我们不知道」优于编造。</dd>
          <dt>中英混排</dt>
          <dd>专有名词保留英文（GitHub、MCP、breaking change）；中文语境下数字用阿拉伯数字。</dd>
        </dl>
        <p className="meta" style={{ marginTop: 8 }}>
          完整品牌指南见仓库 <span className="mono">docs/BRAND.md</span>。
        </p>
      </Section>

      <p style={{ marginTop: 16 }}>
        <Link href="/" className="btn btn-outline">
          ← 返回榜单
        </Link>
      </p>
    </div>
  );
}
