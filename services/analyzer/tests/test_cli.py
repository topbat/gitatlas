"""CLI 端到端：生成 JSON、打印计数、渲染前校验失败时非零退出。"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from conftest import DEMO_REPO

from gitatlas_analyzer.cli import main
from gitatlas_analyzer.ir import validate_ir


def _run(tmp_path: Path, repo: Path, dtype: str) -> Path:
    out = tmp_path / "out.json"
    rc = main([str(repo), "--out", str(out), "--type", dtype])
    assert rc == 0
    return out


def test_cli_module_dep(tmp_path: Path) -> None:
    out = _run(tmp_path, DEMO_REPO, "module_dep")
    data = json.loads(out.read_text(encoding="utf-8"))
    assert set(data) == {"ir", "metrics"}
    ir = data["ir"]
    assert ir["diagramType"] == "module_dep"
    assert ir["version"] == "ir/v1"
    assert validate_ir(ir) == []
    assert len(ir["nodes"]) == 6 and len(ir["edges"]) == 6
    assert data["metrics"]["circles"] == [["mod:app/domain", "mod:app/svc"]]


def test_cli_tree(tmp_path: Path) -> None:
    out = _run(tmp_path, DEMO_REPO, "tree")
    data = json.loads(out.read_text(encoding="utf-8"))
    assert data["ir"]["diagramType"] == "tree"
    assert data["ir"]["edges"] == []
    assert validate_ir(data["ir"]) == []


def test_cli_missing_repo(tmp_path: Path) -> None:
    rc = main([str(tmp_path / "nope"), "--out", str(tmp_path / "x.json")])
    assert rc == 2


def test_cli_corrupt_ir_fails(tmp_path: Path, monkeypatch) -> None:
    import gitatlas_analyzer.cli as cli_mod

    monkeypatch.setattr(
        cli_mod,
        "build_module_dep_ir",
        lambda *a, **k: (
            {
                "version": "ir/v1",
                "repoId": 0,
                "commitSha": "deadbee",
                "diagramType": "module_dep",
                "nodes": [],
                "edges": [{"src": "ghost", "dst": "phantom", "type": "import",
                           "confidence": 0.9, "origin": "static"}],
                "groups": [],
            },
            {},
        ),
    )
    rc = main([str(DEMO_REPO), "--out", str(tmp_path / "bad.json")])
    assert rc == 3
    assert not (tmp_path / "bad.json").exists()
