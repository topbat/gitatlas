"use client";

/**
 * 图视图页 /repo/[owner]/[repo]/diagrams/[type]：
 * 从 /v1/repos/:id/diagrams/:type 取 ir + layout，用 React Flow 渲染（见 DiagramFlow）。
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { DiagramFlow } from "@/components/DiagramFlow";
import { DemoBadge, SkeletonBlock } from "@/components/ui";
import { useApi } from "@/lib/api";
import { demoDiagramRow, demoRepoBySlug } from "@/lib/demo-data";

export default function DiagramPage() {
  const params = useParams() as { owner: string; repo: string; type: string };
  const fullName = `${params.owner}/${params.repo}`;

  const repoQ = useApi(`/v1/repos/${params.owner}/${params.repo}`, demoRepoBySlug(fullName));
  const repo = repoQ.data;
  const diagramQ = useApi(`/v1/repos/${repo.id}/diagrams/${params.type}`, demoDiagramRow(params.type));
  const d = diagramQ.data;

  return (
    <div className="container container-wide">
      <div className="crumbs">
        <Link href={`/repo/${fullName}`}>← 返回 {fullName}</Link>
      </div>

      <div className="page-head">
        <h1 className="page-h1">
          <span className="mono">{params.type}</span> 图视图
          {!diagramQ.live && <span style={{ marginLeft: 12 }}><DemoBadge /></span>}
        </h1>
        <p className="page-sub">
          节点 {d.ir.nodes.length} · 边 {d.ir.edges.length} · commit{" "}
          <span className="mono">{d.commitSha.slice(0, 7)}</span> ·{" "}
          {d.layout ? "使用 API layout 坐标" : "无 layout，网格兜底坐标"}
        </p>
      </div>

      <DiagramFlow ir={d.ir} layout={d.layout} fullName={fullName} commitSha={d.commitSha} />
    </div>
  );
}
