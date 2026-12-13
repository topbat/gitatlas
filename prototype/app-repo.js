/* ================= 单项目深读页（产品核心） ================= */
let CURRENT = null;
function switchTab(t){ const {seg} = parseHash(); go(`#/repo/${seg[1]}/${seg[2]}?tab=${t}`); }
function setTimelineFilter(v){ const {seg} = parseHash(); go(`#/repo/${seg[1]}/${seg[2]}?tab=timeline${v?"&bf=1":""}`); }
function setDocView(i, el){ const box=$("#docReader"); if(!box) return; $$(".seg button", box.parentElement).forEach(b=>b.classList.remove("active")); el.classList.add("active"); $$(".trview", box).forEach((p,j)=>p.classList.toggle("hide", j!==i)); }
function setPath(i, el){ $$("#pathSeg button").forEach(b=>b.classList.remove("active")); el.classList.add("active"); $$(".pathview").forEach((p,j)=>p.classList.toggle("hide", j!==i)); }
function setCoach(lv, el){ $$("#coachSeg button").forEach(b=>b.classList.remove("active")); el.classList.add("active"); $$(".coachview").forEach(p=>p.classList.toggle("hide", p.dataset.lv!==lv)); }
function quizPick(cidv, qi, oi){
  const box = document.getElementById(`quiz-${cidv}-${qi}`); if(!box) return;
  const item = QUIZ_REF[cidv]?.[qi]; if(!item) return;
  $$(".qopt", box).forEach((o,j)=>{ o.classList.remove("right","wrong"); if(j===item.ans) o.classList.add("right"); else if(j===oi) o.classList.add("wrong"); });
  const exp = document.getElementById(`qexp-${cidv}-${qi}`); if(exp) exp.classList.remove("hide");
}
const QUIZ_REF = {};

function renderRepo(slug, q){
  const r = R[slug];
  if (!r) return `<div class="empty"><b>仓库不存在</b><span class="link" onclick="go('#/trending/trending_d7')">回到榜单</span></div>`;
  CURRENT = r;
  const d = detailOf(r);
  const tab = q.get("tab") || "overview";
  const isFav = favs().includes(slug), isSub = subs().includes(slug);
  const tabs = [["overview","概览"],["arch","架构 · 数据流"],["run","运行"],["timeline","时间轴"],["eco","生态 · 安全"],["docs","中文文档"],["learn","学习 · 问答"]];
  const T = key => `<button class="tab ${tab===key?"active":""}" onclick="switchTab('${key}')">${TABS[key]}</button>`;
  const TABS = Object.fromEntries(tabs);
  const stale = d.releases.find(x => x.impact) || null;

  return `
  <div class="small muted" style="margin-bottom:8px"><span class="link" onclick="go('#/trending/trending_d7')">趋势</span> / ${esc(r.owner)} / <span class="mono">${esc(r.name)}</span></div>
  <div style="display:flex;align-items:flex-start;gap:14px;flex-wrap:wrap">
    <div style="flex:1;min-width:280px">
      <h1 style="font-size:28px;letter-spacing:-.6px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <span class="mono">${esc(r.slug)}</span> ${tierBadge(r.tier)} ${runBadge(r.run)}
      </h1>
      <p class="muted" style="margin:6px 0 10px;max-width:820px">${esc(r.desc)}</p>
      <div class="pillrow">${r.topics.map(t=>`<span class="badge info">${esc(t)}</span>`).join("")}
        <span class="badge ghost">${esc(r.lang)}</span><span class="badge ghost">${esc(r.created)} 创建</span></div>
    </div>
    <div class="follow-bar" style="margin:0">
      <button class="btn ${isFav?"primary":"ghost"}" onclick="toggleList('favs','${r.slug}','已收藏到「我的」','已取消收藏')">${isFav?"★ 已收藏":"☆ 收藏"}</button>
      <button class="btn ${isSub?"primary":"ghost"}" onclick="toggleList('subs','${r.slug}','已订阅：release/安全事件将进通知','已取消订阅')">${isSub?"🔔 已订阅":"🔔 订阅更新"}</button>
      <button class="btn ghost" onclick="copy(location.href)">复制链接</button>
      <button class="btn ghost" onclick="toast('原型演示：将在新窗口打开 GitHub')">GitHub ↗</button>
    </div>
  </div>

  <div class="grid g4" style="margin:18px 0 4px">
    <div class="stat"><div class="label">★ Stars</div><div class="value teal">${fmt(r.stars)}</div><div class="sub"><span class="delta-up">+${fmt(r.d7)} / 7d</span> · +${fmt(r.d30)} / 30d</div></div>
    <div class="stat"><div class="label">Forks · Issues</div><div class="value">${fmt(r.forks)} <span class="faint" style="font-size:15px">· ${fmt(r.issues)}</span></div><div class="sub">open issues</div></div>
    <div class="stat"><div class="label">贡献者 / 90d</div><div class="value">${d.active90}</div><div class="sub">bus factor ${d.busFactor} · PR 合并中位 ${d.prMedian}</div></div>
    <div class="stat"><div class="label">健康度 · 可学习性</div><div class="value">${r.health} <span class="faint" style="font-size:15px">/</span> <span class="teal" style="font-size:19px">${r.learn}</span></div><div class="sub">八维加权 / 七维加权</div></div>
  </div>
  <div class="small faint" style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin-bottom:2px">
    <span>数据截至 2026-12-13 14:00</span><span>分析基于 commit <span class="mono">${esc((d.runbook.verified||{}).commit||"HEAD")}</span></span>
    <span>可信度 ${confBadge(r.conf)}</span>
    ${stale?`<span class="badge warn">内容可能过期 · ${esc(stale.tag)}</span>`:""}
  </div>

  <div class="tabs">${tabs.map(([k])=>T(k)).join("")}</div>
  ${[
    paneOverview(r, d),
    paneArch(r, d),
    paneRun(r, d),
    paneTimeline(r, d, q),
    paneEco(r, d),
    paneDocs(r, d),
    paneLearn(r, d),
  ].join("")}
  `;
}

/* ---------- 概览 ---------- */
function paneOverview(r, d){
  const langBar = langMix(r);
  const impacted = d.releases.find(x => x.impact);
  return `<div class="tabpane ${CURRENT_TAB("overview")}" id="pane-overview">
    ${impacted?`<div class="callout warn"><div class="t">⏳ 部分内容可能过期</div>${esc(impacted.tag)}（${esc(impacted.date)}）：${esc(impacted.impact)}。AI 块均标注「基于 commit + 时间」，引用可点开验证。</div>`:""}
    <div class="grid g2">
      <div class="card">
        <h3>解决什么问题</h3>
        <p class="muted" style="font-size:13.5px">${esc(d.summary)}</p>
        <hr class="sep">
        <div class="small muted"><span class="badge infer">AI 摘要</span> 来源：README + 仓库元数据 · deepseek-flash · <span class="mono">file:line</span> 可溯源 · 可信度 0.9</div>
      </div>
      <div class="card">
        <h3>适用 / 不适用</h3>
        <div class="small" style="margin-bottom:8px"><b class="teal">适合</b></div>
        ${(d.useCases||[]).map(x=>`<div class="small" style="padding:3px 0">✅ ${esc(x)}</div>`).join("") || `<div class="empty" style="padding:14px">生成中…</div>`}
        <div class="small" style="margin:10px 0 6px"><b class="amber">不适合</b></div>
        ${(d.notFor||[]).map(x=>`<div class="small muted" style="padding:3px 0">⚠️ ${esc(x)}</div>`).join("") || `<div class="small faint">详见深读章节 A6</div>`}
      </div>
    </div>

    <h3 class="section-title">技术栈画像<span class="hint">manifest 规则识别 · 置信度 0.95</span></h3>
    <div class="grid g2">
      <div class="card">
        <div class="pillrow">${(d.stack||[]).map(s=>`<span class="badge info">${esc(s)}</span>`).join("") || `<span class="badge ghost">生成中</span>`}</div>
        <div style="margin-top:12px">${langBar}</div>
        ${d.runtime?`<div class="small muted" style="margin-top:10px">运行时：${esc(d.runtime)}</div>`:""}
      </div>
      <div class="card">
        <h3>可学习性雷达<span class="hint">七维 · 权重见方法论</span></h3>
        <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
          ${radarSvg(d.learnDims, LEARN_DIMS.map(x=>x.k))}
          <div style="flex:1;min-width:150px">
            ${LEARN_DIMS.map((x,i)=>barRow(x.k, d.learnDims[i])).join("")}
          </div>
        </div>
        <div class="small muted" style="margin-top:6px">综合 <b class="teal">${r.learn}</b> — 同类 ${esc(r.lang)} 项目中处于前 20%。</div>
      </div>
    </div>

    <h3 class="section-title">健康度拆解<span class="hint">八维加权 · 缺失项按剩余权重归一</span></h3>
    <div class="grid g2">
      <div class="card">${HEALTH_DIMS.map((x,i)=>barRow(x.k, d.healthDims[i])).join("")}</div>
      <div class="card">
        <h3>关键文件导读<span class="hint">PageRank + 入口识别</span></h3>
        ${d.keyfiles.length?`<table class="data"><tbody>${d.keyfiles.slice(0,5).map((f,i)=>`
          <tr><td class="mono small" style="color:var(--blue)">${i+1}. ${esc(f.path)}</td><td class="small muted">${esc(f.desc)}<div class="faint tiny">${esc(f.why||"")}</div></td></tr>`).join("")}</tbody></table>`
        :`<div class="empty" style="padding:16px">尚未生成 · Tier B/C 队列中</div>`}
      </div>
    </div>
  </div>`;
}
function CURRENT_TAB(k){ return (parseHash().q.get("tab")||"overview")===k?"active":""; }
function langMix(r){
  const mix = r.lang==="Python" ? [["Python",86],["C++",6],["CUDA",5],["Other",3]]
    : r.lang==="TypeScript" ? [["TypeScript",88],["JavaScript",5],["CSS",4],["Other",3]]
    : r.lang==="Rust" ? [["Rust",94],["Shell",3],["Other",3]]
    : r.lang==="Go" ? [["Go",91],["Shell",4],["Other",5]]
    : [["Other",100]];
  return `<div class="brow" style="grid-template-columns:120px 1fr 46px"><span class="k faint small">字节占比</span><span></span><span></span></div>` +
    mix.map(([k,v])=>`<div class="brow" style="grid-template-columns:120px 1fr 46px"><span class="k">${k}</span><span class="bar"><i style="width:${v}%"></i></span><span class="v">${v}%</span></div>`).join("");
}

/* ---------- 架构 ---------- */
function paneArch(r, d){
  return `<div class="tabpane ${CURRENT_TAB("arch")}" id="pane-arch">
    <h3 class="section-title" style="margin-top:4px">整体架构（C4 · Component）<span class="hint">IR 由静态分析产出 · LLM 仅命名</span></h3>
    ${d.modules.length ? (r.slug==="vllm-project/vllm" ? archVllm() : genericArch(d)) : `<div class="empty"><b>架构图生成中</b>静态分析队列中，分层清单可用</div>`}
    <p class="small muted" style="margin-top:8px">${esc(d.depNote||"依赖方向由 import 图与配置推断。")}</p>

    <h3 class="section-title">模块划分<span class="hint">五要素：职责 / 关键文件 / 接口 / 要点 / 权衡</span></h3>
    ${d.modules.length ? d.modules.map(m=>`
      <details class="modcard">
        <summary><span class="mname mono">${esc(m.name)}</span>${m.layer?`<span class="mlayer">${esc(m.layer)}</span>`:""}<span class="mdesc">${esc(m.desc||"")}</span>${m.evidence?`<span class="evidence">${esc(m.evidence)}</span>`:""}</summary>
        <div class="mbody">
          <div class="mrow"><span class="k">关键路径</span><span class="mono">${esc(m.path||"—")}</span></div>
          <div class="mrow"><span class="k">对外接口</span><span class="mono">${esc(m.iface||"—")}</span></div>
          ${(m.points||[]).map(p=>`<div class="mrow"><span class="k">设计要点</span><span>${esc(p)}</span></div>`).join("")}
          ${m.tradeoff?`<div class="mrow"><span class="k">权衡</span><span class="muted">${esc(m.tradeoff)}</span></div>`:""}
        </div>
      </details>`).join("") : `<div class="empty">模块卡尚未生成</div>`}

    ${d.states.length?`
    <h3 class="section-title">状态设计<span class="hint">${esc(d.stateNote||"")}</span></h3>
    <div class="card">
      <div class="statflow">${d.states.map((s,i)=>`${i?`<span class="st-arrow">→</span>`:""}<span class="st-node ${s.cls||""}" title="${esc(s.desc)}">${esc(s.name)}</span>`).join("")}</div>
      <p class="small muted" style="margin-top:12px">悬停查看每个状态的含义；迁移边均有 <span class="mono">file:line</span> 证据，无证据的候选边不会被画出（宁缺毋滥）。</p>
    </div>`:""}

    ${d.flow.length?`
    <h3 class="section-title">数据流 / 核心调用链<span class="hint">入口 → infra/外部调用</span></h3>
    <div class="card" style="padding:8px 18px">
      ${d.flow.map(f=>`<div class="step"><span class="no">${f.n}</span><div class="body"><b>${esc(f.label)}</b><div class="small muted">${esc(f.desc)}</div><div class="ev mono">${esc(f.file)}</div></div></div>`).join("")}
    </div>`:""}

    <h3 class="section-title">深读章节 A1–A7<span class="hint">AI 生成 · 每条结论带证据 · 失败降级为 partial</span></h3>
    <div class="grid g4">
      ${d.chapters.map((c,i)=>`<div class="card tight">
        <div class="small" style="font-weight:700">${CHAPTER_NAMES[i]}</div>
        <div style="margin-top:6px">${c.s==="done"?`<span class="badge ok">已生成 · ${c.e} 条引用</span>`:c.s==="partial"?`<span class="badge warn">partial · ${c.e} 条引用</span>`:`<span class="badge ghost">生成中</span>`}</div>
      </div>`).join("")}
    </div>
  </div>`;
}
function archVllm(){
  return `<svg class="arch" viewBox="0 0 1080 300" role="img" aria-label="vLLM 架构图">
    <defs><marker id="ah" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8Z" fill="rgba(148,163,184,.7)"/></marker></defs>
    ${[
      [18,18,120,52,"客户端","OpenAI SDK"],
      [176,10,150,68,"entrypoints","HTTP / SSE / gRPC"],
      [366,10,150,68,"engine","EngineCore 消息循环"],
      [556,10,150,68,"core","Scheduler · BlockManager"],
      [746,10,150,68,"worker","模型执行 · 采样"],
      [936,10,126,68,"attention","Backend 注册表"],
      [176,128,150,58,"detokenizer","增量解码",2],
      [366,128,150,58,"memory","KV 分页块池",2],
      [556,128,150,58,"distributed","TP / PP · NCCL",2],
      [746,128,150,58,"cuda-graph","重放与捕获",3],
      [936,128,126,58,"HF Hub","权重下载",3],
    ].map(n=>`<g class="node"><rect class="${n[5]===2?"box2":n[5]===3?"box3":"box"}" x="${n[0]}" y="${n[1]}" width="${n[2]}" height="${n[3]}" rx="8"/><text x="${n[0]+12}" y="${n[1]+25}" font-weight="700">${n[4]}</text><text class="lbl" x="${n[0]+12}" y="${n[1]+44}">${n[5]||""}</text></g>`).join("")}
    <line class="edge" x1="138" y1="44" x2="176" y2="44" marker-end="url(#ah)"/>
    <line class="edge" x1="326" y1="44" x2="366" y2="44" marker-end="url(#ah)"/>
    <line class="edge" x1="516" y1="44" x2="556" y2="44" marker-end="url(#ah)"/>
    <line class="edge" x1="706" y1="44" x2="746" y2="44" marker-end="url(#ah)"/>
    <line class="edge" x1="896" y1="44" x2="936" y2="44" marker-end="url(#ah)"/>
    <line class="edge dash" x1="631" y1="78" x2="631" y2="128" marker-end="url(#ah)"/>
    <line class="edge dash" x1="631" y1="78" x2="251" y2="128" marker-end="url(#ah)"/>
    <line class="edge dash" x1="631" y1="78" x2="441" y2="128" marker-end="url(#ah)"/>
    <line class="edge dash" x1="821" y1="78" x2="821" y2="128" marker-end="url(#ah)"/>
    <line class="edge dash" x1="821" y1="78" x2="999" y2="128" marker-end="url(#ah)"/>
    <text class="lbl" x="18" y="222">实线：同步调用 · 虚线：按需/异步边界（断点已标注，消费者未定位处不会臆造连线）</text>
    <rect x="18" y="238" width="1044" height="46" rx="8" fill="rgba(148,163,184,.04)" stroke="rgba(148,163,184,.18)"/>
    <text class="lbl" x="32" y="258" font-weight="700" fill="#94A3B8">外部：CUDA Runtime / NCCL / Triton kernels · 证据：vllm/v1/worker/gpu_model_runner.py:512 · vllm/attention/registry.py:64</text>
    <text class="lbl" x="32" y="275">LLM 只生成盒子标签与分组名；节点与连线 100% 来自静态分析（铁律）。</text>
  </svg>`;
}
function genericArch(d){
  const mods = d.modules.slice(0,5);
  const w = 186, gap = 22;
  return `<svg class="arch" viewBox="0 0 1080 120" role="img">
    <defs><marker id="ah2" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8Z" fill="rgba(148,163,184,.7)"/></marker></defs>
    ${mods.map((m,i)=>{ const x=18+i*(w+gap); return `<g class="node"><rect class="box" x="${x}" y="26" width="${w}" height="62" rx="8"/><text x="${x+14}" y="52" font-weight="700">${esc(m.name)}</text><text class="lbl" x="${x+14}" y="70">${esc((m.desc||m.layer||"").slice(0,20))}</text></g>` + (i<mods.length-1?`<line class="edge" x1="${x+w}" y1="57" x2="${x+w+gap}" y2="57" marker-end="url(#ah2)"/>`:""); }).join("")}
    <text class="lbl" x="18" y="108">分层视图（简化）· 完整 C4 图在扫描队列中 · 节点/边来自静态分析</text>
  </svg>`;
}

/* ---------- 运行 ---------- */
function paneRun(r, d){
  const rb = d.runbook;
  return `<div class="tabpane ${CURRENT_TAB("run")}" id="pane-run">
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:4px 0 14px">
      <span class="badge ${rb.rating==="A"?"ok":rb.rating==="B"?"info":"warn"}" style="font-size:13px;padding:4px 12px">可运行度 ${RUN_GRADE[rb.rating]}</span>
      ${rb.verified?`<span class="small muted">验证于 ${esc(rb.verified.at)} · commit <span class="mono">${esc(rb.verified.commit)}</span> · ${esc(rb.verified.sandbox)} · ${esc(rb.verified.result)}</span>`:`<span class="small amber">静态识别，未在沙箱验证</span>`}
    </div>
    ${rb.steps.length?`
    <div class="card" style="padding:6px 18px">
      ${rb.steps.map((s,i)=>`<div class="step"><span class="no">${i+1}</span><div class="body">
        <b>${esc(s.t)}</b> ${s.note?`<span class="small faint">— ${esc(s.note)}</span>`:""}
        <div class="cmd"><code>${esc(s.c)}</code><button class="copy" onclick="copy(this.parentElement.firstElementChild.textContent)">复制</button></div>
        ${s.ev?`<div class="ev mono">${esc(s.ev)}</div>`:""}
      </div></div>`).join("")}
    </div>`:`<div class="empty"><b>运行方案尚未生成</b>该仓库为 Tier C 收录，静态识别字段可用；沙箱验证排期中</div>`}

    <div class="grid g3" style="margin-top:16px">
      <div class="card"><h3>依赖的中间件 / 外部服务</h3>
        ${rb.middleware.length?rb.middleware.map(m=>`<div class="small" style="padding:5px 0;border-bottom:1px solid var(--line)"><b>${esc(m.k)}</b><span class="muted"> — ${esc(m.v)}</span></div>`).join(""):`<div class="small faint">无额外依赖</div>`}</div>
      <div class="card"><h3>环境变量 · 端口</h3>
        ${rb.env.length?rb.env.map(e=>`<div class="small" style="padding:5px 0;border-bottom:1px solid var(--line)"><span class="mono" style="color:var(--blue)">${esc(e.k)}</span><span class="muted"> — ${esc(e.v)}</span></div>`).join(""):`<div class="small faint">—</div>`}
        ${rb.ports.length?`<div class="small" style="margin-top:8px">${rb.ports.map(p=>`<span class="badge info">${esc(p.k)} · ${esc(p.v)}</span>`).join(" ")}</div>`:""}</div>
      <div class="card"><h3>常见失败 & 修复</h3>
        ${rb.failures.length?rb.failures.map(f=>`<div class="small" style="padding:5px 0;border-bottom:1px solid var(--line)"><b class="amber">${esc(f.k)}</b><div class="muted">${esc(f.v)}</div></div>`).join(""):`<div class="small faint">暂无记录</div>`}</div>
    </div>
    ${rb.ready?`<div class="callout"><b>就绪判断</b>：${esc(rb.ready)}</div>`:""}
    <div class="callout" style="border-left-color:var(--blue)"><b>DevContainer</b>：${rb.devcontainer?"已生成（含运行时与系统依赖）— 在 VSCode 中「Reopen in Container」即得同款环境。":"未生成 — 该仓库依赖 GPU/私有服务，暂不提供。"} ${rb.devcontainer?'<span class="link" onclick="toast(\'原型演示：生成 .devcontainer 目录\')">查看配置 →</span>':""}</div>
  </div>`;
}

/* ---------- 时间轴 ---------- */
function paneTimeline(r, d, q){
  const onlyB = q.get("bf") === "1";
  let rels = d.releases.slice();
  if (onlyB) rels = rels.filter(x => x.breaking);
  return `<div class="tabpane ${CURRENT_TAB("timeline")}" id="pane-timeline">
    <div class="toolbar" style="margin-top:4px">
      <div class="seg"><button class="${onlyB?"":"active"}" onclick="setTimelineFilter(false)">全部版本</button><button class="${onlyB?"active":""}" onclick="setTimelineFilter(true)">仅 BREAKING</button></div>
      <span class="spacer"></span>
      <span class="badge ghost tiny">release 15 分钟轮询 · 摘要 flash / breaking pro</span>
    </div>
    <div class="timeline">
      ${rels.length?rels.map(x=>`<div class="tl ${x.breaking?"breaking":""}">
        <div class="date">${esc(x.date)} · <span class="mono">${esc(x.tag)}</span> ${x.breaking?'<span class="badge warn">BREAKING</span>':""}</div>
        <div class="title">${esc(x.sum)}</div>
        <div class="body">${esc(x.detail||"")}</div>
        ${(x.perf||[]).map(p=>`<span class="perf">📈 ${esc(p)}</span>`).join("")}
        ${x.migration?`<details style="margin-top:6px"><summary class="link small">迁移步骤</summary><div class="small muted" style="margin-top:4px">${esc(x.migration)}</div></details>`:""}
      </div>`).join(""):`<div class="empty">没有符合条件的版本</div>`}
      ${d.advisories.length?`<div class="tl advisory"><div class="date">安全公告</div><div class="title">发现 ${d.advisories.length} 条关联公告（含已修复）</div><div class="body">详见「生态 · 安全」Tab。</div></div>`:""}
    </div>
    ${d.releases[0]&&d.releases[0].impact?`<div class="callout warn"><b>learning_impact</b>：${esc(d.releases[0].impact)}</div>`:""}
    <h3 class="section-title">更新事件流<span class="hint">只追加 · 可过滤 · 订阅匹配后 15 分钟内通知</span></h3>
    <div class="card" style="padding:6px 18px">
      ${EVENTS.filter(e=>e.repo===r.slug).concat(EVENTS.filter(e=>e.repo!==r.slug)).slice(0,5).map(e=>`<div class="notif"><span class="ic">${e.icon}</span><div style="flex:1"><div>${esc(e.title)}</div><div class="meta">${esc(e.meta)}</div></div><span class="badge ghost tiny">${esc(e.type)}</span></div>`).join("")}
    </div>
  </div>`;
}

/* ---------- 生态 · 安全 ---------- */
function paneEco(r, d){
  const flagBadge = f => f==="ok"?`<span class="badge ok tiny">正常</span>`:f==="vuln"?`<span class="badge err tiny">有漏洞</span>`:`<span class="badge warn tiny">过时</span>`;
  return `<div class="tabpane ${CURRENT_TAB("eco")}" id="pane-eco">
    <div class="grid g2">
      <div class="card">
        <h3>依赖清单<span class="hint">manifest 解析 + OSV 版本区间</span></h3>
        ${d.deps.length?`<table class="data"><thead><tr><th>依赖</th><th>版本</th><th>类型</th><th></th></tr></thead><tbody>
          ${d.deps.map(x=>`<tr><td class="mono small">${esc(x.name)}</td><td class="small">${esc(x.ver)}</td><td class="small muted">${esc(x.kind)}</td><td>${flagBadge(x.flag)}</td></tr>`).join("")}
        </tbody></table>`:`<div class="empty" style="padding:16px">依赖清单生成中</div>`}
      </div>
      <div class="card">
        <h3>被依赖（生态中的位置）</h3>
        ${d.dependents?`<div style="font-size:26px;font-weight:800" class="teal">${esc(d.dependents.count)}</div>
          <div class="tiny faint" style="margin:4px 0 10px">${esc(d.dependents.note)}</div>
          ${d.dependents.examples.map(x=>`<div class="small" style="padding:4px 0;border-bottom:1px solid var(--line)">🔗 ${esc(x)}</div>`).join("")}`
        :`<div class="empty" style="padding:16px"><b>暂无数据</b>第三方源不可用时不显示 0（口径要求）</div>`}
      </div>
    </div>

    <h3 class="section-title">安全公告<span class="hint">GH Advisory + OSV · 每日同步</span></h3>
    <div class="card" style="padding:4px 6px">
      ${d.advisories.length?`<table class="data"><thead><tr><th>公告</th><th>严重度</th><th>摘要</th><th>影响版本</th><th>修复版本</th></tr></thead><tbody>
        ${d.advisories.map(a=>`<tr><td class="mono small">${esc(a.id)}</td><td>${a.sev==="high"?`<span class="badge err">high</span>`:a.sev==="medium"?`<span class="badge warn">medium</span>`:`<span class="badge info">low</span>`}</td><td class="small">${esc(a.summary)}</td><td class="small mono">${esc(a.affected)}</td><td class="small mono">${esc(a.fixed)}</td></tr>`).join("")}
      </tbody></table>`:`<div class="empty" style="padding:16px"><b>未检出关联公告</b>≠ 无漏洞：仅代表当前数据源未匹配到记录（页脚有固定免责口径）</div>`}
    </div>

    <h3 class="section-title">贡献者洞察<span class="hint">GraphQL 聚合 · 每周一全量</span></h3>
    <div class="grid g2">
      <div class="card">
        <div class="grid g3" style="margin-bottom:10px">
          <div><div class="faint tiny">贡献者</div><div style="font-size:20px;font-weight:800">${esc(d.active90)}</div></div>
          <div><div class="faint tiny">Bus factor</div><div style="font-size:20px;font-weight:800">${esc(d.busFactor)}</div></div>
          <div><div class="faint tiny">首次响应</div><div style="font-size:20px;font-weight:800">${esc(d.firstResp)}</div></div>
        </div>
        ${d.contributors.length?d.contributors.map(c=>barRow(c.login, c.pct, 15)).join(""):`<div class="small faint">明细生成中</div>`}
      </div>
      <div class="card">
        <h3>健康度维度</h3>
        ${HEALTH_DIMS.map((x,i)=>barRow(x.k, d.healthDims[i])).join("")}
        <div class="tiny faint" style="margin-top:8px">单人项目不直接判低分，但会显示「bus factor = 1」风险提示。</div>
      </div>
    </div>
  </div>`;
}

/* ---------- 中文文档 ---------- */
function paneDocs(r, d){
  const ds = d.docSample;
  return `<div class="tabpane ${CURRENT_TAB("docs")}" id="pane-docs">
    ${ds?`
    <div class="grid" style="grid-template-columns:250px 1fr;align-items:start">
      <div class="doclist">
        ${ds.files.map((f,i)=>`<div class="dl ${i===0?"active":""}" onclick="toast('原型演示：切换到 ${esc(f.path)}')"><span class="mono small">${esc(f.path)}</span><span class="ds">${esc(f.size)}</span></div>`).join("")}
        <div class="small faint" style="margin-top:8px">镜像更新：每日 02:00 · 机器翻译 · 术语库锁定</div>
      </div>
      <div>
        <div id="docReader">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px">
            <div class="seg"><button class="active" onclick="setDocView(0,this)">原文</button><button onclick="setDocView(1,this)">中文译文</button><button onclick="setDocView(2,this)">双语对照</button></div>
            <span class="badge ghost tiny">翻译 commit ${esc(ds.commit)} · deepseek-flash</span>
          </div>
          <div class="trview" id="tr0"><div class="card small muted">${esc(ds.en.join("\n\n"))}</div></div>
          <div class="trview hide"><div class="card" style="font-size:13.5px">${ds.zh.map(z=>`<p style="margin-bottom:10px">${z}</p>`).join("")}</div>
            <div class="tiny faint" style="margin-top:6px">机器翻译 · 已通过术语一致性 / 代码块 hash / 锚点校验</div></div>
          <div class="trview hide">${ds.en.map((en,i)=>`<div class="tr-para"><div class="tr-en">${esc(en)}</div><div>${ds.zh[i]||""}</div></div>`).join("")}
            <div class="small faint" style="margin-top:8px">术语：${ds.terms.map(t=>`<span class="term" title="${esc(t.en)} → ${esc(t.zh)}">${esc(t.zh)}</span>`).join(" · ")}</div></div>
        </div>
        <div class="grid g3" style="margin-top:14px">
          <div class="card tight"><div class="faint tiny">代码块</div><div class="green" style="font-weight:700">0 处改动</div></div>
          <div class="card tight"><div class="faint tiny">术语一致率</div><div class="green" style="font-weight:700">98.6%</div></div>
          <div class="card tight"><div class="faint tiny">锚点/链接</div><div class="green" style="font-weight:700">全部保留</div></div>
        </div>
      </div>
    </div>`:`
    <div class="empty" style="padding:34px"><b>该仓库的文档翻译尚未就绪</b>按需翻译：加入队列后 6 小时内完成（每日 02:00 镜像批量 + 单篇按需）<div style="margin-top:12px"><button class="btn primary" onclick="toast('原型演示：已加入翻译队列，预计 6 小时内完成')">加入翻译队列</button></div></div>`}
  </div>`;
}

/* ---------- 学习 · 问答 ---------- */
function paneLearn(r, d){
  const cidv = cid(r.slug);
  QUIZ_REF[cidv] = d.quiz;
  const doneChapters = d.chapters.filter(c=>c.s==="done").length;
  return `<div class="tabpane ${CURRENT_TAB("learn")}" id="pane-learn">
    <h3 class="section-title" style="margin-top:4px">三层学习地图<span class="hint">5 分钟 / 30 分钟 / 扩展练习 · 全部由静态分析驱动</span></h3>
    <div class="seg" id="pathSeg" style="margin-bottom:12px">
      <button class="active" onclick="setPath(0,this)">5 分钟地图</button>
      <button onclick="setPath(1,this)">30 分钟主链路</button>
      <button onclick="setPath(2,this)">扩展练习</button>
    </div>
    <div class="pathview">
      <div class="card">
        <h3>目录树 + 职责一句话</h3>
        ${d.modules.length?d.modules.slice(0,6).map(m=>`<div class="small" style="display:flex;gap:10px;padding:4px 0"><span class="mono" style="color:var(--blue);min-width:200px">${esc(m.path||m.name)}</span><span class="muted">${esc(m.desc||"")}</span></div>`).join(""):`<div class="empty" style="padding:14px">生成中</div>`}
      </div>
    </div>
    <div class="pathview hide">
      ${d.flow.length?`<div class="card" style="padding:8px 18px">${d.flow.map(f=>`<div class="step"><span class="no">${f.n}</span><div class="body"><b>${esc(f.label)}</b><div class="small muted">${esc(f.desc)}</div><div class="ev mono">${esc(f.file)}</div></div></div>`).join("")}</div>`:`<div class="empty">主链路生成中</div>`}
    </div>
    <div class="pathview hide">
      <div class="card">
        <h3>扩展练习（改哪 3 个文件）</h3>
        ${d.modules.length?`<div class="small muted">基于扩展点识别：注册表模式 / 插件目录 / 配置驱动</div>
        <div class="step" style="padding-top:12px"><span class="no">1</span><div class="body"><b>新增一个 ${esc(d.modules[d.modules.length-1].name)} 实现</b><div class="small muted">在注册表注册后即可被上层发现（可运行断言：${esc(r.lang==="Python"?"pytest tests/":"pnpm test")} 通过）</div><div class="ev mono">${esc(d.modules[d.modules.length-1].path||"")}</div></div></div>
        <div class="step"><span class="no">2</span><div class="body"><b>补充一个失败路径测试</b><div class="small muted">覆盖错误分支，验证错误分类与日志</div></div></div>
        <div class="step"><span class="no">3</span><div class="body"><b>把一个硬编码参数提升为配置项</b><div class="small muted">验证：现有测试全绿 + 新配置有默认值</div></div></div>`:`<div class="small faint">扩展点识别中（需完成静态分析）</div>`}
      </div>
    </div>

    <h3 class="section-title">深读测验<span class="hint">答案必须可由 file:line 证实 · 计入学习进度</span></h3>
    ${d.quiz.length?d.quiz.map((x,qi)=>`
      <div class="quiz" id="quiz-${cidv}-${qi}">
        <div class="qq">${qi+1}. ${esc(x.q)}</div>
        ${x.opts.map((o,oi)=>`<button class="qopt" onclick="quizPick('${cidv}',${qi},${oi})">${String.fromCharCode(65+oi)}. ${esc(o)}</button>`).join("")}
        <div class="qexp hide" id="qexp-${cidv}-${qi}">${esc(x.exp)}<span class="evidence">${esc(x.ev)}</span></div>
      </div>`).join(""):`<div class="empty">该仓库测验生成中（章节完成后自动生成）</div>`}

    <h3 class="section-title">学习教练<span class="hint">按水平排课 · 每日 06:00 生成 · 完成 ${doneChapters}/7 章</span></h3>
    <div class="seg" id="coachSeg" style="margin-bottom:12px">
      <button class="active" onclick="setCoach('new',this)">新手 · 1 章/天</button>
      <button onclick="setCoach('mid',this)">进阶 · 2 章/天</button>
      <button onclick="setCoach('senior',this)">资深 · 3 章/天</button>
    </div>
    ${["new","mid","senior"].map(lv=>`<div class="coachview ${lv==="new"?"":"hide"}" data-lv="${lv}"><div class="card"><div class="grid g4">
      ${coachDays(lv, doneChapters).map(dd=>`<div class="card tight" style="background:var(--surface2)"><div class="faint tiny">${dd.day}</div><div class="small" style="font-weight:700;margin-top:2px">${dd.title}</div><div class="tiny faint">${dd.min} 分钟 · ${dd.note||"阅读 + 笔记"}</div></div>`).join("")}
    </div><div class="tiny faint" style="margin-top:8px">复习日：完成全部章节 quiz 并复述主链路；错题按 1d/3d/7d/14d 间隔复推。</div></div></div>`).join("")}

    <h3 class="section-title">仓库问答<span class="hint">RAG · 引用校验 · 无法证实会明确拒答</span></h3>
    <div class="qa-input"><input id="qaInput" placeholder="例如：一次推理请求经过哪些模块？新增 backend 改哪里？" onkeydown="if(event.key==='Enter')askQA()"><button class="btn primary" onclick="askQA()">提问</button></div>
    <div id="qaOut"></div>
    <div class="small faint" style="margin-top:8px">热门问题全局缓存；回答带可点击的 <span class="mono">file:line</span>，置信度低于 0.5 一律标「推测」。</div>
  </div>`;
}
function coachDays(lv, done){
  const order = ["A1 全局地图","A3 模块职责","A4 主链路","A2 关键权衡","A5 违背点","A6 场景适配","A7 对比同类"];
  const per = lv==="new"?1:lv==="mid"?2:3;
  const days = []; let idx = 0, day = 1;
  while (idx < order.length && day <= 5) {
    const batch = order.slice(idx, idx+per); idx += per;
    days.push({ day:`Day ${day}`, title:batch.join(" + "), min:per===1?45:per===2?60:90, note: day===1?"先建立全局地图":"" });
    day++;
  }
  days.push({ day:`Day ${day}`, title:"复习日 · quiz + 复述主链路", min:40, note:"错题进入 SRS 队列" });
  return days;
}
function askQA(){
  const inp = $("#qaInput"); if (!inp) return;
  const q = inp.value.trim() || "一次推理请求经过哪些模块？";
  const out = $("#qaOut");
  out.innerHTML = `<div class="qa-ans"><div class="muted small">检索中…（BM25 + 向量 RRF → rerank）</div></div>`;
  setTimeout(()=>{
    out.innerHTML = `<div class="qa-ans">
      <div style="font-size:13.5px">一次请求的路径是：<b>entrypoints</b>（协议适配）→ <b>engine</b>（消息循环，入队）→ <b>core/Scheduler</b>（按 token 预算选批、分配 KV 块）→ <b>worker</b>（前向 + 采样）→ 经 <b>Detokenizer</b> 增量返回。抢占发生在调度层，KV 块换出或重组，不会中断上层协议。</div>
      <div class="qa-cites">${["vllm/entrypoints/openai/api_server.py:412","vllm/v1/engine/async_llm.py:156","vllm/v1/core/sched/scheduler.py:288","vllm/v1/worker/gpu_model_runner.py:512"].map(c=>`<span class="cite" onclick="toast('原型演示：跳转代码查看器并高亮该行')">${c}</span>`).join("")}</div>
      <div class="conf-row"><span class="badge ok">confidence 0.92</span><span class="badge tier">引用已校验</span><span class="badge ghost">基于 commit ${esc((CURRENT&&detailOf(CURRENT).runbook.verified||{}).commit||"HEAD")}</span></div>
    </div>`;
  }, 450);
}
