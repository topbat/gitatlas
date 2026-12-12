"""核心时序图（--type sequence，docs/DIAGRAMS.md §1 P0 图 5）。

框架指纹法（全部确定性，无 LLM）：
1. 识别起点：
   - 入口文件（文件词根 main/app/cli/index/server/...，见 fingerprints.is_entry_file）；
   - 路由文件（FastAPI/Flask 装饰器 @app.get、Express app.get/post —— fingerprints），
     路由文件即使不是入口词根也作为 api 层起点。
2. 沿文件级 import 图（build_file_import_edges，BFS 最短路径树）扩展主链路；
3. 终点（terminal）：infra 层文件（db/adapters 系目录或文件名），或含外部 HTTP
   调用点（httpx/requests/aiohttp、fetch/axios）的文件 —— 后者注入合成参与者
   ext:network（kind=external, layer=external）。
4. 步骤：链路上的每条边是一条 step，序号写入边上的可选 seq 字段。seq 仅 Python
   侧使用（ir.ts 的 IrEdgeSchema 是普通 zod object，未知键在 TS 侧被剥离），TS
   消费侧经输出顶层的 steps: [{from, to, label, seq, file, line}] 传递。
5. 完整性：某起点可达集合内找不到任何终点（infra / 外部调用）时，在
   metrics.warnings 标注「链路不完整：止于 <layer>（<file>）」。

边类型映射：进入 api 层（源自 entry/路由持有者）→ http；进入含 SQL 指纹的
infra 文件 → sql；进入 ext:network → http；其余 → call。
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .adapters import EXT_TO_LANG
from .build import FileEdge, build_file_import_edges, file_node_confidence
from .fingerprints import (
    CallSite,
    RouteSite,
    find_calls,
    find_py_routes,
    find_ts_routes,
    is_entry_file,
)
from .ir import IrEdge, IrNode, build_ir
from .layers import LAYER_ORDER, classify_file_layer
from .metrics import fan_in_out
from .scan import ScanResult, scan_files

CONF_EXPLICIT = 0.9
CONF_HEURISTIC = 0.6

EXT_ID = "ext:network"
EXT_LABEL = "外部 HTTP 服务"


@dataclass
class _Fingerprints:
    """按文件聚合的框架指纹（posix rel -> sites）。"""

    routes: dict[str, list[RouteSite]]
    http_calls: dict[str, list[CallSite]]
    sql_calls: dict[str, list[CallSite]]


def _read_source(root: Path, rel: str) -> str:
    try:
        return (root / rel).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _collect_fingerprints(root: Path, scan: ScanResult) -> _Fingerprints:
    routes: dict[str, list[RouteSite]] = {}
    http_calls: dict[str, list[CallSite]] = {}
    sql_calls: dict[str, list[CallSite]] = {}
    for uid in sorted(scan.units):
        rel = scan.units[uid].path
        lang = EXT_TO_LANG.get(Path(rel).suffix.lower())
        if lang is None:
            continue
        source = _read_source(root, rel)
        if lang == "python":
            rs = find_py_routes(rel, source)
        else:
            rs = find_ts_routes(rel, source)
        if rs:
            routes[rel] = rs
        for call in find_calls(rel, source, lang):
            if call.kind == "http":
                http_calls.setdefault(rel, []).append(call)
            else:
                sql_calls.setdefault(rel, []).append(call)
    return _Fingerprints(routes=routes, http_calls=http_calls, sql_calls=sql_calls)


def build_sequence_ir(
    root: Path, repo_id: int, commit_sha: str
) -> tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any]]:
    scan = scan_files(root)
    fedges = build_file_import_edges(root, scan)
    fp = _collect_fingerprints(root, scan)

    def rel_of(uid: str) -> str:
        return uid[len("file:") :]

    def layer_of(uid: str) -> str:
        return classify_file_layer(rel_of(uid), has_routes=rel_of(uid) in fp.routes)

    def is_terminal(uid: str) -> bool:
        return layer_of(uid) == "infra" or rel_of(uid) in fp.http_calls

    adj: dict[str, list[FileEdge]] = {}
    for e in fedges:
        adj.setdefault(e.src, []).append(e)
    for lst in adj.values():
        lst.sort(key=lambda e: (e.dst, e.evidence.get("line", 0)))

    starts = sorted(
        (
            uid
            for uid in scan.units
            if is_entry_file(scan.units[uid].path) or scan.units[uid].path in fp.routes
        ),
        key=lambda u: (LAYER_ORDER.get(layer_of(u), 9), u),
    )

    steps: list[dict[str, Any]] = []
    edges: list[IrEdge] = []
    seen_pairs: set[tuple[str, str]] = set()
    participants: dict[str, str] = {}  # uid -> layer
    warnings: list[str] = []

    def step_type(src: str, dst: str) -> str:
        if dst == EXT_ID:
            return "http"
        ls, ld = layer_of(src), layer_of(dst)
        if ld == "infra" and rel_of(dst) in fp.sql_calls:
            return "sql"
        if ld == "api" and ls in ("entry", "api"):
            return "http"
        return "call"

    def step_label(src: str, etype: str) -> str:
        rel = rel_of(src)
        if etype == "http" and fp.routes.get(rel):
            site = fp.routes[rel][0]
            return f"{site.method} {site.path}".strip()
        return {"http": "HTTP", "sql": "sql"}.get(etype, "call")

    for start in starts:
        participants.setdefault(start, layer_of(start))
        visited = {start}
        parent: dict[str, FileEdge] = {}
        order: list[str] = []  # BFS 访问序（步骤 seq 依据，确定性）
        queue: deque[str] = deque([start])
        while queue:
            cur = queue.popleft()
            order.append(cur)
            if is_terminal(cur):
                continue
            for e in adj.get(cur, []):
                if e.dst not in visited:
                    visited.add(e.dst)
                    parent[e.dst] = e
                    queue.append(e.dst)
        if not any(is_terminal(v) for v in visited):
            deepest = max(visited, key=lambda v: (LAYER_ORDER.get(layer_of(v), 9), v))
            warnings.append(f"链路不完整：止于 {layer_of(deepest)}（{rel_of(deepest)}）")
        for uid in order:
            if uid == start:
                continue
            e = parent[uid]
            if (e.src, e.dst) in seen_pairs:
                continue
            seen_pairs.add((e.src, e.dst))
            etype = step_type(e.src, e.dst)
            seq = len(steps) + 1
            edges.append(
                IrEdge(
                    src=e.src,
                    dst=e.dst,
                    type=etype,
                    evidence=dict(e.evidence),
                    confidence=e.confidence,
                    origin="static",
                    seq=seq,
                )
            )
            steps.append(
                {
                    "from": e.src,
                    "to": e.dst,
                    "label": step_label(e.src, etype),
                    "seq": seq,
                    "file": e.evidence["file"],
                    "line": int(e.evidence.get("line", 0)),
                }
            )
            participants.setdefault(e.src, layer_of(e.src))
            participants.setdefault(e.dst, layer_of(e.dst))

    # 外部调用点 -> 合成 external 参与者（仅当调用点已在链路上）
    ext_used = False
    for uid in sorted(participants):
        calls = fp.http_calls.get(rel_of(uid))
        if not calls:
            continue
        ext_used = True
        site = calls[0]
        seq = len(steps) + 1
        edges.append(
            IrEdge(
                src=uid,
                dst=EXT_ID,
                type="http",
                evidence={"file": rel_of(uid), "line": site.line},
                confidence=CONF_HEURISTIC,  # 指纹启发式
                origin="static",
                seq=seq,
            )
        )
        steps.append(
            {
                "from": uid,
                "to": EXT_ID,
                "label": f"{site.detail}（外部调用）",
                "seq": seq,
                "file": rel_of(uid),
                "line": site.line,
            }
        )

    nodes: list[IrNode] = []
    for uid in sorted(participants, key=lambda u: (LAYER_ORDER.get(participants[u], 9), u)):
        rel = rel_of(uid)
        nodes.append(
            IrNode(
                id=uid,
                kind="file",
                layer=participants[uid],
                label=Path(rel).name,
                path=rel,
                confidence=file_node_confidence(rel),
            )
        )
    if ext_used:
        nodes.append(
            IrNode(
                id=EXT_ID,
                kind="external",
                layer="external",
                label=EXT_LABEL,
                confidence=CONF_HEURISTIC,
            )
        )

    ir = build_ir(
        repo_id=repo_id,
        commit_sha=commit_sha,
        diagram_type="sequence",
        nodes=nodes,
        edges=edges,
        groups=[],
    )
    fan_in, fan_out = fan_in_out([n.id for n in nodes], [(e.src, e.dst) for e in edges])
    metrics = {
        "fan_in": fan_in,
        "fan_out": fan_out,
        "steps": len(steps),
        "warnings": warnings,
    }
    return ir, steps, metrics
