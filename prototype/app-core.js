/* ================= 核心：工具 / 路由 / 首页 / 榜单 ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const R = {}; REPOS.forEach(r => R[r.slug] = r);

const fmt = n => n >= 1e6 ? (n/1e6).toFixed(2)+"m" : n >= 1e5 ? Math.round(n/1e3)+"k" : n >= 1e3 ? (n/1e3).toFixed(1)+"k" : String(n);
const esc = s => String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const cid = s => s.replace(/[^a-z0-9]/gi,"-");
const store = {
  get(k, d){ try { const v = localStorage.getItem("gitatlas."+k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v){ try { localStorage.setItem("gitatlas."+k, JSON.stringify(v)); } catch {} },
};
let toastTimer = null;
function toast(msg){
  const t = $("#toast"); if (!t) return;
  t.textContent = msg; t.hidden = false; t.style.opacity = 1;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.style.opacity = 0; setTimeout(() => t.hidden = true, 260); }, 2200);
}
function copy(text){
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast("已复制 ✓")).catch(() => toast("复制失败，请手动选择"));
  } else toast("浏览器不支持剪贴板，请手动复制");
}
const go = h => { location.hash = h; };

/* 收藏 / 订阅 */
const seeds = { favs: ["vllm-project/vllm","langchain-ai/langgraph"], subs: ["vllm-project/vllm","deepseek-ai/deepseek-harness"] };
const favs = () => store.get("favs", seeds.favs.slice());
const subs = () => store.get("subs", seeds.subs.slice());
function toggleList(key, slug, onMsg, offMsg){
  const arr = (key === "favs" ? favs() : subs());
  const i = arr.indexOf(slug);
  if (i >= 0) { arr.splice(i,1); toast(offMsg); } else { arr.push(slug); toast(onMsg); }
  store.set(key, arr); route();
}

/* 徽标 */
const tierBadge = t => `<span class="badge tier">Tier ${t}</span>`;
const healthBadge = h => h >= 90 ? `<span class="badge ok">健康 ${h}</span>` : h >= 80 ? `<span class="badge info">健康 ${h}</span>` : `<span class="badge warn">健康 ${h}</span>`;
const learnBadge = v => v >= 85 ? `<span class="badge ok">可学 ${v}</span>` : v >= 75 ? `<span class="badge info">可学 ${v}</span>` : `<span class="badge warn">可学 ${v}</span>`;
const runBadge = g => g === "A" ? `<span class="badge ok">运行 A</span>` : g === "B" ? `<span class="badge info">运行 B</span>` : g === "C" ? `<span class="badge warn">运行 C</span>` : `<span class="badge err">运行 D</span>`;
const confBadge = c => c >= .8 ? `<span class="badge ok">C ${c.toFixed(2)}</span>` : c >= .6 ? `<span class="badge info">C ${c.toFixed(2)}</span>` : `<span class="badge warn">C ${c.toFixed(2)}</span>`;

/* Sparkline */
function spark(vals, w = 92, h = 24, color = "var(--signal)", fill = true){
  const min = Math.min(...vals), max = Math.max(...vals), pad = 2;
  const px = i => pad + i * (w - pad*2) / (vals.length - 1);
  const py = v => pad + (1 - (v - min) / (max - min || 1)) * (h - pad*2);
  const pts = vals.map((v,i) => `${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(" ");
  const area = `<polygon points="${pad},${h-pad} ${pts} ${w-pad},${h-pad}" fill="${color}" opacity=".12"/>`;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${fill?area:""}<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${px(vals.length-1)}" cy="${py(vals[vals.length-1])}" r="2" fill="${color}"/></svg>`;
}

/* 雷达图（7 维） */
function radarSvg(values, labels, size = 250){
  const cx = size/2, cy = size/2, rad = size/2 - 30, n = values.length;
  const pt = (i, v) => {
    const a = -Math.PI/2 + i * 2*Math.PI/n, r = rad * Math.max(v,0) / 100;
    return [cx + Math.cos(a)*r, cy + Math.sin(a)*r];
  };
  const grids = [25,50,75,100].map(g => {
    const p = Array.from({length:n}, (_,i) => pt(i,g).map(x=>x.toFixed(1)).join(",")).join(" ");
    return `<polygon class="gridl" points="${p}"/>`;
  }).join("");
  const axes = Array.from({length:n}, (_,i) => { const [x,y]=pt(i,100); return `<line class="axis" x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; }).join("");
  const area = Array.from({length:n}, (_,i) => pt(i, values[i]).map(x=>x.toFixed(1)).join(",")).join(" ");
  const labelsHtml = Array.from({length:n}, (_,i) => {
    const [x,y] = pt(i, 118);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${esc(labels[i])}</text>`;
  }).join("");
  return `<svg class="radar" viewBox="0 0 ${size} ${Math.round(size*1.02)}">${grids}${axes}<polygon class="area" points="${area}"/>${labelsHtml}</svg>`;
}

/* 条 */
const barRow = (k, v, max = 100, cls = "") => `<div class="brow"><span class="k" title="${esc(k)}">${esc(k)}</span><span class="bar ${cls}"><i style="width:${Math.max(0,Math.min(100, v/max*100)).toFixed(1)}%"></i></span><span class="v">${typeof v === "number" ? Math.round(v) : v}</span></div>`;

/* 详情合并（Tier 降级） */
const alt = n => Math.max(5, Math.min(99, n));
function detailOf(r){
  if (DETAILS[r.slug]) return DETAILS[r.slug];
  const l = LIGHT[r.slug] || {};
  const h = r.health, L = r.learn;
  return {
    ...l,
    summary: r.desc + "。",
    problem: l.problem || "深度内容生成中（Tier B 队列，预计 24h 内完成）。",
    useCases: l.useCases || [], notFor: l.notFor || [],
    stack: l.stack || [], runtime: "",
    modules: (l.modules || []).map(m => ({ name: m, layer: "", desc: "", path: "" })),
    depNote: "", states: [], stateNote: "", flow: [],
    chapters: CHAPTER_NAMES.map(() => ({ s: "pending", e: 0 })),
    runbook: { rating: r.run, verified: null, steps: [], middleware: [], env: [], ports: [], ready: "", failures: [], devcontainer: false },
    releases: l.releases || [],
    deps: [], dependents: null, advisories: [],
    keyfiles: [], quiz: [], docSample: null,
    healthDims: [alt(h+2), alt(h-2), alt(h-5), alt(h+1), alt(h-4), alt(h-7), alt(h+1), alt(h-3)],
    learnDims: [alt(L-3), alt(L-5), alt(L+2), alt(L-6), alt(L+4), alt(L-12), alt(L-8)],
    contributors: [], busFactor: "—", prMedian: "—", firstResp: "—", active90: "—",
  };
}

/* ================= 路由 ================= */
function parseHash(){
  const raw = (location.hash || "#/").replace(/^#\/?/, "");
  const [p, qs] = raw.split("?");
  return { seg: p.split("/").filter(Boolean), q: new URLSearchParams(qs || "") };
}
function route(){
  const { seg, q } = parseHash();
  const top = seg[0] || "";
  $$("#navlinks a").forEach(a => a.classList.toggle("active", a.dataset.nav === top));
  let html;
  if (!seg.length) html = renderHome();
  else if (top === "trending") html = renderTrending(seg[1] || "trending_d7", q);
  else if (top === "repo" && seg[1] && seg[2]) html = renderRepo(seg[1] + "/" + seg[2], q);
  else if (top === "watch") html = renderWatch();
  else if (top === "library") html = renderLibrary();
  else if (top === "compare") html = renderCompare(q);
  else if (top === "methodology") html = renderMethodology();
  else if (top === "admin") html = renderAdmin();
  else if (top === "skills") html = renderSkills();
  else html = `<div class="empty"><b>404</b>页面不存在 — <span class="link" onclick="go('#/')">回到首页</span></div>`;
  $("#app").innerHTML = html;
  window.scrollTo({ top: 0 });
  updateSearch();
}

/* ================= 首页 ================= */
function renderHome(){
  const movers = BOARD_DEFS.trending_d7.order.slice(0,5).map(slug => R[slug]);
  return `
  <section class="hero" style="padding:26px 0 8px">
    <div style="display:inline-flex;gap:8px;align-items:center;margin-bottom:14px">
      <span class="badge tier">Phase 0 · 原型评审</span>
      <span class="badge ghost">数据演示 · 接口与真实采集一致</span>
    </div>
    <h1 style="font-size:38px;line-height:1.18;letter-spacing:-1px;max-width:820px">
      读懂 GitHub：<span class="teal">从「发现」到「跑起来」</span>
    </h1>
    <p class="muted" style="font-size:15px;max-width:720px;margin:10px 0 18px">
      发现值得学的项目 → 看懂架构与数据流 → 在本地真正跑起来 → 持续追踪它的变化。
      每个结论都有数据来源、置信度与 <span class="mono">file:line</span> 证据。
    </p>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn primary" onclick="document.getElementById('globalSearch').focus()">🔍 搜索一个仓库，开始深读</button>
      <button class="btn ghost" onclick="go('#/trending/trending_d7')">查看 7 日增长榜</button>
      <button class="btn ghost" onclick="go('#/methodology')">榜单口径怎么算</button>
    </div>
    <div class="statgrid grid g4" style="margin-top:22px">
      <div class="stat"><div class="label">已收录公开仓库</div><div class="value teal">12,486</div><div class="sub">每日快照 · 每小时榜单</div></div>
      <div class="stat"><div class="label">今日入库事件</div><div class="value">1,284</div><div class="sub">release / commit / advisory</div></div>
      <div class="stat"><div class="label">深读页已生成</div><div class="value">3,210</div><div class="sub">Tier A 全量 · B 按需</div></div>
      <div class="stat"><div class="label">采集任务成功率 · 24h</div><div class="value green">99.4%</div><div class="sub">失败 100% 进 DLQ</div></div>
    </div>
  </section>

  <div class="grid g2" style="margin-top:6px;align-items:start">
    <section class="card" style="padding:16px 16px 8px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <h3 style="margin:0">🔥 今日增长最快</h3>
        <span class="link small" onclick="go('#/trending/trending_d7')">全部榜单 →</span>
      </div>
      ${movers.map(r => `
        <div style="display:flex;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid var(--line);cursor:pointer" onclick="go('#/repo/${r.slug}')">
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;font-size:13.5px">${esc(r.slug)}</div>
            <div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.desc)}</div>
          </div>
          ${spark(r.spark)}
          <div style="text-align:right;flex:none"><div class="delta-up">+${fmt(r.d7)}</div><div class="faint tiny">${(r.d7/(r.stars-r.d7)*100).toFixed(1)}% / 7d</div></div>
        </div>`).join("")}
    </section>

    <section class="card" style="padding:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <h3 style="margin:0">🛰️ AI 组织雷达</h3>
        <span class="badge ghost tiny">组织白名单</span>
      </div>
      ${ORGS.map(o => `
        <div style="padding:9px 0;border-bottom:1px solid var(--line)">
          <div style="display:flex;justify-content:space-between;gap:10px">
            <b style="font-size:13.5px">${esc(o.label)} <span class="faint tiny mono">${esc(o.name)}</span></b>
            <span class="badge ghost tiny">${esc(o.tag)}</span>
          </div>
          <div class="muted small" style="margin-top:2px">${o.repos} 个仓库 · 今日：${esc(o.today)}</div>
        </div>`).join("")}
    </section>
  </div>

  <h2 class="section-title">从「发现」到「跑起来」<span class="hint">任选一个入口，走完整闭环</span></h2>
  <div class="grid g3">
    <div class="card" style="cursor:pointer" onclick="go('#/trending/fastest')">
      <div class="badge info">① 发现</div>
      <h3 style="margin-top:10px">增长榜 + 为什么上榜</h3>
      <p class="muted small">每条榜单解释贡献最大的 2 个因子，可信度 <span class="mono">C</span> 低于阈值不进主榜。</p>
    </div>
    <div class="card" style="cursor:pointer" onclick="go('#/repo/vllm-project/vllm')">
      <div class="badge info">② 理解</div>
      <h3 style="margin-top:10px">深读页 7 个 Tab</h3>
      <p class="muted small">架构图 / 状态机 / 数据流 / 关键文件导读 / 七维可学习性，结论带 <span class="mono">file:line</span>。</p>
    </div>
    <div class="card" style="cursor:pointer" onclick="go('#/repo/vllm-project/vllm?tab=run')">
      <div class="badge info">③ 运行</div>
      <h3 style="margin-top:10px">可运行度 + 卡点诊断</h3>
      <p class="muted small">A/B/C/D 评级、中间件与环境变量清单、常见失败原因与修复命令。</p>
    </div>
  </div>

  <h2 class="section-title">新上榜<span class="hint">创建 ≤ 180 天，0.4×增长 + 0.3×可学习性 + 0.3×健康</span></h2>
  <div class="grid g2">
    ${BOARD_DEFS.new.order.map(slug => { const r = R[slug]; return `
      <div class="card tight" style="display:flex;gap:12px;align-items:center;cursor:pointer" onclick="go('#/repo/${r.slug}')">
        ${spark(r.spark,60,26)}
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:13.5px">${esc(r.slug)} <span class="badge ok tiny">NEW</span></div>
          <div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.desc)}</div>
        </div>
        <div style="text-align:right"><div class="teal" style="font-weight:700">★ ${fmt(r.stars)}</div><div class="delta-up tiny">+${fmt(r.d7)} /7d</div></div>
      </div>`; }).join("")}
  </div>`;
}

/* ================= 榜单 ================= */
const openWhy = new Set();
function setBoard(key){ const {q} = parseHash(); const p = new URLSearchParams(q); go(`#/trending/${key}${p.toString()?"?"+p:""}`); }
function setFilter(k, v){ const {seg, q} = parseHash(); q.set(k, v); const qs = q.toString(); go(`#/trending/${seg[1]||"trending_d7"}${qs?"?"+qs:""}`); }
function toggleConf(on){ setFilter("conf", on ? "1" : "0"); }
function toggleWhy(slug){
  const id = cid(slug); const row = $("#why-"+id), btn = $("#whybtn-"+id);
  if (!row) return;
  row.hidden = !row.hidden;
  if (btn) btn.textContent = row.hidden ? "为什么上榜 ▾" : "收起因子 ▴";
}

function renderTrending(boardKey, q){
  const def = BOARD_DEFS[boardKey] || BOARD_DEFS.trending_d7;
  const lang = q.get("lang") || "all";
  const cat = q.get("cat") || "all";
  const confOn = q.get("conf") === "1";
  let rows = def.order.map(s => R[s]).filter(Boolean);
  if (lang !== "all") rows = rows.filter(r => r.lang === lang);
  if (cat !== "all") rows = rows.filter(r => r.cats.includes(cat));
  if (confOn) rows = rows.filter(r => r.conf >= 0.8);
  const langs = [...new Set(REPOS.map(r => r.lang))];
  const cats = [...new Set(REPOS.flatMap(r => r.cats))];

  return `
  <h1 style="font-size:26px;letter-spacing:-.5px">趋势榜单</h1>
  <p class="muted small" style="margin:4px 0 0">${esc(def.desc)}</p>

  <div class="toolbar">
    ${Object.entries(BOARD_DEFS).map(([k, v]) => `<button class="chip ${k===boardKey?"active":""}" onclick="setBoard('${k}')">${esc(v.label)}</button>`).join("")}
    <span class="spacer"></span>
    <span class="badge ghost tiny">数据截至 2026-12-13 14:00 · 每小时重算</span>
  </div>
  <div class="toolbar" style="margin-top:-4px">
    <select onchange="setFilter('lang', this.value)">
      <option value="all">全部语言</option>
      ${langs.map(l => `<option value="${l}" ${l===lang?"selected":""}>${l}</option>`).join("")}
    </select>
    <select onchange="setFilter('cat', this.value)">
      <option value="all">全部分类</option>
      ${cats.map(c => `<option value="${c}" ${c===cat?"selected":""}>${c}</option>`).join("")}
    </select>
    <label style="display:inline-flex;gap:8px;align-items:center;font-size:12.5px;color:var(--muted)">
      <span class="switch ${confOn?"on":""}" onclick="toggleConf(${confOn?"false":"true"})" role="switch" aria-checked="${confOn}"></span>
      仅看高可信（C ≥ 0.8）
    </label>
    <span class="spacer"></span>
    <span class="muted small">${rows.length} 个项目</span>
  </div>

  <div class="card scrollx" style="padding:4px 6px">
    <table class="data">
      <thead><tr>
        <th>#</th><th>仓库</th><th>语言</th><th class="num">Stars</th><th>趋势</th>
        <th class="num">7 日</th><th>健康 · 可学</th><th>运行</th><th>可信度</th><th></th>
      </tr></thead>
      <tbody>
      ${rows.length ? rows.map((r, i) => {
        const id = cid(r.slug);
        return `
        <tr class="click">
          <td class="rank num">${i+1}</td>
          <td onclick="go('#/repo/${r.slug}')">
            <div class="repo">${esc(r.owner)}<span class="owner">/</span>${esc(r.name)} ${r.archived?'<span class="badge warn tiny">已归档</span>':''}</div>
            <div class="muted small" style="max-width:430px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.desc)}</div>
          </td>
          <td class="small">${esc(r.lang)}</td>
          <td class="num teal" style="font-weight:700">${fmt(r.stars)}</td>
          <td>${spark(r.spark)}</td>
          <td class="num"><div class="delta-up">+${fmt(r.d7)}</div><div class="faint tiny">${(r.d7/(r.stars-r.d7)*100).toFixed(1)}%</div></td>
          <td><span class="small">${healthBadge(r.health)} ${learnBadge(r.learn)}</span></td>
          <td>${runBadge(r.run)}</td>
          <td>${confBadge(r.conf)}</td>
          <td onclick="event.stopPropagation();toggleWhy('${r.slug}')" style="cursor:pointer;white-space:nowrap"><span class="link small" id="whybtn-${id}">为什么上榜 ▾</span></td>
        </tr>
        <tr class="whyrow" id="why-${id}" hidden><td colspan="10">
          <div class="why-panel">
            ${r.why.map(f => `
              <div class="why-factor">
                <div class="fk">${esc(f.k)}</div>
                <div class="fv teal">${esc(f.v)}</div>
                <div class="bar ${f.pct>=95?"":"amber"}" style="margin-top:6px"><i style="width:${f.pct}%"></i></div>
                <div class="faint tiny" style="margin-top:3px">同类百分位 P${f.pct}</div>
              </div>`).join("")}
            <div class="why-formula">
              进入榜单条件：${esc(def.desc)} ·
              因子定义与权重见 <span class="link" onclick="go('#/methodology')">口径说明</span> ·
              可信度 <span class="mono">C = ${r.conf}</span>（数据完整度 × 来源一致性 × 防刷信号）
            </div>
          </div>
        </td></tr>`;
      }).join("") : `<tr><td colspan="10"><div class="empty" style="border:none"><b>没有符合筛选的项目</b>试试放宽语言/分类或关闭「仅看高可信」</div></td></tr>`}
      </tbody>
    </table>
  </div>
  <div class="callout" style="margin-top:14px">
    <b>为什么不是又一个 Trending？</b>每条目都给出可验证的因子与置信度，而不是只给一个排名；
    <span class="mono">C&lt;0.4</span> 的仓库不进入主榜，防刷检测会标记异常增长形态。
    完整公式见 <span class="link" onclick="go('#/methodology')">方法论</span>。
  </div>`;
}
