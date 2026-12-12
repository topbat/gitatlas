"""模块依赖图 IR：节点/边数量、循环依赖、IR schema 语义（zod 等价断言）、confidence 规则。"""

from __future__ import annotations

from pathlib import Path

from conftest import EXPECTED_EDGES, EXPECTED_NODE_IDS

from gitatlas_analyzer.adapters import STATUS
from gitatlas_analyzer.ir import validate_ir


def test_node_count_and_ids(built) -> None:
    ir, _ = built
    ids = {n["id"] for n in ir["nodes"]}
    assert len(ir["nodes"]) == len(EXPECTED_NODE_IDS) == 6
    assert ids == EXPECTED_NODE_IDS


def test_edge_count_and_pairs(built) -> None:
    ir, _ = built
    pairs = {(e["src"], e["dst"]) for e in ir["edges"]}
    assert len(ir["edges"]) == len(EXPECTED_EDGES) == 6  # 去重后；mod:app 内部自引用不算
    assert pairs == EXPECTED_EDGES


def test_cycle_detected(built) -> None:
    _, metrics = built
    # app/svc <-> app/domain 循环必须被 Tarjan 检出（边原样保留在 IR 中）
    assert metrics["circles"] == [["mod:app/domain", "mod:app/svc"]]
    pair = ("mod:app/svc", "mod:app/domain")
    assert pair in {(e["src"], e["dst"]) for e in built[0]["edges"]}


def test_ir_matches_shared_schema_semantics(built, demo_repo: Path) -> None:
    """ir.ts (zod) 的 Python 等价断言：validate_ir 必须零错误。"""
    ir, _ = built
    assert validate_ir(ir) == []
    assert ir["version"] == "ir/v1"
    assert all(e["origin"] == "static" for e in ir["edges"]), "D15: LLM 禁止连线"
    assert all(e["type"] == "import" for e in ir["edges"])
    # evidence.file 必须真实存在于仓库（可追溯性）
    for e in ir["edges"]:
        assert (demo_repo / e["evidence"]["file"]).is_file(), e["evidence"]
        assert e["evidence"]["line"] >= 1
    # 边端点必须引用存在的节点 id（渲染前校验口径）
    ids = {n["id"] for n in ir["nodes"]}
    for e in ir["edges"]:
        assert e["src"] in ids and e["dst"] in ids


def test_confidence_rules(built) -> None:
    """显式 import（ast/tree-sitter 真实解析）=0.9；外部依赖不建边。"""
    ir, _ = built
    conf_by_pair = {(e["src"], e["dst"]): e["confidence"] for e in ir["edges"]}
    # Python：stdlib ast 显式 import -> 0.9
    assert conf_by_pair[("mod:app/svc", "mod:app/domain")] == 0.9
    assert conf_by_pair[("mod:app/domain", "mod:app/svc")] == 0.9
    assert conf_by_pair[("mod:app", "mod:app/infra")] == 0.9
    # TS：本环境 tree-sitter 可用 -> 显式 import 0.9；若被降级为 regex 则应为 0.6
    ts_edge = conf_by_pair[("mod:web", "mod:web/helpers")]
    ts_mode = STATUS.modes.get("tsjs")
    if ts_mode == "tree_sitter":
        assert ts_edge == 0.9
    else:
        assert ts_mode == "regex" and ts_edge == 0.6
    # 外部依赖 react 不得出现在图里
    assert "mod:web" in {n["id"] for n in ir["nodes"]}
    assert not any(e["dst"].startswith("external") for e in ir["edges"])
    assert all("react" not in (e["evidence"]["file"] or "") for e in ir["edges"])


def test_layer_heuristic(built) -> None:
    ir, _ = built
    layer_by_id = {n["id"]: n["layer"] for n in ir["nodes"]}
    assert layer_by_id["mod:app"] == "entry"  # main.py 入口文件抬升
    assert layer_by_id["mod:app/svc"] == "svc"
    assert layer_by_id["mod:app/domain"] == "domain"
    assert layer_by_id["mod:app/infra"] == "infra"


def test_metrics_fan_pagerank(built) -> None:
    _, metrics = built
    assert metrics["fan_in"]["mod:app/svc"] == 2  # app 与 domain 都指向它
    assert metrics["fan_out"]["mod:app"] == 2
    assert metrics["fan_in"]["mod:app/domain"] == 1
    assert metrics["fan_in"]["mod:app/infra"] == 2  # app 与 svc 都指向它
    assert metrics["fan_out"]["mod:app/svc"] == 2  # domain + infra
    # PageRank 归一化
    assert abs(sum(metrics["pagerank"].values()) - 1.0) < 1e-6
    # 节点上的 pagerank 字段与 metrics 一致
    ir = built[0]
    for n in ir["nodes"]:
        assert abs(n["pagerank"] - metrics["pagerank"][n["id"]]) < 1e-8


def test_groups_deterministic(built) -> None:
    ir, _ = built
    gids = {g["id"] for g in ir["groups"]}
    assert gids == {"g:app", "g:web"}
    group_of = {n["id"]: n["group"] for n in ir["nodes"]}
    assert group_of["mod:app"] == "g:app"
    assert group_of["mod:app/svc"] == "g:app"
    assert group_of["mod:web"] == "g:web"
    assert group_of["mod:web/helpers"] == "g:web"
