/**
 * 深读页 7 Tab 的读服务（M2.1）。
 *
 * 契约在 packages/shared/src/dossier.ts（TabEnvelope<T> / TabDataMap），本文件只做
 * 「真实表 → Tab 数据」的搬运，不发明字段、不用 0 / 空字符串冒充缺失数据：
 *   - 没有行 → 对应字段为 null（页面显示「—」）
 *   - 主信息块全有 → state=ready；部分 → partial（notes 写清缺什么）；全无 → empty + data=null
 *   - asOf 取该 Tab 里最新的一条数据时间；一条都没有就用请求时间并在 notes 注明
 */
import type { Db } from "@gitatlas/db";
import {
  repos,
  analysisArtifacts,
  repoScores,
  diagramIr,
  deepDiveReports,
  deepDiveChapters,
  runbooks,
  runbookVerifications,
  releases,
  releaseSummaries,
  repoEvents,
  repoDeps,
  dependentsCount,
  packageMetrics,
  contributors,
  repoAdvisories,
  advisories,
  docBlocks,
  translations,
} from "@gitatlas/db";
import { and, asc, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import type {
  TabEnvelope,
  TabState,
  TabDataMap,
  DeepDiveTab,
  ScoreView,
  ScoreDimView,
  OverviewData,
  Positioning,
  TechStackItem,
  ArchData,
  ArchFlowStep,
  ArchModule,
  ChapterSummary,
  DiagramView,
  RunData,
  RunStep,
  RunVerify,
  TimelineData,
  TimelineEvent,
  TimelineRelease,
  EcoAdvisory,
  EcoData,
  EcoDep,
  DocsData,
  DocBlockView,
  LearnData,
  KeyFile,
  QuizQuestion,
} from "@gitatlas/shared";

/* ------------------------------ 小工具 ------------------------------ */

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const asStr = (v: unknown): string | null =>
  typeof v === "string" && v.trim().length > 0 ? v : null;

const asNum = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

const asStrArr = (v: unknown): string[] =>
  asArr(v).filter((x): x is string => typeof x === "string" && x.length > 0);

const asBool = (v: unknown): boolean => v === true;

/** 取 JSON 里的数组：裸数组或 { items } / { key } 两种历史写法都接受 */
const pickList = (payload: unknown, key: string): unknown[] => {
  if (Array.isArray(payload)) return payload;
  if (isObj(payload)) return asArr(payload[key]);
  return [];
};

const iso = (v: Date | string | null | undefined): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** 维度中文名：键来自 repo_scores.dims（seed / 采集两边同 key） */
const DIM_LABELS: Record<string, string> = {
  activity: "活跃度",
  response: "维护响应",
  merge: "合并效率",
  release: "发布节奏",
  busFactor: "贡献者健康",
  backlog: "积压",
  security: "安全",
  community: "社区",
  docs: "文档",
  tests: "测试",
  structure: "结构",
  contrib: "贡献指南",
  churn: "变更噪音",
  agentReady: "Agent 就绪",
  sizeFit: "规模适配",
};

type RepoCtx = { repoId: number; fullName: string; headSha: string | null };

type TabResult<T> = {
  state: TabState;
  notes: string[];
  data: T | null;
  asOf: Date | null;
};

type ScoreRow = {
  kind: "health" | "learn";
  commitSha: string;
  dims: unknown;
  weights: unknown;
  overall: number | null;
  coveredWeight: number;
  cohort: string | null;
  cohortPercentile: number | null;
  version: number;
  computedAt: Date;
};

function toScoreView(row: ScoreRow): ScoreView {
  const dims = isObj(row.dims) ? row.dims : {};
  const weights = isObj(row.weights) ? row.weights : {};
  const keys: string[] = [];
  for (const key of [...Object.keys(dims), ...Object.keys(weights)]) {
    if (!keys.includes(key)) keys.push(key);
  }
  const dimViews: ScoreDimView[] = keys.map((key) => ({
    key,
    label: DIM_LABELS[key] ?? key,
    value: asNum(dims[key]),
    weight: asNum(weights[key]) ?? 0,
  }));
  return {
    overall: row.overall,
    dims: dimViews,
    coveredWeight: row.coveredWeight,
    cohort: row.cohort,
    cohortPercentile: row.cohortPercentile,
    commitSha: row.commitSha,
    computedAt: iso(row.computedAt) ?? new Date().toISOString(),
    version: row.version,
  };
}

type ArtifactKind = "summary" | "positioning" | "tech_stack" | "modules" | "flow" | "key_files";

/** 最新一版某 kind 的产物（version 优先，其次落库时间） */
async function latestArtifact(db: Db, repoId: number, kinds: ArtifactKind[]) {
  const rows = await db
    .select()
    .from(analysisArtifacts)
    .where(and(eq(analysisArtifacts.repoId, repoId), inArray(analysisArtifacts.kind, kinds)))
    .orderBy(desc(analysisArtifacts.version), desc(analysisArtifacts.createdAt));
  const byKind = new Map<string, (typeof rows)[number]>();
  for (const row of rows) if (!byKind.has(row.kind)) byKind.set(row.kind, row);
  return byKind;
}

/* ------------------------------ overview ------------------------------ */

async function loadOverview(db: Db, ctx: RepoCtx): Promise<TabResult<OverviewData>> {
  const notes: string[] = [];
  const artifacts = await latestArtifact(db, ctx.repoId, ["summary", "positioning", "tech_stack"]);

  const summaryRow = artifacts.get("summary");
  const summaryPayload = isObj(summaryRow?.payload) ? summaryRow.payload : null;
  const summaryText = asStr(summaryPayload?.text) ?? asStr(summaryPayload?.summary);
  const summary = summaryRow && summaryText
    ? {
        text: summaryText,
        model: asStr(summaryPayload?.model) ?? "unknown",
        sourceCommit: summaryRow.commitSha,
        generatedAt: iso(summaryRow.createdAt) ?? new Date().toISOString(),
      }
    : null;
  if (!summary) notes.push("AI 摘要未生成（analysis_artifacts.kind=summary 无行）");

  const positionRow = artifacts.get("positioning");
  const p = isObj(positionRow?.payload) ? positionRow.payload : null;
  const positioning: Positioning | null =
    p && asStr(p.what)
      ? { what: asStr(p.what)!, fit: asStrArr(p.fit), notFit: asStrArr(p.notFit) }
      : null;
  if (!positioning) notes.push("定位（what/fit/notFit）未生成");
  else if (asStrArr(p?.fit).length === 0) notes.push("定位缺少 fit 条目（适合谁）");

  const techRow = artifacts.get("tech_stack");
  const techStack: TechStackItem[] = pickList(techRow?.payload, "items")
    .map((item) => {
      if (!isObj(item)) return null;
      const name = asStr(item.name);
      if (!name) return null;
      const kindRaw = asStr(item.kind) ?? "other";
      const kind = (["language", "framework", "build", "runtime", "other"] as const).includes(
        kindRaw as "other",
      )
        ? (kindRaw as TechStackItem["kind"])
        : "other";
      return { name, kind, confidence: asNum(item.confidence) ?? 0.5 };
    })
    .filter((x): x is TechStackItem => x !== null);
  if (techStack.length === 0) notes.push("技术栈未识别");

  const scoreRows = await db
    .select({
      kind: repoScores.kind,
      commitSha: repoScores.commitSha,
      dims: repoScores.dims,
      weights: repoScores.weights,
      overall: repoScores.overall,
      coveredWeight: repoScores.coveredWeight,
      cohort: repoScores.cohort,
      cohortPercentile: repoScores.cohortPercentile,
      version: repoScores.version,
      computedAt: repoScores.computedAt,
    })
    .from(repoScores)
    .where(eq(repoScores.repoId, ctx.repoId))
    .orderBy(desc(repoScores.version), desc(repoScores.computedAt));

  const scoreOf = (kind: "health" | "learn") => scoreRows.find((s) => s.kind === kind) ?? null;
  const healthRow = scoreOf("health");
  const learnRow = scoreOf("learn");
  if (!healthRow) notes.push("健康度评分未计算（repo_scores.kind=health 无行）");
  if (!learnRow) notes.push("可学习性评分未计算（repo_scores.kind=learn 无行）");

  const data: OverviewData = {
    summary,
    positioning,
    techStack,
    health: healthRow ? toScoreView(healthRow) : null,
    learn: learnRow ? toScoreView(learnRow) : null,
  };

  const blocks = [summary, positioning, techStack.length > 0 ? techStack : null, healthRow, learnRow];
  const present = blocks.filter(Boolean).length;
  const state: TabState = present === blocks.length ? "ready" : present === 0 ? "empty" : "partial";

  const times = [summaryRow?.createdAt, positionRow?.createdAt, techRow?.createdAt, healthRow?.computedAt, learnRow?.computedAt]
    .filter((v): v is Date => v instanceof Date);
  const asOf = times.length > 0 ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;

  return { state, notes, data: state === "empty" ? null : data, asOf };
}

/* ------------------------------ arch ------------------------------ */

async function loadArch(db: Db, ctx: RepoCtx): Promise<TabResult<ArchData>> {
  const notes: string[] = [];
  const allDiagrams = await db
    .select()
    .from(diagramIr)
    .where(eq(diagramIr.repoId, ctx.repoId))
    .orderBy(desc(diagramIr.createdAt));

  const latestSha = allDiagrams[0]?.commitSha ?? null;
  const atLatest = latestSha ? allDiagrams.filter((d) => d.commitSha === latestSha) : [];
  const diagrams: DiagramView[] = atLatest.map((d) => ({
    type: d.diagramType,
    commitSha: d.commitSha,
    ir: d.ir,
    steps: d.steps ?? null,
    layout: d.layout ?? null,
    svgKey: d.svgKey,
  }));
  if (diagrams.length === 0) notes.push("图 IR 未生成（diagram_ir 无行）");

  const artifacts = await latestArtifact(db, ctx.repoId, ["modules", "flow"]);

  const modules: ArchModule[] = pickList(artifacts.get("modules")?.payload, "modules")
    .map((m) => {
      if (!isObj(m)) return null;
      const name = asStr(m.name);
      const path = asStr(m.path);
      if (!name || !path) return null;
      return {
        name,
        path,
        responsibility: asStr(m.responsibility) ?? "",
        files: asNum(m.files) ?? 0,
        loc: asNum(m.loc),
        deps: asStrArr(m.deps),
        entry: asBool(m.entry),
      };
    })
    .filter((x): x is ArchModule => x !== null);
  if (modules.length === 0) notes.push("模块划分未生成（analysis_artifacts.kind=modules）");

  const flowRaw = artifacts.get("flow");
  const flowSteps: ArchFlowStep[] = pickList(flowRaw?.payload, "steps")
    .map((s, i) => {
      if (!isObj(s)) return null;
      const from = asStr(s.from);
      const to = asStr(s.to);
      if (!from || !to) return null;
      return {
        order: asNum(s.order) ?? i + 1,
        from,
        to,
        label: asStr(s.label) ?? "",
        evidence: asStr(s.evidence),
      };
    })
    .filter((x): x is ArchFlowStep => x !== null)
    .sort((a, b) => a.order - b.order);
  const flow = flowSteps.length > 0 ? flowSteps : null;
  if (!flow) notes.push("调用链（flow）未生成");

  const [report] = await db
    .select()
    .from(deepDiveReports)
    .where(eq(deepDiveReports.repoId, ctx.repoId))
    .orderBy(desc(deepDiveReports.createdAt))
    .limit(1);
  const chapterRows = report
    ? await db
        .select()
        .from(deepDiveChapters)
        .where(eq(deepDiveChapters.reportId, report.id))
        .orderBy(asc(deepDiveChapters.chapterId))
    : [];
  const chapters: ChapterSummary[] = chapterRows.map((row) => {
    const doc = isObj(row.doc) ? row.doc : null;
    const claims = asArr(doc?.claims).filter(isObj);
    const fact = claims.find((c) => c.factOrInference === "fact");
    return {
      id: row.chapterId,
      title: asStr(doc?.title) ?? row.chapterId,
      status: row.status,
      confidence: row.confidence,
      summary: fact ? asStr(fact.statement) : null,
    };
  });
  if (chapters.length === 0) notes.push("深读章节未生成（deep_dive_chapters 无行）");

  // 环检测（Tarjan SCC）目前只在 analyzer 内部使用，没有入库通道，按契约返回空数组并说明
  const cycles: string[][] = [];
  notes.push("循环依赖检测结果未入库，cycles 暂为空数组（analyzer 仅在 IR 内标注）");

  const data: ArchData = { diagrams, modules, cycles, flow, chapters };
  const mainBlocks = [diagrams.length > 0, modules.length > 0, flow !== null];
  const present = mainBlocks.filter(Boolean).length;
  const state: TabState = present === mainBlocks.length ? "ready" : present === 0 ? "empty" : "partial";

  const times = [
    ...atLatest.map((d) => d.createdAt),
    artifacts.get("modules")?.createdAt,
    flowRaw?.createdAt,
    report?.createdAt,
  ].filter((v): v is Date => v instanceof Date);
  const asOf = times.length > 0 ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;

  return { state, notes, data: state === "empty" ? null : data, asOf };
}

/* ------------------------------ run ------------------------------ */

function toRunSteps(value: unknown): RunStep[] {
  return asArr(value)
    .map((s, i) => {
      if (!isObj(s)) return null;
      const title = asStr(s.title);
      if (!title) return null;
      return {
        order: asNum(s.order) ?? i + 1,
        title,
        cmd: asStr(s.cmd),
        note: asStr(s.note),
        evidence: asStr(s.evidence),
      };
    })
    .filter((x): x is RunStep => x !== null)
    .sort((a, b) => a.order - b.order);
}

async function loadRun(db: Db, ctx: RepoCtx): Promise<TabResult<RunData>> {
  const notes: string[] = [];
  const [runbook] = await db
    .select()
    .from(runbooks)
    .where(eq(runbooks.repoId, ctx.repoId))
    .orderBy(desc(runbooks.createdAt))
    .limit(1);

  if (!runbook) {
    return { state: "empty", notes: ["运行方案未生成（runbooks 无行）"], data: null, asOf: null };
  }

  const verifications = await db
    .select()
    .from(runbookVerifications)
    .where(eq(runbookVerifications.repoId, ctx.repoId))
    .orderBy(desc(runbookVerifications.verifiedAt));
  const sameCommit = verifications.find((v) => v.commitSha === runbook.commitSha) ?? null;
  const used = sameCommit ?? verifications[0] ?? null;
  if (!sameCommit && used) {
    notes.push(`沙箱验证记录属于 commit ${used.commitSha.slice(0, 8)}，与当前 runbook 不一致，评级按静态识别`);
  }
  if (!used) notes.push("未在沙箱中验证过，评级为静态识别结果（ratingBasis=static）");

  const steps = toRunSteps(runbook.steps);
  const env = asArr(runbook.env)
    .map((e) => {
      if (!isObj(e)) return null;
      const key = asStr(e.key);
      if (!key) return null;
      return { key, example: asStr(e.example), required: asBool(e.required), evidence: asStr(e.evidence) };
    })
    .filter((x): x is { key: string; example: string | null; required: boolean; evidence: string | null } => x !== null);

  const services = asArr(runbook.externalServices)
    .map((s) => {
      if (!isObj(s)) return null;
      const name = asStr(s.name);
      if (!name) return null;
      return { name, image: asStr(s.image), port: asStr(s.port), required: asBool(s.required) };
    })
    .filter((x): x is { name: string; image: string | null; port: string | null; required: boolean } => x !== null);

  const verify: RunVerify | null = runbook.verifyCmd || used
    ? {
        cmd: runbook.verifyCmd,
        status: used ? (used.grade === "A" || used.grade === "B" ? "pass" : "fail") : "unverified",
        verifiedAt: iso(used?.verifiedAt),
        result: used?.result ?? null,
      }
    : null;

  const data: RunData = {
    rating: runbook.rating,
    ratingBasis: sameCommit ? "verified" : "static",
    failReasons: asStrArr(runbook.failReasons),
    steps,
    env,
    services,
    verify,
    confidence: runbook.confidence,
  };

  if (steps.length === 0) notes.push("运行步骤为空");
  const state: TabState = steps.length === 0 ? "partial" : sameCommit ? "ready" : "partial";
  if (state === "partial" && steps.length > 0 && !sameCommit) {
    notes.push("运行步骤为静态识别：未在当前 commit 上跑通，按 C 级展示更诚实");
  }

  return {
    state,
    notes,
    data,
    asOf: new Date(Math.max(runbook.createdAt.getTime(), used?.verifiedAt.getTime() ?? 0)),
  };
}

/* ------------------------------ timeline ------------------------------ */

async function loadTimeline(db: Db, ctx: RepoCtx): Promise<TabResult<TimelineData>> {
  const notes: string[] = [];
  const releaseRows = await db
    .select()
    .from(releases)
    .where(eq(releases.repoId, ctx.repoId))
    .orderBy(desc(releases.publishedAt))
    .limit(20);

  const releaseIds = releaseRows.map((r) => r.id);
  const summaryRows = releaseIds.length
    ? await db
        .select()
        .from(releaseSummaries)
        .where(inArray(releaseSummaries.releaseId, releaseIds))
        .orderBy(desc(releaseSummaries.createdAt))
    : [];
  const summaryByRelease = new Map<number, (typeof summaryRows)[number]>();
  for (const s of summaryRows) if (!summaryByRelease.has(s.releaseId)) summaryByRelease.set(s.releaseId, s);

  const timelineReleases: TimelineRelease[] = releaseRows.map((r) => {
    const s = summaryByRelease.get(r.id);
    const breaking = isObj(s?.breakingDetails) ? s.breakingDetails : null;
    const perfRaw = Array.isArray(s?.perfNumbers) ? s.perfNumbers : r.perf;
    const perf = asArr(perfRaw)
      .map((p) => {
        if (!isObj(p)) return null;
        const area = asStr(p.area);
        const before = asStr(p.before);
        const after = asStr(p.after);
        if (!area || !before || !after) return null;
        return { area, before, after };
      })
      .filter((x): x is { area: string; before: string; after: string } => x !== null);
    return {
      tag: r.tag,
      publishedAt: iso(r.publishedAt) ?? new Date().toISOString(),
      breaking: r.breaking,
      summary: asStr(s?.summary1l) ?? asStr(r.summary),
      detail: asStr(r.detail),
      perf,
      migrationNote: asStr(breaking?.migrationNote) ?? r.migrationNote,
      summaryStatus: s?.status ?? null,
    };
  });
  if (timelineReleases.length === 0) notes.push("release 台账为空（releases 无行）");
  const missingSummaries = timelineReleases.filter((r) => r.summaryStatus === null).length;
  if (missingSummaries > 0) notes.push(`${missingSummaries} 个 release 还没有人话摘要（release_summaries 未生成）`);

  const eventRows = await db
    .select()
    .from(repoEvents)
    .where(eq(repoEvents.repoId, ctx.repoId))
    .orderBy(desc(repoEvents.occurredAt))
    .limit(50);
  const events: TimelineEvent[] = eventRows.map((e) => ({
    type: e.type,
    occurredAt: iso(e.occurredAt) ?? new Date().toISOString(),
    payload: isObj(e.payload) ? e.payload : {},
  }));
  if (events.length === 0) notes.push("事件流为空（repo_events 无行）：只能看到 release，看不到 star/公告事件");

  const data: TimelineData = { releases: timelineReleases, events };
  const state: TabState =
    timelineReleases.length > 0 && events.length > 0
      ? "ready"
      : timelineReleases.length === 0 && events.length === 0
        ? "empty"
        : "partial";

  const times = [
    ...releaseRows.map((r) => r.publishedAt),
    ...summaryRows.map((s) => s.createdAt),
    ...eventRows.map((e) => e.occurredAt),
  ].filter((v): v is Date => v instanceof Date);
  const asOf = times.length > 0 ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;

  return { state, notes, data: state === "empty" ? null : data, asOf };
}

/* ------------------------------ eco ------------------------------ */

async function loadEco(db: Db, ctx: RepoCtx): Promise<TabResult<EcoData>> {
  const notes: string[] = [];

  const depRows = await db
    .select()
    .from(repoDeps)
    .where(eq(repoDeps.repoId, ctx.repoId))
    .orderBy(asc(repoDeps.depKind), asc(repoDeps.name))
    .limit(300);

  const linked = await db
    .select({
      advisoryId: advisories.id,
      ecosystem: advisories.ecosystem,
      packageName: advisories.packageName,
      severity: advisories.severity,
      summary: advisories.summary,
      url: advisories.url,
      affectedRanges: advisories.affectedRanges,
      fixedVersions: advisories.fixedVersions,
      publishedAt: advisories.publishedAt,
      status: repoAdvisories.status,
      checkedAt: repoAdvisories.checkedAt,
    })
    .from(repoAdvisories)
    .innerJoin(advisories, eq(repoAdvisories.advisoryId, advisories.id))
    .where(eq(repoAdvisories.repoId, ctx.repoId));

  const advisoryByPackage = new Map<string, string>();
  for (const a of linked) {
    const key = `${a.ecosystem.toLowerCase()}:${a.packageName.toLowerCase()}`;
    if (!advisoryByPackage.has(key)) advisoryByPackage.set(key, a.advisoryId);
  }

  const deps: EcoDep[] = depRows.map((d) => ({
    ecosystem: d.ecosystem,
    name: d.name,
    versionReq: d.versionReq,
    kind: d.depKind,
    outdated: d.outdated,
    advisory:
      advisoryByPackage.get(`${d.ecosystem.toLowerCase()}:${d.name.toLowerCase()}`) ?? null,
  }));
  if (deps.length === 0) notes.push("依赖清单为空（repo_deps 无行）");

  const [dependentsRow] = await db
    .select()
    .from(dependentsCount)
    .where(eq(dependentsCount.repoId, ctx.repoId))
    .orderBy(desc(dependentsCount.fetchedAt))
    .limit(1);

  const packageRows = await db
    .select()
    .from(packageMetrics)
    .where(eq(packageMetrics.repoId, ctx.repoId))
    .orderBy(desc(packageMetrics.fetchedAt))
    .limit(1);
  const [packageRow] = packageRows;

  const ecoAdvisories: EcoAdvisory[] = linked.map((a) => ({
    id: a.advisoryId,
    severity: a.severity,
    summary: a.summary,
    url: a.url,
    affectedRange: asStrArr(a.affectedRanges).join(" || ") || null,
    fixedVersions: asStrArr(a.fixedVersions),
    status: a.status,
    publishedAt: iso(a.publishedAt),
  }));

  if (!dependentsRow) notes.push("被依赖数缺失：没有第三方源数据时保持 null（不显示 0）");
  if (!packageRow || packageRow.downloads30d === null) notes.push("包下载量缺失（package_metrics 无行）");

  const advisoriesCheckedAt = linked.reduce<string | null>((acc, a) => {
    const at = iso(a.checkedAt);
    if (!at) return acc;
    return !acc || at > acc ? at : acc;
  }, null);
  if (!advisoriesCheckedAt) notes.push("公告同步未执行（repo_advisories 无行），无法确认是否受影响");

  const data: EcoData = {
    deps,
    dependents: dependentsRow
      ? {
          count: dependentsRow.count,
          source: dependentsRow.source,
          licenseNote: dependentsRow.licenseNote,
          fetchedAt: iso(dependentsRow.fetchedAt) ?? new Date().toISOString(),
        }
      : null,
    downloads:
      packageRow && packageRow.downloads30d !== null
        ? {
            count30d: packageRow.downloads30d,
            ecosystem: packageRow.ecosystem,
            packageName: packageRow.packageName,
            source: packageRow.source,
            fetchedAt: iso(packageRow.fetchedAt) ?? new Date().toISOString(),
          }
        : null,
    advisories: ecoAdvisories,
    advisoriesCheckedAt,
  };

  const mainBlocks = [
    deps.length > 0,
    Boolean(dependentsRow),
    Boolean(packageRow) && packageRow.downloads30d !== null,
    advisoriesCheckedAt !== null,
  ];
  const present = mainBlocks.filter(Boolean).length;
  const state: TabState = present === mainBlocks.length ? "ready" : present === 0 ? "empty" : "partial";

  const times = [
    ...depRows.map((d) => d.parsedAt),
    dependentsRow?.fetchedAt,
    packageRow?.fetchedAt,
    ...linked.map((a) => a.checkedAt),
  ].filter((v): v is Date => v instanceof Date);
  const asOf = times.length > 0 ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;

  return { state, notes, data: state === "empty" ? null : data, asOf };
}

/* ------------------------------ docs ------------------------------ */

async function loadDocs(db: Db, ctx: RepoCtx): Promise<TabResult<DocsData>> {
  const notes: string[] = [];

  const paths = await db
    .selectDistinct({ path: docBlocks.path })
    .from(docBlocks)
    .where(and(eq(docBlocks.repoId, ctx.repoId), ilike(docBlocks.path, "%README%")));
  const readmePath = paths[0]?.path ?? null;

  if (!readmePath) {
    const fallback = await db
      .selectDistinct({ path: docBlocks.path })
      .from(docBlocks)
      .where(eq(docBlocks.repoId, ctx.repoId))
      .limit(1);
    const path = fallback[0]?.path ?? null;
    if (!path) {
      return {
        state: "empty",
        notes: ["文档块未切分（doc_blocks 无行）"],
        data: null,
        asOf: null,
      };
    }
    notes.push("未找到 README 路径，回退到最新切分的文档路径");
    return await loadDocBlocks(db, ctx, path, notes);
  }

  return await loadDocBlocks(db, ctx, readmePath, notes);
}

async function loadDocBlocks(
  db: Db,
  ctx: RepoCtx,
  path: string,
  notes: string[],
): Promise<TabResult<DocsData>> {
  const [latest] = await db
    .select({ commitSha: docBlocks.commitSha })
    .from(docBlocks)
    .where(and(eq(docBlocks.repoId, ctx.repoId), eq(docBlocks.path, path)))
    .orderBy(desc(docBlocks.id))
    .limit(1);
  if (!latest) {
    return { state: "empty", notes: [...notes, "该路径没有文档块"], data: null, asOf: null };
  }

  const blockRows = await db
    .select()
    .from(docBlocks)
    .where(and(eq(docBlocks.repoId, ctx.repoId), eq(docBlocks.path, path), eq(docBlocks.commitSha, latest.commitSha)))
    .orderBy(asc(docBlocks.blockIndex));

  const hashes = blockRows.map((b) => b.blockHash);
  const translationRows = hashes.length
    ? await db
        .select()
        .from(translations)
        .where(and(inArray(translations.blockHash, hashes), eq(translations.lang, "zh")))
    : [];
  const byHash = new Map(translationRows.map((t) => [t.blockHash, t]));

  const blocks: DocBlockView[] = blockRows.map((b) => {
    const t = byHash.get(b.blockHash);
    const translated = t && t.text.trim().length > 0 ? t.text : null;
    return {
      index: b.blockIndex,
      heading: b.heading,
      sourceText: b.sourceText,
      translated,
      translationStatus: translated ? (t!.status === "partial" ? "partial" : "ok") : "none",
    };
  });

  const translatedCount = blocks.filter((b) => b.translated !== null).length;
  const translatedRatio = translationRows.length > 0 && blocks.length > 0 ? translatedCount / blocks.length : null;

  if (translatedCount === 0) {
    notes.push("中文对照尚未生成：translations 没有该 commit 的译文，translated 一律 null；翻译任务运行后按 blockHash 补上");
  } else {
    notes.push(`中文对照 ${translatedCount}/${blocks.length} 块（按 blockHash 复用，原文变更只重翻变化的块）`);
  }
  notes.push(`按块切分（${blocks.length} 块），代码块不参与翻译，译文不对原文做任何改写`);

  const data: DocsData = {
    path,
    commitSha: latest.commitSha,
    blocks,
    translatedRatio,
    note: "原文按标题块切分；译文由翻译任务按 blockHash 增量生成，缺译文的块只显示原文，不做占位翻译。",
  };

  const state: TabState =
    blocks.length === 0 ? "empty" : translatedCount === blocks.length ? "ready" : "partial";

  return {
    state,
    notes,
    data: state === "empty" ? null : data,
    asOf: null,
  };
}

/* ------------------------------ learn ------------------------------ */

async function loadLearn(db: Db, ctx: RepoCtx): Promise<TabResult<LearnData>> {
  const notes: string[] = [];
  const artifacts = await latestArtifact(db, ctx.repoId, ["key_files"]);
  const keyFiles: KeyFile[] = pickList(artifacts.get("key_files")?.payload, "keyFiles")
    .map((f) => {
      if (!isObj(f)) return null;
      const path = asStr(f.path);
      if (!path) return null;
      const roleRaw = asStr(f.role) ?? "core";
      const role = (["entry", "core", "config", "test", "doc"] as const).includes(
        roleRaw as "core",
      )
        ? (roleRaw as KeyFile["role"])
        : "core";
      return {
        path,
        role,
        reason: asStr(f.reason),
        pagerank: asNum(f.pagerank),
        order: asNum(f.order) ?? 0,
      };
    })
    .filter((x): x is KeyFile => x !== null)
    .sort((a, b) => a.order - b.order);
  if (keyFiles.length === 0) notes.push("关键文件未生成（analysis_artifacts.kind=key_files）");

  const [report] = await db
    .select()
    .from(deepDiveReports)
    .where(eq(deepDiveReports.repoId, ctx.repoId))
    .orderBy(desc(deepDiveReports.createdAt))
    .limit(1);
  const chapterRows = report
    ? await db
        .select()
        .from(deepDiveChapters)
        .where(eq(deepDiveChapters.reportId, report.id))
        .orderBy(asc(deepDiveChapters.chapterId))
    : [];

  const quiz: LearnData["quiz"] = [];
  for (const row of chapterRows) {
    const doc = isObj(row.doc) ? row.doc : null;
    const questions: QuizQuestion[] = asArr(doc?.quiz)
      .map((q) => {
        if (!isObj(q)) return null;
        const question = asStr(q.question);
        const options = asStrArr(q.options);
        const answer = asNum(q.answer);
        const evidence = asStrArr(q.answerEvidence)[0] ?? null;
        // 选项与正确答案下标缺一不可：只有题干的 quiz 无法作答，也不允许编造选项
        if (!question || options.length < 2 || answer === null || !evidence) return null;
        if (answer < 0 || answer >= options.length) return null;
        return { question, options, answer, evidence };
      })
      .filter((x): x is QuizQuestion => x !== null);
    if (questions.length > 0) quiz.push({ chapterId: row.chapterId, questions });
  }
  if (quiz.length === 0) notes.push("章节 quiz 未生成（deep_dive_chapters.doc.quiz 无可作答题目）");

  const data: LearnData = {
    keyFiles,
    readingOrder: keyFiles.map((f) => f.path),
    quiz,
  };

  const state: TabState =
    keyFiles.length > 0 && quiz.length > 0 ? "ready" : keyFiles.length > 0 || quiz.length > 0 ? "partial" : "empty";

  const times = [artifacts.get("key_files")?.createdAt, report?.createdAt].filter(
    (v): v is Date => v instanceof Date,
  );
  const asOf = times.length > 0 ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;

  return { state, notes, data: state === "empty" ? null : data, asOf };
}

/* ------------------------------ 对外入口 ------------------------------ */

export async function findRepoId(db: Db, repoFullName: string): Promise<number | null> {
  const [row] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(eq(repos.fullName, repoFullName))
    .limit(1);
  return row?.id ?? null;
}

/**
 * 读一个 Tab。仓库不存在返回 null（路由层转 404）。
 * asOf 取该 Tab 数据里最新时间；没有时间戳说明库里确实没数据，用请求时间并留 note。
 */
export async function getTab<T extends DeepDiveTab>(
  db: Db,
  repoFullName: string,
  tab: T,
): Promise<TabEnvelope<TabDataMap[T]> | null> {
  const [repo] = await db
    .select({ id: repos.id, fullName: repos.fullName, headSha: repos.headSha })
    .from(repos)
    .where(eq(repos.fullName, repoFullName))
    .limit(1);
  if (!repo) return null;

  const ctx: RepoCtx = { repoId: repo.id, fullName: repo.fullName, headSha: repo.headSha };

  let result: TabResult<TabDataMap[T]>;
  switch (tab) {
    case "overview":
      result = (await loadOverview(db, ctx)) as TabResult<TabDataMap[T]>;
      break;
    case "arch":
      result = (await loadArch(db, ctx)) as TabResult<TabDataMap[T]>;
      break;
    case "run":
      result = (await loadRun(db, ctx)) as TabResult<TabDataMap[T]>;
      break;
    case "timeline":
      result = (await loadTimeline(db, ctx)) as TabResult<TabDataMap[T]>;
      break;
    case "eco":
      result = (await loadEco(db, ctx)) as TabResult<TabDataMap[T]>;
      break;
    case "docs":
      result = (await loadDocs(db, ctx)) as TabResult<TabDataMap[T]>;
      break;
    default:
      result = (await loadLearn(db, ctx)) as TabResult<TabDataMap[T]>;
      break;
  }

  const notes = [...result.notes];
  if (!result.asOf) notes.push("该 Tab 没有可用的数据时间戳，asOf 取请求时间（不代表数据新鲜度）");

  return {
    tab,
    asOf: (result.asOf ?? new Date()).toISOString(),
    state: result.state,
    notes,
    data: result.state === "empty" ? null : result.data,
  };
}

/** 仓库详情增量字段：贡献者数 / 被依赖与下载量 / 运行难度评级 */
export async function getRepoExtras(db: Db, repoId: number): Promise<{
  contributorsCount: number | null;
  usage: { dependents: number | null; downloads: number | null } | null;
  runbookRating: "A" | "B" | "C" | "D" | null;
}> {
  const [contributorRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(contributors)
    .where(eq(contributors.repoId, repoId));
  const contributorsCount = contributorRow?.n && contributorRow.n > 0 ? contributorRow.n : null;

  const [dependentsRow] = await db
    .select({ count: dependentsCount.count })
    .from(dependentsCount)
    .where(eq(dependentsCount.repoId, repoId))
    .orderBy(desc(dependentsCount.fetchedAt))
    .limit(1);

  const [packageRow] = await db
    .select({ downloads30d: packageMetrics.downloads30d })
    .from(packageMetrics)
    .where(eq(packageMetrics.repoId, repoId))
    .orderBy(desc(packageMetrics.fetchedAt))
    .limit(1);

  const dependents = dependentsRow?.count ?? null;
  const downloads = packageRow?.downloads30d ?? null;

  const [runbookRow] = await db
    .select({ rating: runbooks.rating })
    .from(runbooks)
    .where(eq(runbooks.repoId, repoId))
    .orderBy(desc(runbooks.createdAt))
    .limit(1);

  return {
    contributorsCount,
    usage: dependents === null && downloads === null ? null : { dependents, downloads },
    runbookRating: runbookRow?.rating ?? null,
  };
}
