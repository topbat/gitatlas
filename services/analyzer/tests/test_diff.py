"""图 diff（--diff ir1 ir2）：added/removed/moved 匹配、边迁移重定向、CLI。"""

from __future__ import annotations

import json
from pathlib import Path

from gitatlas_analyzer.cli import main
from gitatlas_analyzer.diff import diff_ir


def _node(nid: str, path: str, label: str, kind: str = "file", layer: str = "svc") -> dict:
    return {"id": nid, "kind": kind, "layer": layer, "label": label, "path": path}


def _edge(src: str, dst: str, etype: str = "import") -> dict:
    return {"src": src, "dst": dst, "type": etype, "confidence": 0.9, "origin": "static"}


def test_added_removed_moved() -> None:
    ir1 = {
        "version": "ir/v1",
        "nodes": [
            _node("n1", "a.py", "a.py"),
            _node("n2", "b.py", "b.py"),
            _node("n3", "c.py", "c.py"),
        ],
        "edges": [_edge("n1", "n2"), _edge("n2", "n3")],
    }
    ir2 = {
        "version": "ir/v1",
        "nodes": [
            # n1 移动：a.py -> dir/a.py（label/kind/layer 不变 -> 内容签名命中）
            _node("n4", "dir/a.py", "a.py"),
            _node("n2", "b.py", "b.py"),
            # n5 全新节点（签名无匹配 -> added）
            _node("n5", "e.py", "e.py"),
        ],
        "edges": [_edge("n4", "n2"), _edge("n2", "n5")],
    }
    result = diff_ir(ir1, ir2)
    assert result["moved"] == [{"from": "n1", "to": "n4"}]
    assert [n["id"] for n in result["added_nodes"]] == ["n5"]
    assert [n["id"] for n in result["removed_nodes"]] == ["n3"]
    # 边端点先经 moved 映射再比较：n1->n2 与 n4->n2 同一条（不误报）
    assert _pairs(result["added_edges"]) == {("n2", "n5")}
    assert _pairs(result["removed_edges"]) == {("n2", "n3")}


def _pairs(edges: list[dict]) -> set[tuple[str, str]]:
    return {(e["src"], e["dst"]) for e in edges}


def test_move_preserves_edges() -> None:
    """节点整体迁移：无 added/removed 节点、无 added/removed 边（W16 演进图核心）。"""
    ir1 = {
        "version": "ir/v1",
        "nodes": [_node("n1", "a.py", "a.py"), _node("n2", "b.py", "b.py")],
        "edges": [_edge("n1", "n2")],
    }
    ir2 = {
        "version": "ir/v1",
        "nodes": [_node("m1", "pkg/a.py", "a.py"), _node("n2", "b.py", "b.py")],
        "edges": [_edge("m1", "n2")],
    }
    result = diff_ir(ir1, ir2)
    assert result == {
        "added_nodes": [],
        "removed_nodes": [],
        "added_edges": [],
        "removed_edges": [],
        "moved": [{"from": "n1", "to": "m1"}],
    }


def test_no_change_and_rename_semantics() -> None:
    ir = {
        "version": "ir/v1",
        "nodes": [_node("n1", "a.py", "a.py"), _node("n2", "b.py", "b.py")],
        "edges": [_edge("n1", "n2")],
    }
    result_same = diff_ir(ir, ir)
    assert set(result_same) == {
        "added_nodes",
        "removed_nodes",
        "added_edges",
        "removed_edges",
        "moved",
    }
    assert all(result_same[k] == [] for k in result_same)
    # 同 id 节点视为未变化（label 变化属“修改”，不在 added/removed 范围）
    ir_modified = {
        "version": "ir/v1",
        "nodes": [_node("n1", "a.py", "renamed.py")],
        "edges": [],
    }
    result = diff_ir(ir, ir_modified)
    assert result["moved"] == []
    assert result["added_nodes"] == []
    assert [n["id"] for n in result["removed_nodes"]] == ["n2"]
    # 不同 id 且内容签名不同（label 变了）-> added+removed，不匹配 moved
    ir_fresh = {"version": "ir/v1", "nodes": [_node("n9", "c.py", "c.py")], "edges": []}
    result2 = diff_ir(ir, ir_fresh)
    assert result2["moved"] == []
    assert {n["id"] for n in result2["added_nodes"]} == {"n9"}
    assert {n["id"] for n in result2["removed_nodes"]} == {"n1", "n2"}


def test_cli_diff(tmp_path: Path) -> None:
    ir1 = {
        "version": "ir/v1",
        "nodes": [_node("n1", "a.py", "a.py"), _node("n2", "b.py", "b.py")],
        "edges": [_edge("n1", "n2")],
    }
    ir2 = {
        "version": "ir/v1",
        "nodes": [_node("n1", "a.py", "a.py"), _node("n3", "c.py", "c.py")],
        "edges": [_edge("n1", "n3")],
    }
    f1 = tmp_path / "ir1.json"
    f2 = tmp_path / "ir2.json"
    f1.write_text(json.dumps({"ir": ir1, "metrics": {}}), encoding="utf-8")  # 包装形态
    f2.write_text(json.dumps(ir2), encoding="utf-8")  # 裸 IR 形态
    out = tmp_path / "diff.json"
    rc = main(["--diff", str(f1), str(f2), "--out", str(out)])
    assert rc == 0
    data = json.loads(out.read_text(encoding="utf-8"))
    assert set(data) == {"diff"}
    diff = data["diff"]
    assert [n["id"] for n in diff["added_nodes"]] == ["n3"]
    assert [n["id"] for n in diff["removed_nodes"]] == ["n2"]
    assert _pairs(diff["added_edges"]) == {("n1", "n3")}
    assert _pairs(diff["removed_edges"]) == {("n1", "n2")}
    assert diff["moved"] == []


def test_cli_diff_bad_input(tmp_path: Path) -> None:
    bad = tmp_path / "bad.json"
    bad.write_text("not json", encoding="utf-8")
    ok = tmp_path / "ok.json"
    ok.write_text(json.dumps({"nodes": [], "edges": []}), encoding="utf-8")
    assert main(["--diff", str(bad), str(ok), "--out", str(tmp_path / "o.json")]) == 2
    assert main(["--diff", str(ok), str(ok), "--out", str(tmp_path / "o.json")]) == 0
