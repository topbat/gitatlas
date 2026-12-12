"""目录树 IR（diagram_type="tree"，DIAGRAMS §1 图 9「目录树 + 职责标注」的确定性骨架）。

- 节点：仓库根 + 每个非忽略目录；label=目录名（一句话职责占位 Phase 3 由 LLM 填充，
  本阶段不调 LLM）；kind=module；layer 用同一启发式；group=父目录节点 id（表达树形包含）。
- 边：无（IR 边类型枚举里没有"包含"语义，树形用 group=parentId 编码）。
- 职责标注（label 重写）留给 Phase 3 的 LlmDiagramContribution.nodeLabels。
"""

from __future__ import annotations

from pathlib import Path

from .ir import IrNode, build_ir
from .layers import classify_layer
from .scan import _walk

CONF_DIR = 0.9  # 目录存在性是确定性事实


def build_tree_ir(root: Path, repo_id: int, commit_sha: str) -> tuple[dict, dict]:
    dirs: list[str] = []
    for dirpath, _files in _walk(root):
        rel = dirpath.relative_to(root).as_posix()
        dirs.append("" if rel == "." else rel)
    dirs.sort()

    nodes: list[IrNode] = []
    id_of: dict[str, str] = {}
    for rel in dirs:
        nid = "dir:" + (rel if rel else "(root)")
        id_of[rel] = nid
        label = rel.rsplit("/", 1)[-1] if rel else root.name
        parent_rel = rel.rsplit("/", 1)[0] if "/" in rel else ""
        nodes.append(
            IrNode(
                id=nid,
                kind="module",
                layer=classify_layer(rel) if rel else "svc",
                label=label,
                path=rel or None,
                group=id_of.get(parent_rel) if rel else None,
                confidence=CONF_DIR,
            )
        )

    ir = build_ir(
        repo_id=repo_id,
        commit_sha=commit_sha,
        diagram_type="tree",
        nodes=nodes,
        edges=[],
        groups=[],
    )
    metrics = {
        "circles": [],
        "pagerank": {},
        "fan_in": {},
        "fan_out": {},
        "note": "tree diagram: containment encoded via node.group=parent id; no dependency edges",
    }
    return ir, metrics
