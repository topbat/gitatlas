/* ================= 关注 / 我的 / 对比 / 方法论 / 采集看板 / Skill ================= */

/* ---------- 关注 ---------- */
function setWatchFilter(f){ go(`#/watch${f==="all"?"":"?f="+f}`); }
function toggleChannel(id){
  const ch = store.get("channels", { inbox:true, email:false, rss:false });
  ch[id] = !ch[id]; store.set("channels", ch); route();
}
function renderWatch(){
  const f = parseHash().q.get("f") || "all";
  const list = subs().map(s => R[s]).filter(Boolean);
  const ch = store.get("channels", { inbox:true, email:false, rss:false });
  const types = [["all","全部"],["release","版本"],["advisory","安全"],["star","增长"],["archive","归档"]];
  const evs = EVENTS.filter(e => f==="all" || e.type===f);
  return `
  <h1 style="font-size:26px">关注与通知</h1>
  <p class="muted small">订阅 release / 安全公告 / 归档迁移；release → 通知 P95 &lt; 15 分钟。未登录也可浏览全部公开内容。</p>
  <div class="grid g3" style="margin:16px 0">
    <div class="stat"><div class="label">已关注仓库</div><div class="value teal">${list.length}</div><div class="sub">${list.length?"release + 安全事件":"去榜单挑几个"}</div></div>
    <div class="stat"><div class="label">通知投递 P95</div><div class="value green">8.9 min</div><div class="sub">目标 &lt; 15 min</div></div>
    <div class="stat"><div class="label">未读事件</div><div class="value">12</div><div class="sub">站内 / 邮件 / RSS</div></div>
  </div>

  <div class="grid" style="grid-template-columns:1.15fr .85fr;align-items:start">
    <section>
      <h3 class="section-title" style="margin-top:0">我关注的仓库</h3>
      ${list.length?list.map(r=>`<div class="card tight" style="display:flex;gap:12px;align-items:center;margin-bottom:8px">
        ${spark(r.spark,64,26)}
        <div style="flex:1;min-width:0;cursor:pointer" onclick="go('#/repo/${r.slug}')">
          <div style="font-weight:700" class="mono small">${esc(r.slug)}</div>
          <div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.desc)}</div>
        </div>
        <div style="text-align:right;flex:none"><div class="delta-up small">+${fmt(r.d7)} /7d</div><div class="faint tiny">${healthBadge(r.health).replace("badge ","").replace('class="','').slice(0,0)}健康 ${r.health}</div></div>
        <button class="btn ghost sm" onclick="toggleList('subs','${r.slug}','','已取消订阅')">取消</button>
      </div>`).join(""):`
      <div class="empty"><b>还没有关注任何仓库</b>从榜单里挑一个，订阅后新版本与安全公告会推到这里
        <div style="margin-top:12px"><button class="btn primary" onclick="go('#/trending/trending_d7')">去趋势榜</button>
        <button class="btn ghost" onclick="store.set('subs',seeds.subs.slice());route()">一键订阅示例仓库</button></div></div>`}

      <h3 class="section-title">事件流</h3>
      <div class="toolbar" style="margin-top:4px">${types.map(([k,l])=>`<button class="chip ${f===k?"active":""}" onclick="setWatchFilter('${k}')">${l}</button>`).join("")}</div>
      <div class="card" style="padding:6px 18px">
        ${evs.length?evs.map(e=>`<div class="notif"><span class="ic">${e.icon}</span><div style="flex:1">
          <div>${esc(e.title)}</div><div class="meta">${esc(e.repo)} · ${esc(e.meta)}</div></div>
          ${e.breaking?'<span class="badge warn tiny">BREAKING</span>':""}
        </div>`).join(""):`<div class="empty" style="border:none">该类型暂无事件</div>`}
      </div>
    </section>

    <aside>
      <h3 class="section-title" style="margin-top:0">通知渠道</h3>
      <div class="card">
        ${CHANNELS.map(c=>`<div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)">
          <div style="flex:1"><div style="font-weight:600;font-size:13.5px">${esc(c.name)}</div><div class="faint tiny">${esc(c.desc)}</div></div>
          <span class="switch ${ch[c.id]?"on":""}" onclick="toggleChannel('${c.id}')" role="switch" aria-checked="${!!ch[c.id]}"></span>
        </div>`).join("")}
        <div class="tiny faint" style="margin-top:10px">免费层每日摘要配额；breaking / 已星标仓库 release 才生成 AI 摘要（成本护栏）。</div>
      </div>
      <h3 class="section-title">规则</h3>
      <div class="card small muted">
        新 release（15 分钟内）· breaking change（P0）· license 变更（P0）· 安全公告 · 归档/迁移（successor_of）· 性能 benchmark 变化。
      </div>
    </aside>
  </div>`;
}

/* ---------- 我的 ---------- */
function renderLibrary(){
  const list = favs().map(s => R[s]).filter(Boolean);
  return `
  <h1 style="font-size:26px">我的学习空间</h1>
  <p class="muted small">收藏、笔记、学习进度与测验成绩，全部本地可见（原型用 localStorage 演示）。</p>
  <div class="grid g2" style="margin-top:16px">
    <section>
      <h3 class="section-title" style="margin-top:0">收藏（${list.length}）</h3>
      ${list.length?list.map(r=>`<div class="card tight" style="display:flex;align-items:center;gap:12px;margin-bottom:8px">
        <div style="flex:1;min-width:0;cursor:pointer" onclick="go('#/repo/${r.slug}')">
          <div class="mono small" style="font-weight:700">${esc(r.slug)}</div>
          <div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.desc)}</div>
        </div>
        <button class="btn ghost sm" onclick="toggleList('favs','${r.slug}','','已取消收藏')">移除</button>
      </div>`).join(""):`<div class="empty"><b>还没有收藏</b>在深读页点「☆ 收藏」即可加入</div>`}
      <h3 class="section-title">笔记</h3>
      <div class="card small">
        <div style="border-left:2px solid var(--signal);padding-left:10px;margin-bottom:10px">
          <div style="font-weight:600">vLLM 的调度器是单线程事件循环</div>
          <div class="muted">让一致性变简单，但 CPU 后处理要异步拆出。<span class="mono faint">— 来自 A4 主链路</span></div>
        </div>
        <div style="border-left:2px solid var(--blue);padding-left:10px">
          <div style="font-weight:600">Harness 的注册表模式</div>
          <div class="muted">core 不感知插件；新增能力 = 注册，不改循环。</div>
        </div>
        <div class="tiny faint" style="margin-top:10px">支持 Markdown · 引用自动附带 commit sha</div>
      </div>
    </section>
    <section>
      <h3 class="section-title" style="margin-top:0">学习进度</h3>
      <div class="card">
        ${[["vllm-project/vllm",5,7],["deepseek-ai/deepseek-harness",3,7],["langchain-ai/langgraph",2,7]].map(([s,c,t])=>`
          <div style="margin-bottom:12px">
            <div style="display:flex;justify-content:space-between"><span class="mono small">${s}</span><span class="small muted">${c}/${t} 章</span></div>
            <div class="bar" style="margin-top:5px"><i style="width:${c/t*100}%"></i></div>
          </div>`).join("")}
        <div class="tiny faint">测验错题按 1d/3d/7d/14d 间隔复习（SRS）。</div>
      </div>
      <h3 class="section-title">测验成绩</h3>
      <div class="card small">
        <div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)"><span>vllm · A4 主链路</span><span class="green">3/3</span></div>
        <div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)"><span>harness · A1 全局地图</span><span class="amber">1/2</span></div>
        <div style="display:flex;justify-content:space-between;padding:6px 0"><span>langgraph · A3 模块职责</span><span class="muted">未测</span></div>
      </div>
    </section>
  </div>`;
}

/* ---------- 对比 ---------- */
function setCompare(a, b){ go(`#/compare?a=${a}&b=${b}`); }
function renderCompare(q){
  const a = R[q.get("a")] || R["vllm-project/vllm"];
  const b = R[q.get("b")] || R["sgl-project/sglang"];
  const da = detailOf(a), db = detailOf(b);
  const rows = [
    ["★ Stars", a.stars, b.stars, v=>fmt(v)],
    ["7 日增长", a.d7, b.d7, v=>"+ "+fmt(v)],
    ["30 日增长", a.d30, b.d30, v=>"+ "+fmt(v)],
    ["健康度", a.health, b.health],
    ["可学习性", a.learn, b.learn],
    ["可信度 C", a.conf, b.conf, v=>v.toFixed(2)],
    ["公开 issue", a.issues, b.issues, v=>fmt(v)],
  ];
  const runRank = {A:4,B:3,C:2,D:1};
  return `
  <h1 style="font-size:26px">项目对比</h1>
  <p class="muted small">并排看关键指标与定位差异；选择写入 URL，可直接分享。绿色为更优。</p>
  <div class="toolbar">
    <select onchange="setCompare(this.value, '${b.slug}')">${REPOS.map(r=>`<option value="${r.slug}" ${r.slug===a.slug?"selected":""}>${r.slug}</option>`).join("")}</select>
    <span class="muted">vs</span>
    <select onchange="setCompare('${a.slug}', this.value)">${REPOS.map(r=>`<option value="${r.slug}" ${r.slug===b.slug?"selected":""}>${r.slug}</option>`).join("")}</select>
    <button class="btn ghost sm" onclick="setCompare('${b.slug}','${a.slug}')">⇄ 交换</button>
  </div>
  <div class="grid g2">
    <div class="card"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b class="mono">${esc(a.slug)}</b> ${tierBadge(a.tier)} ${runBadge(a.run)}</div>
      <div class="muted small" style="margin-top:4px">${esc(a.desc)}</div>
      ${radarSvg(da.learnDims, LEARN_DIMS.map(x=>x.k), 230)}
      <div class="small faint">运行 ${a.run} · 性能/定位：${esc((da.learnDims[2]>=80?"结构清晰、扩展点明确":"结构一般") )}</div>
    </div>
    <div class="card"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b class="mono">${esc(b.slug)}</b> ${tierBadge(b.tier)} ${runBadge(b.run)}</div>
      <div class="muted small" style="margin-top:4px">${esc(b.desc)}</div>
      ${radarSvg(db.learnDims, LEARN_DIMS.map(x=>x.k), 230)}
      <div class="small faint">运行 ${b.run}</div>
    </div>
  </div>
  <div class="card" style="padding:4px 6px;margin-top:14px">
    <table class="data"><thead><tr><th>指标</th><th class="num">${esc(a.name)}</th><th class="num">${esc(b.name)}</th><th>更优</th></tr></thead><tbody>
      ${rows.map(([label, va, vb, f])=>{
        const fmtv = f || (v=>typeof v==="number"?v.toFixed(0):v);
        const better = va===vb?0:(va>vb?1:-1);
        return `<tr><td class="small">${label}</td><td class="num ${better===1?"green":""}">${fmtv(va)}</td><td class="num ${better===-1?"green":""}">${fmtv(vb)}</td><td class="small ${better===0?"faint":"muted"}">${better===0?"持平":better===1?esc(a.name):esc(b.name)}</td></tr>`;
      }).join("")}
      <tr><td class="small">可运行度</td><td class="num ${runRank[a.run]>runRank[b.run]?"green":""}">${a.run}</td><td class="num ${runRank[b.run]>runRank[a.run]?"green":""}">${b.run}</td><td class="small muted">${runRank[a.run]===runRank[b.run]?"持平":runRank[a.run]>runRank[b.run]?esc(a.name):esc(b.name)}</td></tr>
    </tbody></table>
  </div>
  <div class="callout"><b>选型提示</b>：两者定位差异在「${esc(a.lang)} / ${esc(b.lang)}」与调度模型（可并排打开深读页「架构 · 数据流」对比）。对比只给事实，不替用户做商业决策。</div>`;
}

/* ---------- 方法论 ---------- */
function renderMethodology(){
  return `
  <h1 style="font-size:26px">指标口径</h1>
  <p class="muted small">每个数字都能被复算；“没有数据”显示 —，绝不显示 0 或编造。</p>

  <h3 class="section-title">榜单公式</h3>
  <div class="card" style="padding:4px 6px"><table class="data"><thead><tr><th>榜单</th><th>公式 / 规则</th></tr></thead><tbody>
    <tr><td><b>Trending</b>（今日/本周）</td><td class="mono small">0.5×growth_percentile + 0.2×commit_activity + 0.15×release_activity + 0.15×community_activity</td></tr>
    <tr><td><b>Fastest Growing</b></td><td class="small">30 天 rank_score_growth；star ≥ 500，排除 C&lt;0.5</td></tr>
    <tr><td><b>Most Used</b></td><td class="small">usage_score（被依赖 + 下载量 + 生态引用，≥2 个代理指标）</td></tr>
    <tr><td><b>New &amp; Noteworthy</b></td><td class="small">0.4×growth + 0.3×learnability + 0.3×health；创建 ≤ 180 天</td></tr>
    <tr><td><b>Most Active</b></td><td class="small">commit + PR + issue + release 的 90 天加权</td></tr>
  </tbody></table></div>
  <div class="callout warn"><b>增长率为何要收缩？</b>直接用百分比会让小仓库霸榜：v2 用收缩增长率（对低基数降权），并对 star 单日增幅 &gt; P99×5 标记疑似刷星，可信度 C&lt;0.4 不进主榜。</div>

  <h3 class="section-title">健康度（8 维 · 100 分）</h3>
  <div class="card" style="padding:4px 6px"><table class="data"><thead><tr><th>维度</th><th>指标</th><th>权重</th></tr></thead><tbody>
    ${HEALTH_DIMS.map(x=>`<tr><td>${x.k}</td><td class="small muted">${healthDesc(x.k)}</td><td class="num">${x.w}%</td></tr>`).join("")}
  </tbody></table></div>

  <h3 class="section-title">可学习性（7 维 · 100 分）</h3>
  <div class="card" style="padding:4px 6px"><table class="data"><thead><tr><th>维度</th><th>权重</th><th>主要信号</th></tr></thead><tbody>
    ${LEARN_DIMS.map(x=>`<tr><td>${x.k}</td><td class="num">${x.w}%</td><td class="small muted">${learnDesc(x.k)}</td></tr>`).join("")}
  </tbody></table></div>

  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h3>可运行度</h3>
      ${Object.entries({A:"一键/三步内跑起来，HTTP 探活 + 截图验证",B:"可跑，但需手动配置（密钥/外部服务/种子数据）",C:"静态可识别，未验证或部分步骤失败",D:"识别失败 / 依赖私有服务、GPU、特殊硬件"}).map(([k,v])=>`<div class="small" style="padding:5px 0;border-bottom:1px solid var(--line)"><b class="teal">${k}</b> — ${v}</div>`).join("")}
    </div>
    <div class="card"><h3>置信度 C</h3>
      <div class="small muted">manifest 0.95–1.0 → lockfile 0.9 → 配置文件名 0.8 → 依赖传递 0.6 → 代码模式 0.5 → LLM 推断 ≤0.4（UI 标「推测」）。</div>
      <div class="small" style="margin-top:8px"><span class="badge ok">C≥0.8 进主榜</span> <span class="badge info">0.6–0.8 降权</span> <span class="badge warn">&lt;0.4 不进榜</span></div>
    </div>
  </div>

  <h3 class="section-title">数据来源与新鲜度</h3>
  <div class="card" style="padding:4px 6px"><table class="data"><thead><tr><th>数据</th><th>来源</th><th>频率</th></tr></thead><tbody>
    <tr><td>仓库元数据</td><td class="small">GitHub REST（ETag）</td><td class="small">6h / 24h</td></tr>
    <tr><td>star 历史</td><td class="small">stargazers/history（30 周/页）</td><td class="small">每日</td></tr>
    <tr><td>release / commit</td><td class="small">REST + GraphQL</td><td class="small">15 min / 1h</td></tr>
    <tr><td>依赖 / 安全</td><td class="small">ecosyste.ms · OSV · GH Advisory</td><td class="small">每日</td></tr>
    <tr><td>AI 摘要 / 翻译</td><td class="small">DeepSeek flash / pro</td><td class="small">事件 + Tier 分档</td></tr>
  </tbody></table></div>
  <div class="callout"><b>免责</b>：指标用于学习与研究参考，不构成投资或选型建议；安全公告「未检出」不等于「无漏洞」。</div>`;
}
const healthDesc = k => ({活跃度:"近 90 天 commit 周数占比",维护响应:"issue 首次响应中位时长",合并效率:"PR 合并中位时长",发布节奏:"近 12 月 release 数",贡献者健康:"bus factor（1 − Top1 占比）",积压:"stale issue 占比",安全:"已知漏洞/公告数",社区:"讨论/issue 参与人数"})[k];
const learnDesc = k => ({文档:"README 分节 / docs 规模 / 链接有效性",测试:"测试密度 / CI 真跑 / Scorecard",结构:"入口唯一性 / 循环依赖 / God file",贡献友好:"CONTRIBUTING / devcontainer / 模板",活跃度:"近 90 天 commit / release（倒 U 型）","Agent 友好":"AGENTS.md / skills / 一键测试","规模适配":"LOC 5k–80k 最优；超大给 Slice 分"})[k];

/* ---------- 采集看板 ---------- */
function replayDLQ(id){ toast(`已重放 #${id}（示例）— 将写入 replayed_run_id 并重入队列`); }
function renderAdmin(){
  const okAvg = (TASKS.reduce((s,t)=>s+t.ok,0)/TASKS.length).toFixed(1);
  const quota = [42,38,35,30,28,26,31,45,58,64,71,77,83,88,92,90,86,79,73,66,58,52,47,44];
  return `
  <h1 style="font-size:26px">采集可观测看板</h1>
  <p class="muted small">数据可靠性的公开账本：每个任务的成功率、下次刷新、积压与死信；失败 100% 可重放。</p>
  <div class="grid g4" style="margin:16px 0">
    <div class="stat"><div class="label">任务成功率 · 24h</div><div class="value ${okAvg>=99?"green":"amber"}">${okAvg}%</div><div class="sub">红线 &lt; 99% 告警</div></div>
    <div class="stat"><div class="label">死信队列</div><div class="value">${DLQ.length}</div><div class="sub">可重放 · 保留原始 payload</div></div>
    <div class="stat"><div class="label">配额水位</div><div class="value">73%</div><div class="bar" style="margin-top:6px"><i style="width:73%"></i></div><div class="sub">12,480 / 30,000 req</div></div>
    <div class="stat"><div class="label">release → 详情页 P95</div><div class="value green">6.2 min</div><div class="sub">通知投递 8.9 min</div></div>
  </div>

  <h3 class="section-title" style="margin-top:6px">14 个采集任务<span class="hint">BullMQ repeatable + 事件驱动 · ETag 304 不计配额</span></h3>
  <div class="card" style="padding:4px 6px"><table class="data"><thead><tr><th>任务</th><th>调度</th><th>最近 / 下次</th><th class="num">成功率 24h</th><th class="num">积压</th><th>状态</th></tr></thead><tbody>
    ${TASKS.map(t=>`<tr>
      <td class="mono small">${t.name}</td><td class="small muted">${esc(t.cron)}</td>
      <td class="small muted">${t.last} / ${t.next}</td>
      <td class="num ${t.ok>=99?"green":"amber"}">${t.ok}%</td>
      <td class="num">${t.backlog||"—"}</td>
      <td>${t.ok>=99?`<span class="badge ok tiny">正常</span>`:`<span class="badge warn tiny">观察</span>`}</td>
    </tr>`).join("")}
  </tbody></table></div>

  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h3>配额水位 · 24h</h3>
      <svg viewBox="0 0 420 130" style="width:100%;height:130px">
        ${quota.map((v,i)=>`<rect x="${10+i*16.8}" y="${110-v}" width="11" height="${v}" rx="2" fill="${v>85?"var(--amber)":v>70?"var(--signal)":"color-mix(in srgb, var(--signal) 45%, transparent)"}"/>`).join("")}
        <text x="10" y="126" fill="var(--faint)" font-size="9">00:00</text><text x="380" y="126" fill="var(--faint)" font-size="9">23:00</text>
        <text x="10" y="12" fill="var(--faint)" font-size="9">100%</text>
      </svg>
      <div class="tiny faint">超过 85% 自动降级只跑 P0/P1；remaining &lt; 20% 熔断按需 AI 任务。</div>
    </div>
    <div class="card"><h3>死信队列（DLQ）</h3>
      ${DLQ.map(x=>`<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)">
        <span class="badge err tiny">${esc(x.err)}</span>
        <div style="flex:1;min-width:0"><div class="small mono">#${x.id} ${esc(x.task)}</div><div class="tiny muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.msg)}</div></div>
        <button class="btn ghost sm" onclick="replayDLQ(${x.id})">重放</button>
      </div>`).join("")}
      <div class="tiny faint" style="margin-top:8px">重放写入 replayed_run_id，可追踪；同类错误 Top 5 会进入告警。</div>
    </div>
  </div>

  <h3 class="section-title">端到端新鲜度</h3>
  <div class="card" style="padding:4px 6px"><table class="data"><thead><tr><th>链路</th><th>P50</th><th>P95</th><th>目标</th><th>状态</th></tr></thead><tbody>
    <tr><td>release 入库 → 详情页可见</td><td class="small">2.1 min</td><td class="small">6.2 min</td><td class="small">&lt; 15 min</td><td><span class="badge ok tiny">达标</span></td></tr>
    <tr><td>release 入库 → 通知投递</td><td class="small">3.4 min</td><td class="small">8.9 min</td><td class="small">&lt; 15 min</td><td><span class="badge ok tiny">达标</span></td></tr>
    <tr><td>star 变更 → 榜单重算</td><td class="small">26 min</td><td class="small">58 min</td><td class="small">&lt; 60 min</td><td><span class="badge ok tiny">达标</span></td></tr>
    <tr><td>advisory 发布 → 页内可见</td><td class="small">1.2 h</td><td class="small">3.1 h</td><td class="small">&lt; 24 h</td><td><span class="badge ok tiny">达标</span></td></tr>
  </tbody></table></div>`;
}

/* ---------- Skill · MCP ---------- */
function renderSkills(){
  return `
  <h1 style="font-size:26px">Skill · MCP 目录</h1>
  <p class="muted small">可安装到本地 Agent 的技能与服务；安装前看安全评级（静态审计 + 行为复核）。</p>
  <div class="grid g2" style="margin-top:16px">
    ${SKILLS.map(s=>`<div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <b>${esc(s.n)}</b>${s.rate==="high"?`<span class="badge ok tiny">评级 高</span>`:s.rate==="medium"?`<span class="badge info tiny">评级 中</span>`:`<span class="badge warn tiny">评级 谨慎</span>`}
      </div>
      <div class="muted small" style="margin:4px 0 8px">${esc(s.desc)} · ★ ${s.stars}</div>
      <div class="cmd"><code>${esc(s.cmd)}</code><button class="copy" onclick="copy(this.parentElement.firstElementChild.textContent)">复制</button></div>
    </div>`).join("")}
  </div>
  <div class="callout" style="margin-top:14px"><b>安全评级口径</b>：高 = 静态审计 + 无脚本执行；中 = 需人工复核权限；谨慎 = 含下载/安装脚本，建议隔离环境运行。</div>`;
}

/* ================= 搜索 / 启动 ================= */
function updateSearch(){
  const drop = $("#searchDrop"); if (drop && !drop.hidden) renderSearchHits();
}
function renderSearchHits(){
  const inp = $("#globalSearch"), drop = $("#searchDrop");
  const v = inp.value.trim().toLowerCase();
  if (!v) { drop.hidden = true; return; }
  const hits = REPOS.filter(r => (r.slug + " " + r.desc + " " + r.topics.join(" ") + " " + r.lang + " " + r.cats.join(" ")).toLowerCase().includes(v)).slice(0, 6);
  drop.innerHTML = hits.length
    ? hits.map(r => `<div class="sr-item" onmousedown="go('#/repo/${r.slug}');document.getElementById('searchDrop').hidden=true">
        <div style="min-width:0"><div class="mono">${esc(r.slug)}</div><div class="m" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.desc)}</div></div>
        <span class="badge ghost tiny">★ ${fmt(r.stars)}</span></div>`).join("")
    : `<div class="sr-item"><span class="m">没有匹配项（试试 vllm、agent、mcp）</span></div>`;
  drop.hidden = false;
}
function initSearch(){
  const inp = $("#globalSearch"), drop = $("#searchDrop");
  if (!inp) return;
  inp.addEventListener("input", renderSearchHits);
  inp.addEventListener("focus", renderSearchHits);
  inp.addEventListener("keydown", e => {
    if (e.key === "Escape") { drop.hidden = true; inp.blur(); }
    if (e.key === "Enter") {
      const v = inp.value.trim().toLowerCase();
      if (!v) return;
      const hit = REPOS.find(r => (r.slug + " " + r.desc + " " + r.topics.join(" ")).toLowerCase().includes(v));
      drop.hidden = true;
      if (hit) go("#/repo/" + hit.slug); else toast("没有找到匹配仓库");
    }
  });
  document.addEventListener("click", e => { const box = $("#searchBox"); if (box && !box.contains(e.target)) drop.hidden = true; });
}

/* ================= 视觉方向切换 ================= */
function applyTheme(t){
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.content = t === "paper" ? "light" : "dark";
  $$("#themeSwitch button").forEach(b => b.classList.toggle("on", b.dataset.theme === t));
}
function setTheme(t){ store.set("theme", t); applyTheme(t); toast("视觉方向：" + ({ teal: "A 深空青", graphite: "B 石墨紫", paper: "C 纸白蓝" }[t] || t)); }
applyTheme(store.get("theme", "paper"));

initSearch();
window.addEventListener("hashchange", route);
route();
