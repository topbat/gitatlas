"""图 diff（--diff ir1 ir2，docs/DIAGRAMS.md §1 图 11「架构演进图」数据源）。

两份 IR 的节点/边集合差，全确定性：

- 节点：id 相同 -> 未变化（不报告）。removed 与 added 之间按「内容签名」
  一对一匹配 rename -> moved：签名 = sha256(kind + layer + label)，与 path 无关
  —— 文件移动/目录重命名后 label 与分层不变即命中（path 变化由 id 体现）。
  多候选时按 id 字典序取最小，一对一消耗，确定性优先于覆盖率。
- 边：key = (src, dst, type)，比较前把 ir1 端点经 moved 映射重定向到 ir2 坐标系
  ——随节点迁移的边不会误报为 added+removed。报告值保持各自 IR 的原始端点。
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from typing import Any


def _signature(node: dict[str, Any]) -> str:
    """节点内容签名：与 path/id 无关（kind+layer+label 的 sha256）。"""
    payload = "\x00".join(
        (str(node.get("kind", "")), str(node.get("layer", "")), str(node.get("label", "")))
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _compact_node(node: dict[str, Any]) -> dict[str, Any]:
    out = {
        "id": node.get("id"),
        "kind": node.get("kind"),
        "layer": node.get("layer"),
        "label": node.get("label"),
    }
    if node.get("path") is not None:
        out["path"] = node.get("path")
    return out


def _compact_edge(edge: dict[str, Any]) -> dict[str, Any]:
    return {
        "src": edge.get("src"),
        "dst": edge.get("dst"),
        "type": edge.get("type", "import"),
    }


def diff_ir(ir1: dict[str, Any], ir2: dict[str, Any]) -> dict[str, Any]:
    nodes1 = {n["id"]: n for n in ir1.get("nodes", []) if isinstance(n, dict) and n.get("id")}
    nodes2 = {n["id"]: n for n in ir2.get("nodes", []) if isinstance(n, dict) and n.get("id")}

    added_ids = sorted(set(nodes2) - set(nodes1))
    removed_ids = sorted(set(nodes1) - set(nodes2))

    # rename -> moved：removed 与 added 按内容签名一对一配对（字典序，确定性）
    sig_to_added: dict[str, list[str]] = defaultdict(list)
    for aid in added_ids:
        sig_to_added[_signature(nodes2[aid])].append(aid)
    moved_map: dict[str, str] = {}
    moved_pairs: list[dict[str, str]] = []
    for rid in removed_ids:
        candidates = sig_to_added.get(_signature(nodes1[rid]))
        if candidates:
            target = candidates.pop(0)  # 已按 id 排序加入 -> 字典序最小
            moved_map[rid] = target
            moved_pairs.append({"from": rid, "to": target})
    moved_pairs.sort(key=lambda p: (p["from"], p["to"]))

    final_added = sorted(set(added_ids) - set(moved_map.values()))
    final_removed = sorted(set(removed_ids) - set(moved_map.keys()))

    def edge_keys(ir: dict[str, Any], *, remap: bool) -> dict[tuple[str, str, str], dict[str, Any]]:
        out: dict[tuple[str, str, str], dict[str, Any]] = {}
        for e in ir.get("edges", []):
            if not (isinstance(e, dict) and e.get("src") and e.get("dst")):
                continue
            src, dst = e["src"], e["dst"]
            if remap:
                src, dst = moved_map.get(src, src), moved_map.get(dst, dst)
            out[(src, dst, str(e.get("type", "import")))] = e
        return out

    keys1 = edge_keys(ir1, remap=True)  # ir1 坐标 -> ir2 坐标（经 moved 映射）
    keys2 = edge_keys(ir2, remap=False)
    added_edges = [_compact_edge(keys2[k]) for k in sorted(set(keys2) - set(keys1))]
    removed_edges = [_compact_edge(keys1[k]) for k in sorted(set(keys1) - set(keys2))]

    return {
        "added_nodes": [_compact_node(nodes2[i]) for i in final_added],
        "removed_nodes": [_compact_node(nodes1[i]) for i in final_removed],
        "added_edges": added_edges,
        "removed_edges": removed_edges,
        "moved": moved_pairs,
    }
