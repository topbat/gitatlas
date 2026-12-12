"""统一图 IR（与 packages/shared/src/ir.ts 的 zod schema 逐字段对齐）。

铁律（docs/DIAGRAMS.md §2 硬规则 1 / ARCHITECTURE.md §0.1 D15）：
edges.origin 仅允许 static/derived —— 本分析器只产 static（确定性静态解析），
LLM 禁止连线，LLM 在 Phase 3 只允许补 groups / label / edge label。

本文件同时提供 zod schema 的 Python 等价校验（validate_ir），用于渲染前兜底。

关于 IrEdge.seq（可选字段，时序图专用）：
- ir.ts 的 IrEdgeSchema 是普通 zod object（非 .strict()），未知键在 TS 侧 .parse()
  时被剥离，因此 TS 契约无需改动；
- seq 仅 Python 侧使用（步骤序号、排序），TS 消费时序步骤走输出顶层的
  steps: [{from, to, label, seq, file, line}]（与 IR 同级的顶层键）。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

IR_VERSION = "ir/v1"

NODE_KINDS = (
    "module",
    "file",
    "class",
    "fn",
    "service",
    "db",
    "queue",
    "external",
    "tool",
)
LAYERS = ("entry", "api", "svc", "domain", "infra", "external")
EDGE_TYPES = (
    "import",
    "call",
    "inherit",
    "http",
    "sql",
    "mq",
    "config",
    "tool_call",
)
EDGE_ORIGINS = ("static", "derived")


@dataclass
class IrNode:
    id: str
    kind: str
    layer: str
    label: str
    path: str | None = None
    line: int | None = None
    group: str | None = None
    pagerank: float | None = None
    confidence: float = 0.8
    summary_ref: str | None = None

    def to_dict(self) -> dict[str, Any]:
        d: dict[str, Any] = {
            "id": self.id,
            "kind": self.kind,
            "layer": self.layer,
            "label": self.label,
            "confidence": self.confidence,
        }
        if self.path is not None:
            d["path"] = self.path
        if self.line is not None:
            d["line"] = self.line
        if self.group is not None:
            d["group"] = self.group
        if self.pagerank is not None:
            d["pagerank"] = self.pagerank
        if self.summary_ref is not None:
            d["summaryRef"] = self.summary_ref
        return d


@dataclass
class IrEdge:
    src: str
    dst: str
    type: str
    evidence: dict[str, Any] | None = None
    confidence: float = 0.8
    origin: str = "static"
    # 时序图步骤序号（可选）。仅 Python 侧使用；ir.ts (zod 非严格 object) 会剥离
    # 未知键，TS 消费侧经输出顶层 steps 传递（见文件头注释）。
    seq: int | None = None

    def to_dict(self) -> dict[str, Any]:
        d: dict[str, Any] = {
            "src": self.src,
            "dst": self.dst,
            "type": self.type,
            "confidence": self.confidence,
            "origin": self.origin,
        }
        if self.evidence is not None:
            d["evidence"] = self.evidence
        if self.seq is not None:
            d["seq"] = self.seq
        return d


@dataclass
class IrGroup:
    id: str
    label: str
    confidence: float = 0.7
    evidence: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "label": self.label,
            "confidence": self.confidence,
            "evidence": list(self.evidence),
        }


def build_ir(
    *,
    repo_id: int,
    commit_sha: str,
    diagram_type: str,
    nodes: list[IrNode],
    edges: list[IrEdge],
    groups: list[IrGroup] | None = None,
) -> dict[str, Any]:
    return {
        "version": IR_VERSION,
        "repoId": repo_id,
        "commitSha": commit_sha,
        "diagramType": diagram_type,
        "nodes": [n.to_dict() for n in nodes],
        "edges": [e.to_dict() for e in edges],
        "groups": [g.to_dict() for g in (groups or [])],
    }


def validate_ir(ir: dict[str, Any]) -> list[str]:
    """ir.ts (zod) 的 Python 等价断言。返回错误列表，空列表 = 通过。"""
    errors: list[str] = []

    if ir.get("version") != IR_VERSION:
        errors.append(f"version must be {IR_VERSION!r}, got {ir.get('version')!r}")
    if not isinstance(ir.get("repoId"), int) or isinstance(ir.get("repoId"), bool):
        errors.append("repoId must be int")
    sha = ir.get("commitSha")
    if not isinstance(sha, str) or len(sha) < 7:
        errors.append("commitSha must be a string of length >= 7")
    if not isinstance(ir.get("diagramType"), str) or not ir.get("diagramType"):
        errors.append("diagramType must be a non-empty string")

    nodes = ir.get("nodes")
    edges = ir.get("edges")
    if not isinstance(nodes, list):
        errors.append("nodes must be an array")
        nodes = []
    if not isinstance(edges, list):
        errors.append("edges must be an array")
        edges = []

    node_ids: set[str] = set()
    for n in nodes:
        nid = n.get("id")
        if not isinstance(nid, str) or not nid:
            errors.append(f"node id must be non-empty string: {n!r}")
            continue
        node_ids.add(nid)
        if n.get("kind") not in NODE_KINDS:
            errors.append(f"node {nid}: invalid kind {n.get('kind')!r}")
        if n.get("layer") not in LAYERS:
            errors.append(f"node {nid}: invalid layer {n.get('layer')!r}")
        if not isinstance(n.get("label"), str):
            errors.append(f"node {nid}: label must be string")
        line = n.get("line")
        if line is not None and (not isinstance(line, int) or line < 0):
            errors.append(f"node {nid}: line must be non-negative int")
        pr = n.get("pagerank")
        if pr is not None and not isinstance(pr, (int, float)):
            errors.append(f"node {nid}: pagerank must be number")
        conf = n.get("confidence", 0.8)
        if not isinstance(conf, (int, float)) or not 0 <= conf <= 1:
            errors.append(f"node {nid}: confidence must be within [0,1]")

    pair_keys: set[tuple[str, str]] = set()
    for e in edges:
        src, dst = e.get("src"), e.get("dst")
        for role, v in (("src", src), ("dst", dst)):
            if not isinstance(v, str) or not v:
                errors.append(f"edge {role} must be non-empty string: {e!r}")
        if isinstance(src, str) and isinstance(dst, str):
            pair_keys.add((src, dst))
            if src not in node_ids:
                errors.append(f"edge references unknown src node {src!r}")
            if dst not in node_ids:
                errors.append(f"edge references unknown dst node {dst!r}")
        if e.get("type") not in EDGE_TYPES:
            errors.append(f"edge {src}->{dst}: invalid type {e.get('type')!r}")
        if e.get("origin") not in EDGE_ORIGINS:
            errors.append(
                f"edge {src}->{dst}: origin must be static/derived, got {e.get('origin')!r}"
            )
        conf = e.get("confidence", 0.8)
        if not isinstance(conf, (int, float)) or not 0 <= conf <= 1:
            errors.append(f"edge {src}->{dst}: confidence must be within [0,1]")
        seq = e.get("seq")
        if seq is not None and (
            not isinstance(seq, int) or isinstance(seq, bool) or seq < 0
        ):
            errors.append(f"edge {src}->{dst}: seq must be non-negative int")
        ev = e.get("evidence")
        if ev is not None:
            if not isinstance(ev, dict) or not isinstance(ev.get("file"), str):
                errors.append(f"edge {src}->{dst}: evidence.file must be string")
            else:
                ev_line = ev.get("line")
                if ev_line is not None and (
                    not isinstance(ev_line, int) or ev_line < 0
                ):
                    errors.append(f"edge {src}->{dst}: evidence.line must be non-negative int")

    for g in ir.get("groups", []):
        gid = g.get("id")
        if not isinstance(gid, str) or not gid:
            errors.append(f"group id must be non-empty string: {g!r}")
        if not isinstance(g.get("label"), str):
            errors.append(f"group {gid}: label must be string")
        conf = g.get("confidence", 0.7)
        if not isinstance(conf, (int, float)) or not 0 <= conf <= 1:
            errors.append(f"group {gid}: confidence must be within [0,1]")
        for ev in g.get("evidence", []):
            # 与 ir.ts validateDiagramContribution 同口径：节点 id 或 glob
            if ev not in node_ids and "*" not in ev:
                errors.append(f"group {gid}: evidence {ev!r} is not a node id or glob")

    return errors
