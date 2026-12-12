"""模块依赖图 IR 构建（核心交付）：扫描 → import 解析 → IR 节点/边 → 指标。

置信度口径（确定性，无 LLM；所有边 origin="static"，D15）：
- 显式 import 且经真实语法解析（py ast / tree-sitter）：0.9
- 降级正则启发式适配器：0.6
- 动态 import（JS import() 等）：0.6
- 解析含名字启发（Go 无 go.mod 后缀匹配 / Ruby 顶层 require）：0.6
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .adapters import EXT_TO_LANG, STATUS, get_extractor
from .adapters.base import PythonImport, RawImport
from .aliases import load_resolve_context
from .ir import IrEdge, IrGroup, IrNode, build_ir
from .layers import classify_layer, has_entry_file
from .metrics import compute_metrics
from .resolve import (
    read_go_module,
    resolve_python,
    resolve_raw,
)
from .scan import ModuleUnit, ScanResult, scan_modules

CONF_EXPLICIT = 0.9
CONF_HEURISTIC = 0.6


def _edge_confidence(imp_conf: float, extractor_mode: str, heuristic: bool) -> float:
    conf = imp_conf
    if extractor_mode == "regex":
        conf = min(conf, CONF_HEURISTIC)
    if heuristic:
        conf = min(conf, CONF_HEURISTIC)
    return round(conf, 2)


def _unit_node_confidence(unit: ModuleUnit) -> float:
    for lang in unit.langs:
        if STATUS.modes.get(lang, "regex") == "regex":
            return CONF_HEURISTIC
    return CONF_EXPLICIT


def _unit_group(unit: ModuleUnit) -> tuple[str, str, str]:
    """返回 (group_id, label, evidence_glob)：目录模块取首段路径；根散文件归 root 组。"""
    if unit.is_file_unit:
        d = unit.dir
        if d in ("", "."):
            return "g:root", "(root)", "*"
        top = d.split("/")[0]
    else:
        top = unit.path.split("/")[0]
    return f"g:{top}", top, f"{top}/*"


def collect_raw_imports(
    scan: ScanResult,
) -> list[tuple[str, str, object, float, str]]:
    """遍历所有源文件，返回 (file_rel, unit_id, import_obj, imp_confidence, extractor_mode)。"""
    records: list[tuple[str, str, object, float, str]] = []
    for uid in sorted(scan.units):
        unit = scan.units[uid]
        for file_rel in sorted(unit.files):
            ext = Path(file_rel).suffix.lower()
            lang = EXT_TO_LANG.get(ext)
            if lang is None:
                continue
            extractor = get_extractor(lang)
            abspath = scan.root / file_rel
            try:
                source = abspath.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            for imp in extractor.extract(file_rel, source):
                conf = imp.confidence  # py=0.9；raw：dynamic→0.6，显式→0.9
                records.append((file_rel, uid, imp, conf, extractor.mode))
    return records


def build_module_dep_ir(
    root: Path, repo_id: int, commit_sha: str
) -> tuple[dict, dict]:
    scan = scan_modules(root)
    go_module = read_go_module(root)
    resolve_ctx = load_resolve_context(root)
    records = collect_raw_imports(scan)

    # ---- 解析 import -> 边（去重，保留最高 confidence）----
    edge_map: dict[tuple[str, str], IrEdge] = {}
    for file_rel, uid, imp, imp_conf, mode in records:
        if isinstance(imp, PythonImport):
            dst_uid, heuristic = resolve_python(imp, file_rel, scan)
        elif isinstance(imp, RawImport):
            dst_uid, heuristic = resolve_raw(imp, file_rel, scan, go_module, resolve_ctx)
        else:  # pragma: no cover
            continue
        if dst_uid is None or dst_uid == uid:
            continue  # 外部依赖 / 模块内部引用不建边
        conf = _edge_confidence(imp_conf, mode, heuristic)
        key = (uid, dst_uid)
        ev = {"file": file_rel, "line": int(imp.line)}
        existing = edge_map.get(key)
        if existing is None:
            edge_map[key] = IrEdge(
                src=uid,
                dst=dst_uid,
                type="import",
                evidence=ev,
                confidence=conf,
                origin="static",
            )
        elif conf > existing.confidence:
            existing.confidence = conf
            existing.evidence = ev

    edges = sorted(edge_map.values(), key=lambda e: (e.src, e.dst))

    # ---- 节点 ----
    node_ids = sorted(scan.units)
    rank_map = compute_metrics(node_ids, [(e.src, e.dst) for e in edges])
    groups_index: dict[str, IrGroup] = {}
    nodes: list[IrNode] = []
    for uid in node_ids:
        unit = scan.units[uid]
        layer = classify_layer(unit.path)
        if layer == "svc" and has_entry_file(unit.files):
            layer = "entry"
        gid, glabel, pattern = _unit_group(unit)
        if gid not in groups_index:
            groups_index[gid] = IrGroup(
                id=gid, label=glabel, confidence=CONF_EXPLICIT, evidence=[pattern]
            )
        nodes.append(
            IrNode(
                id=uid,
                kind="module",
                layer=layer,
                label=unit.label,
                path=unit.path,
                group=gid,
                pagerank=round(rank_map["pagerank"].get(uid, 0.0), 8),
                confidence=_unit_node_confidence(unit),
            )
        )
    groups = [groups_index[g] for g in sorted(groups_index)]

    ir = build_ir(
        repo_id=repo_id,
        commit_sha=commit_sha,
        diagram_type="module_dep",
        nodes=nodes,
        edges=edges,
        groups=groups,
    )
    metrics = {
        "circles": rank_map["circles"],
        "pagerank": {k: round(v, 8) for k, v in rank_map["pagerank"].items()},
        "fan_in": rank_map["fan_in"],
        "fan_out": rank_map["fan_out"],
    }
    return ir, metrics


# ---------------------------------------------------------------------------
# 文件级 import 边（组件图 / 时序图共用）
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class FileEdge:
    """文件级 import 边（解析单元=文件，confidence 口径与模块级一致）。"""

    src: str  # file:<posix rel>
    dst: str
    confidence: float
    evidence: dict[str, Any]  # {"file": rel, "line": n}


def file_node_confidence(rel: str) -> float:
    """文件节点 confidence：所在语言的适配器为 regex 启发式则 0.6，否则 0.9。"""
    lang = EXT_TO_LANG.get(Path(rel).suffix.lower())
    if lang and STATUS.modes.get(lang, "regex") == "regex":
        return CONF_HEURISTIC
    return CONF_EXPLICIT


def build_file_import_edges(root: Path, scan: ScanResult) -> list[FileEdge]:
    """文件级 import 边：与模块依赖图同源（collect_raw_imports + resolve_*），
    仅解析单元不同（scan_files 的文件单元）。去重保留最高 confidence。"""
    go_module = read_go_module(root)
    resolve_ctx = load_resolve_context(root)
    edge_map: dict[tuple[str, str], FileEdge] = {}
    for file_rel, _uid, imp, imp_conf, mode in collect_raw_imports(scan):
        if isinstance(imp, PythonImport):
            dst, heuristic = resolve_python(imp, file_rel, scan)
        elif isinstance(imp, RawImport):
            dst, heuristic = resolve_raw(imp, file_rel, scan, go_module, resolve_ctx)
        else:  # pragma: no cover
            continue
        src = scan.file_to_unit.get(file_rel)
        if src is None or dst is None or dst == src:
            continue  # 外部依赖 / 自引用不建边
        conf = _edge_confidence(imp_conf, mode, heuristic)
        ev = {"file": file_rel, "line": int(imp.line)}
        key = (src, dst)
        existing = edge_map.get(key)
        if existing is None or conf > existing.confidence:
            edge_map[key] = FileEdge(
                src=src, dst=dst, confidence=conf, evidence=ev
            )
    return [edge_map[k] for k in sorted(edge_map)]
