"use client";

/**
 * 图视图页 /repo/[owner]/[repo]/diagrams/[type]：
 * 从 /v1/repos/:id/diagrams/:type 取 ir + layout，用 React Flow 渲染（见 DiagramFlow）。
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { Brand } from "@/components/Brand";
import { DiagramFlow } from "@/components/DiagramFlow";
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
      <Brand subtitle={`${fullName} · ${params.type}`} />
      <div className="crumbs">
        <Link href={`/repo/${fullName}`}>← 返回 {fullName}</Link>
      </div>

      <DiagramFlow ir={d.ir} layout={d.layout} fullName={fullName} commitSha={d.commitSha} />

      <p className="meta" style={{ marginTop: 10 }}>
        <span className="mono">GET /v1/repos/{repo.id}/diagrams/{params.type}</span> · commit{" "}
        <span className="mono">{d.commitSha.slice(0, 7)}</span> · 节点 {d.ir.nodes.length} · 边{" "}
        {d.ir.edges.length} · {d.layout ? "使用 API layout 坐标" : "无 layout，网格兜底坐标"}{" "}
        {!diagramQ.live && <span className="badge badge-demo">演示数据</span>}
      </p>
    </div>
  );
}
