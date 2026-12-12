"""目录树 IR（diagram_type="tree"）：目录节点、label=目录名、group=父目录、无依赖边。"""

from __future__ import annotations

from gitatlas_analyzer.ir import validate_ir


def test_tree_nodes(tree_built) -> None:
    ir, _ = tree_built
    ids = {n["id"] for n in ir["nodes"]}
    assert {
        "dir:(root)",
        "dir:app",
        "dir:app/svc",
        "dir:app/domain",
        "dir:app/infra",
        "dir:web",
        "dir:web/helpers",
    } <= ids
    assert ir["diagramType"] == "tree"


def test_tree_labels_are_dirnames_and_group_is_parent(tree_built) -> None:
    ir, _ = tree_built
    by_id = {n["id"]: n for n in ir["nodes"]}
    assert by_id["dir:app"]["label"] == "app"
    assert by_id["dir:app/svc"]["label"] == "svc"
    assert by_id["dir:app/svc"]["group"] == "dir:app"
    assert by_id["dir:web/helpers"]["group"] == "dir:web"
    root = by_id["dir:(root)"]
    assert root.get("group") is None  # 根没有父目录（to_dict 省略 None 字段）
    # 职责标注 Phase 3 由 LLM 填充：本阶段 label 必须仍是目录名占位


def test_tree_has_no_edges_and_validates(tree_built) -> None:
    ir, metrics = tree_built
    assert ir["edges"] == []
    assert ir["version"] == "ir/v1"
    assert validate_ir(ir) == []
    assert metrics["circles"] == []
