/**
 * 文档 Tab 服务端外壳：先判定三态可用性（译文是否存在），再把纯展示交给客户端组件。
 */
import type { DocsData, TabEnvelope } from "@gitatlas/shared";

import { docsModeAvailability } from "@/lib/dossier";

import { DocsView } from "./docs-view";

export function DocsTab({ env }: { env: TabEnvelope<unknown> }) {
  const docs = (env.data ?? null) as DocsData | null;

  if (!docs) {
    return (
      <section className="card">
        <div className="card-head">
          <h2>README 文档</h2>
          <div className="card-extra">
            <span className="badge badge-plain">未生成</span>
          </div>
        </div>
        <p className="faint small" style={{ margin: 0 }}>
          该仓库还没有解析后的 README 文档块。
        </p>
      </section>
    );
  }

  return <DocsView docs={docs} availability={docsModeAvailability(docs)} />;
}
