"""组件图（--type component）：文件级节点/边、layer 启发式、--depth、metrics fan。"""

from __future__ import annotations

import json
from pathlib import Path

from conftest import DEMO_REPO

from gitatlas_analyzer.adapters import STATUS
from gitatlas_analyzer.cli import main
from gitatlas_analyzer.component import build_component_ir
from gitatlas_analyzer.ir import validate_ir

EXPECTED_FILE_EDGES = {
    ("file:app/main.py", "file:app/api.py"),
    ("file:app/api.py", "file:app/svc/orders.py"),
    ("file:app/api.py", "file:app/infra/db.py"),
    ("file:app/svc/orders.py", "file:app/domain/cart.py"),
    ("file:app/svc/orders.py", "file:app/infra/db.py"),
    ("file:app/domain/cart.py", "file:app/svc/orders.py"),
}


def test_component_file_nodes(demo_repo: Path) -> None:
    ir, _ = build_component_ir(demo_repo, 1, "deadbeef000", module="app")
    # 模块 app 共 9 个源文件（含各层 __init__.py）：文件数 > 1
    assert len(ir["nodes"]) == 9
    assert all(n["kind"] == "file" for n in ir["nodes"])
    assert all(n["id"].startswith("file:app/") for n in ir["nodes"])
    assert validate_ir(ir) == []
    assert ir["diagramType"] == "component"


def test_component_file_layers(demo_repo: Path) -> None:
    ir, _ = build_component_ir(demo_repo, 1, "deadbeef000", module="app")
    layer = {n["id"]: n["layer"] for n in ir["nodes"]}
    assert layer["file:app/main.py"] == "entry"  # 入口词根
    assert layer["file:app/api.py"] == "api"  # 文件名词根 api
    assert layer["file:app/svc/orders.py"] == "svc"  # 目录段 svc
    assert layer["file:app/domain/cart.py"] == "domain"
    assert layer["file:app/infra/db.py"] == "infra"  # 目录段 + 词根双命中


def test_component_import_edges(demo_repo: Path) -> None:
    ir, _ = build_component_ir(demo_repo, 1, "deadbeef000", module="app")
    pairs = {(e["src"], e["dst"]) for e in ir["edges"]}
    assert pairs == EXPECTED_FILE_EDGES
    assert all(e["type"] == "import" and e["origin"] == "static" for e in ir["edges"])
    # Python ast 显式 import -> 0.9（口径与模块图一致）
    assert all(e["confidence"] == 0.9 for e in ir["edges"])
    # evidence 可追溯
    for e in ir["edges"]:
        assert (demo_repo / e["evidence"]["file"]).is_file()
        assert e["evidence"]["line"] >= 1
    # 模块外（web）不越界
    assert not any("web" in e["src"] or "web" in e["dst"] for e in ir["edges"])


def test_component_metrics_fan(demo_repo: Path) -> None:
    ir, metrics = build_component_ir(demo_repo, 1, "deadbeef000", module="app")
    ids = {n["id"] for n in ir["nodes"]}
    assert set(metrics["fan_in"]) == set(metrics["fan_out"]) == ids
    assert metrics["fan_in"]["file:app/infra/db.py"] == 2  # api 与 orders 都指向
    assert metrics["fan_out"]["file:app/api.py"] == 2
    assert metrics["fan_in"]["file:app/api.py"] == 1
    assert metrics["circles"] == [
        ["file:app/domain/cart.py", "file:app/svc/orders.py"]
    ]
    assert abs(sum(metrics["pagerank"].values()) - 1.0) < 1e-6


def test_component_depth(demo_repo: Path) -> None:
    ir, _ = build_component_ir(demo_repo, 1, "deadbeef000", module="app", depth=1)
    # depth=1：仅模块根目录下的文件（不含 svc/domain/infra 子目录）
    ids = {n["id"] for n in ir["nodes"]}
    assert ids == {
        "file:app/__init__.py",
        "file:app/main.py",
        "file:app/api.py",
    }
    assert {(e["src"], e["dst"]) for e in ir["edges"]} == {
        ("file:app/main.py", "file:app/api.py")
    }


def test_component_web_module_ts_confidence(demo_repo: Path) -> None:
    ir, _ = build_component_ir(demo_repo, 1, "deadbeef000", module="web")
    assert {n["id"] for n in ir["nodes"]} == {
        "file:web/client.ts",
        "file:web/helpers/math.ts",
    }
    pairs = {(e["src"], e["dst"]) for e in ir["edges"]}
    assert pairs == {("file:web/client.ts", "file:web/helpers/math.ts")}
    conf = {(e["src"], e["dst"]): e["confidence"] for e in ir["edges"]}
    ts_mode = STATUS.modes.get("tsjs")
    if ts_mode == "tree_sitter":
        assert conf[("file:web/client.ts", "file:web/helpers/math.ts")] == 0.9
    else:
        assert ts_mode == "regex"
        assert conf[("file:web/client.ts", "file:web/helpers/math.ts")] == 0.6


def test_cli_component(tmp_path: Path) -> None:
    out = tmp_path / "out.json"
    rc = main(
        [
            str(DEMO_REPO),
            "--out",
            str(out),
            "--type",
            "component",
            "--module",
            "app",
        ]
    )
    assert rc == 0
    data = json.loads(out.read_text(encoding="utf-8"))
    assert set(data) == {"ir", "metrics"}
    assert data["ir"]["diagramType"] == "component"
    assert validate_ir(data["ir"]) == []
    assert len(data["ir"]["nodes"]) == 9
