"""组件图（--type component，docs/DIAGRAMS.md §1 P0 图 3）。

模块内文件级视图：--module <path> 限定目录（缺省全仓库），--depth N 限制
递归层级（1=仅模块根目录下的文件，0=不限）。

- 节点 = 源文件（kind="file"，id="file:<posix rel>"，layer 沿用启发式
  classify_file_layer）；
- 边 = 文件间 import（与模块依赖图同一套提取器/解析器，仅解析单元=文件，
  见 build.build_file_import_edges）；
- confidence 口径不变：显式 import 0.9 / 启发（regex 降级、名字匹配、动态
  import）0.6；所有边 origin="static"（D15，无 LLM）；
- metrics 含文件级 fan_in / fan_out（另附 pagerank 与 circles，口径同模块图）。
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .build import build_file_import_edges, file_node_confidence
from .ir import IrEdge, IrGroup, IrNode, build_ir
from .layers import classify_file_layer
from .metrics import compute_metrics
from .scan import ScanResult, scan_files

CONF_EXPLICIT = 0.9


def _normalize_module(module: str | None) -> str:
    """模块路径规约：posix、去首尾斜杠与 ./ 前缀；"." / "" -> 全仓库。"""
    if not module:
        return ""
    mod = module.replace("\\", "/").strip("/")
    while mod.startswith("./"):
        mod = mod[2:]
    return "" if mod in ("", ".") else mod


def _scope_files(scan: ScanResult, module: str, depth: int) -> list[str]:
    """按模块目录与递归层级筛文件（深度：文件相对模块根的目录层数 <= depth-1）。"""
    files = sorted(scan.file_to_unit)
    if module:
        prefix = module + "/"
        files = [f for f in files if f.startswith(prefix)]
        if depth > 0:
            files = [f for f in files if f[len(prefix) :].count("/") <= depth - 1]
    elif depth > 0:
        files = [f for f in files if f.count("/") <= depth - 1]
    return files


def _group_of(rel: str, module: str) -> tuple[str, str, str]:
    """返回 (group_id, label, evidence_glob)：模块内按相对首段分组；根散文件归 root。"""
    rest = rel[len(module) + 1 :] if module and rel.startswith(module + "/") else rel
    if "/" not in rest:
        return "g:root", "(root)", "*"
    top = rest.split("/", 1)[0]
    pattern = f"{module}/{top}/*" if module else f"{top}/*"
    return f"g:{top}", top, pattern


def build_component_ir(
    root: Path,
    repo_id: int,
    commit_sha: str,
    module: str | None = None,
    depth: int = 0,
) -> tuple[dict[str, Any], dict[str, Any]]:
    scan = scan_files(root)
    mod = _normalize_module(module)
    kept = {f"file:{rel}" for rel in _scope_files(scan, mod, max(0, depth))}
    edges = [
        e
        for e in build_file_import_edges(root, scan)
        if e.src in kept and e.dst in kept
    ]

    node_ids = sorted(kept)
    rank = compute_metrics(node_ids, [(e.src, e.dst) for e in edges])

    groups_index: dict[str, IrGroup] = {}
    nodes: list[IrNode] = []
    for uid in node_ids:
        rel = uid[len("file:") :]
        gid, glabel, pattern = _group_of(rel, mod)
        if gid not in groups_index:
            groups_index[gid] = IrGroup(
                id=gid, label=glabel, confidence=CONF_EXPLICIT, evidence=[pattern]
            )
        nodes.append(
            IrNode(
                id=uid,
                kind="file",
                layer=classify_file_layer(rel),
                label=Path(rel).name,
                path=rel,
                group=gid,
                pagerank=round(rank["pagerank"].get(uid, 0.0), 8),
                confidence=file_node_confidence(rel),
            )
        )
    groups = [groups_index[g] for g in sorted(groups_index)]

    ir = build_ir(
        repo_id=repo_id,
        commit_sha=commit_sha,
        diagram_type="component",
        nodes=nodes,
        edges=[
            IrEdge(
                src=e.src,
                dst=e.dst,
                type="import",
                evidence=dict(e.evidence),
                confidence=e.confidence,
                origin="static",
            )
            for e in edges
        ],
        groups=groups,
    )
    metrics = {
        "circles": rank["circles"],
        "pagerank": {k: round(v, 8) for k, v in rank["pagerank"].items()},
        "fan_in": rank["fan_in"],
        "fan_out": rank["fan_out"],
        "module": mod or "(repo)",
        "depth": depth,
    }
    return ir, metrics
