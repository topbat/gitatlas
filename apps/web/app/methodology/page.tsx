import type { Metadata } from "next";
import Link from "next/link";
import { BOARD_META, RANKING_BOARDS } from "@/lib/ranking";

export const metadata: Metadata = {
  title: "指标口径 · GitAtlas",
  description: "榜单公式、健康 8 维、可学习 7 维、可运行度 A–D、可信度 C 与数据来源；每个数字都能被复算。",
};

const HEALTH_DIMS = [
  { key: "活跃度", weight: 20, signal: "近 90 天 commit 周数占比（有提交的周 / 13）" },
  { key: "维护响应", weight: 15, signal: "issue 首次响应中位时长（近 90 天）" },
  { key: "合并效率", weight: 15, signal: "PR 合并中位时长" },
  { key: "发布节奏", weight: 10, signal: "近 12 月 release 数；稳定发布加分" },
  { key: "贡献者健康", weight: 15, signal: "bus factor = 1 − Top1 贡献者 commit 占比" },
  { key: "积压", weight: 10, signal: "stale issue 占比（> 180 天无活动），越低越好" },
  { key: "安全", weight: 10, signal: "已知漏洞 / 安全公告数（OSV / GitHub Advisory）" },
  { key: "社区", weight: 5, signal: "讨论 / issue 去重参与人数" },
];

const LEARN_DIMS = [
  { key: "文档", weight: 22, signal: "README 安装/用法/配置/贡献分节；docs 规模；ADR/架构图；docstring 覆盖；链接有效性" },
  { key: "测试", weight: 18, signal: "测试文件密度；测试框架；CI 是否真跑测试；OpenSSF Scorecard" },
  { key: "结构", weight: 18, signal: "入口唯一性；顶层目录语义；循环依赖数；God file；fan-in / fan-out" },
  { key: "贡献友好", weight: 12, signal: "CONTRIBUTING / SECURITY / devcontainer / pre-commit / issue 模板" },
  { key: "活跃度", weight: 10, signal: "近 90 天 commit/release；过低=死、过高=难跟（倒 U 型映射）" },
  { key: "Agent 友好", weight: 10, signal: "AGENTS.md / CLAUDE.md / skills/ / 一键测试命令" },
  { key: "规模适配", weight: 10, signal: "LOC 5k–80k 最优；超大可切「学习切片」并单独给分" },
];

const RUN_GRADES = [
  { grade: "A", label: "一键 / 三步内跑起来", detail: "HTTP 探活 + 截图验证通过" },
  { grade: "B", label: "可跑，但需手动配置", detail: "密钥 / 外部服务 / 种子数据" },
  { grade: "C", label: "静态可识别，未验证", detail: "部分步骤失败或缺少运行证据" },
  { grade: "D", label: "识别失败", detail: "依赖私有服务、GPU 或特殊硬件" },
];

const SOURCES = [
  { data: "仓库元数据", source: "GitHub REST（ETag 条件请求）", freq: "6h / 24h" },
  { data: "star 历史", source: "stargazers/history（30 周/页）", freq: "每日" },
  { data: "release / commit", source: "REST + GraphQL", freq: "15 min / 1h" },
  { data: "依赖 / 安全", source: "ecosyste.ms · OSV · GitHub Advisory", freq: "每日" },
  { data: "包下载量 / dependents", source: "npm · PyPI · crates.io · NuGet · Maven", freq: "每日" },
  { data: "AI 摘要 / 翻译", source: "DeepSeek flash / pro（按 Tier 分档）", freq: "事件驱动" },
];

export default function MethodologyPage() {
  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">指标口径</h1>
        <p className="page-sub">
          每个数字都能被复算；「没有数据」显示 —，绝不显示 0 或编造。榜单、健康度、可学习性与可信度均按本页口径计算。
        </p>
      </div>

      <h2 className="section-title" style={{ marginTop: 18 }}>
        榜单公式
        <span className="hint">六个榜单，同一套排名分与准入规则</span>
      </h2>
      <div className="card" style={{ padding: "4px 6px" }}>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>榜单</th>
                <th>公式 / 规则</th>
                <th>准入条件</th>
              </tr>
            </thead>
            <tbody>
              {RANKING_BOARDS.map((b) => (
                <tr key={b}>
                  <td>
                    <b>{BOARD_META[b].label}</b>
                    <div className="faint tiny">{BOARD_META[b].hint}</div>
                  </td>
                  <td className="mono small">{BOARD_META[b].formula}</td>
                  <td className="small muted">{BOARD_META[b].desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="callout warn">
        <b>增长率为什么要收缩？</b> 直接用百分比会让小仓库霸榜。增长类信号一律用{" "}
        <span className="mono">shrunk_growth = ΔS_n / (S(t−n) + 500)^0.6</span>（对低基数降权），
        再乘可信度 <span className="mono">C</span> 参与排序（增长最快的 30d 榜直接以它为排序分，趋势榜以它的同类百分位为 0.5 权重）；
        展示的百分比始终是裸增长率 <span className="mono">g_n = ΔS_n / max(S(t−n), 100)</span>，与排序分显式区分。
      </div>

      <h2 className="section-title">
        健康度（8 维 · 100 分）<span className="hint">回答「这个项目还值得投入吗」</span>
      </h2>
      <div className="card" style={{ padding: "4px 6px" }}>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>维度</th>
                <th>指标</th>
                <th className="num">权重</th>
              </tr>
            </thead>
            <tbody>
              {HEALTH_DIMS.map((d) => (
                <tr key={d.key}>
                  <td>
                    <b>{d.key}</b>
                  </td>
                  <td className="small muted">{d.signal}</td>
                  <td className="num">{d.weight}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="meta" style={{ padding: "8px 10px 6px" }}>
          每项先在同 cohort（主语言 × star 桶）内转百分位再加权 → <span className="mono">health_score 0–100</span>；
          归档项目直接 health = 0 并打标；单人项目展示「bus factor = 1」风险提示。
        </p>
      </div>

      <h2 className="section-title">
        可学习性（7 维 · 100 分）<span className="hint">回答「适不适合拿来学」</span>
      </h2>
      <div className="card" style={{ padding: "4px 6px" }}>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>维度</th>
                <th>主要信号</th>
                <th className="num">权重</th>
              </tr>
            </thead>
            <tbody>
              {LEARN_DIMS.map((d) => (
                <tr key={d.key}>
                  <td>
                    <b>{d.key}</b>
                  </td>
                  <td className="small muted">{d.signal}</td>
                  <td className="num">{d.weight}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="meta" style={{ padding: "8px 10px 6px" }}>
          同时输出 Overall 与 Slice：巨型仓库整体分可能不高，但某个核心目录的切片分可能极高；
          可运行性单独提级展示，避免「文档漂亮但跑不起来」的项目获得虚高分。
        </p>
      </div>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>可运行度（A–D）</h3>
          {RUN_GRADES.map((r) => (
            <div
              key={r.grade}
              className="small"
              style={{ padding: "7px 0", borderBottom: "1px solid var(--line)" }}
            >
              <b className="teal">{r.grade}</b> — {r.label}
              <span className="faint"> · {r.detail}</span>
            </div>
          ))}
          <p className="meta" style={{ marginBottom: 0 }}>
            UI 上「运行」列直接展示评级；未验证显示「运行 —」，不猜测。
          </p>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>可信度 C</h3>
          <div className="small muted" style={{ lineHeight: 1.9 }}>
            manifest 0.95–1.0 → lockfile 0.9 → 配置文件名 0.8 → 依赖传递 0.6 → 代码模式 0.5 → LLM 推断 ≤ 0.4（UI
            标「推测」）。<br />
            <span className="mono">C = clamp(1 − Σ penaltyᵢ, 0.2, 1)</span>
          </div>
          <div className="small" style={{ marginTop: 10, display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span className="badge badge-ok">C ≥ 0.8 进主榜</span>
            <span className="badge badge-info">0.6–0.8 降权</span>
            <span className="badge badge-warn">&lt; 0.4 不进榜</span>
          </div>
          <p className="meta" style={{ marginBottom: 0 }}>
            防刷信号：star 突发、可疑账号比例、空心账号、增长曲线阶跃、star/fork 失衡。
          </p>
        </div>
      </div>

      <h2 className="section-title">数据来源与新鲜度</h2>
      <div className="card" style={{ padding: "4px 6px" }}>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>数据</th>
                <th>来源</th>
                <th>频率</th>
              </tr>
            </thead>
            <tbody>
              {SOURCES.map((s) => (
                <tr key={s.data}>
                  <td>{s.data}</td>
                  <td className="small muted">{s.source}</td>
                  <td className="small">{s.freq}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="callout">
        <b>免责</b>：指标用于学习与研究参考，不构成投资或选型建议；安全公告「未检出」不等于「无漏洞」。
        后端不可达时页面展示内置演示数据并标注「演示数据」，演示数字不代表真实采集结果。
      </div>

      <div className="data-note">
        返回{" "}
        <Link href="/trending/trending_d7" className="link">
          趋势榜单
        </Link>{" "}
        · 端点与字段说明见{" "}
        <Link href="/docs" className="link">
          文档与端点
        </Link>
      </div>
    </div>
  );
}
