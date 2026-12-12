"""核心时序图（--type sequence）：框架指纹、BFS 主链路、steps/seq、完整性标注。"""

from __future__ import annotations

import json
from pathlib import Path

from conftest import DEMO_REPO

from gitatlas_analyzer.cli import main
from gitatlas_analyzer.ir import validate_ir
from gitatlas_analyzer.sequence import build_sequence_ir


def _pairs(steps: list[dict]) -> set[tuple[str, str]]:
    return {(s["from"], s["to"]) for s in steps}


def test_sequence_participants_ordered_by_layer(demo_repo: Path) -> None:
    ir, steps, metrics = build_sequence_ir(demo_repo, 1, "deadbeef000")
    assert validate_ir(ir) == []
    layers = [n["layer"] for n in ir["nodes"]]
    # 参与者按层排序：entry -> api -> svc -> domain -> infra（external 最后）
    order = {"entry": 0, "api": 1, "svc": 2, "domain": 3, "infra": 4, "external": 5}
    assert [order[x] for x in layers] == sorted(order[x] for x in layers)
    assert {"entry", "api", "svc", "infra"} <= set(layers)
    assert metrics["warnings"] == []  # 链路完整（到达 infra）
    assert len(steps) >= 3


def test_sequence_steps_cover_entry_to_infra(demo_repo: Path) -> None:
    ir, steps, _ = build_sequence_ir(demo_repo, 1, "deadbeef000")
    pairs = _pairs(steps)
    # entry -> api -> svc -> infra 主链路（api.py 兼达 infra）
    assert ("file:app/main.py", "file:app/api.py") in pairs
    assert ("file:app/api.py", "file:app/svc/orders.py") in pairs
    assert ("file:app/api.py", "file:app/infra/db.py") in pairs
    # 路由指纹：首步为 http，label 带 FastAPI 路由签名
    first = steps[0]
    assert first["label"] == "GET /orders"
    edge0 = ir["edges"][0]
    assert (edge0["src"], edge0["dst"], edge0["type"]) == (
        "file:app/main.py",
        "file:app/api.py",
        "http",
    )
    # 步骤序号连续且与边一致
    assert [s["seq"] for s in steps] == list(range(1, len(steps) + 1))
    assert [e["seq"] for e in ir["edges"]] == list(range(1, len(ir["edges"]) + 1))
    assert len(steps) == len(ir["edges"])


def test_sequence_steps_schema(demo_repo: Path) -> None:
    ir, steps, _ = build_sequence_ir(demo_repo, 1, "deadbeef000")
    for s in steps:
        assert set(s) == {"from", "to", "label", "seq", "file", "line"}
        assert isinstance(s["seq"], int) and s["seq"] >= 1
        assert s["line"] >= 1
        assert (DEMO_REPO / s["file"]).is_file()
    ids = {n["id"] for n in ir["nodes"]}
    for s in steps:
        assert s["from"] in ids and s["to"] in ids


def test_ir_seq_validation() -> None:
    from gitatlas_analyzer.ir import validate_ir

    base = {
        "version": "ir/v1",
        "repoId": 0,
        "commitSha": "deadbee",
        "diagramType": "sequence",
        "nodes": [
            {"id": "a", "kind": "file", "layer": "entry", "label": "a"},
            {"id": "b", "kind": "file", "layer": "infra", "label": "b"},
        ],
        "edges": [],
        "groups": [],
    }
    good = {**base, "edges": [
        {"src": "a", "dst": "b", "type": "call", "confidence": 0.9,
         "origin": "static", "seq": 1},
    ]}
    assert validate_ir(good) == []
    bad = {**base, "edges": [
        {"src": "a", "dst": "b", "type": "call", "confidence": 0.9,
         "origin": "static", "seq": -1},
    ]}
    assert any("seq" in e for e in validate_ir(bad))


def _write(path: Path, rel: str, text: str) -> None:
    f = path / rel
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(text, encoding="utf-8")


def test_sequence_external_call_and_incomplete(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    _write(repo, "main.py", "import svc\n\n\ndef main() -> None:\n    svc.run()\n")
    _write(
        repo,
        "svc.py",
        "import httpx\n\n\ndef run() -> None:\n    httpx.get('https://example.com')\n",
    )
    ir, steps, metrics = build_sequence_ir(repo, 1, "deadbeef000")
    assert validate_ir(ir) == []
    # 外部调用注入合成参与者，排最后
    ext = ir["nodes"][-1]
    assert ext["id"] == "ext:network"
    assert ext["kind"] == "external" and ext["layer"] == "external"
    last = steps[-1]
    assert (last["from"], last["to"]) == ("file:svc.py", "ext:network")
    assert last["label"].startswith("httpx.get") and "外部调用" in last["label"]
    assert metrics["warnings"] == []

    # 链路不完整：止于 svc
    repo2 = tmp_path / "repo2"
    _write(repo2, "main.py", "import helper\n\n\ndef main() -> None:\n    helper.x()\n")
    _write(repo2, "helper.py", "def x() -> int:\n    return 1\n")
    _, _, metrics2 = build_sequence_ir(repo2, 1, "deadbeef000")
    assert metrics2["warnings"]
    assert any(
        w.startswith("链路不完整：止于 svc") and "helper.py" in w
        for w in metrics2["warnings"]
    )


def test_sequence_sql_fingerprint(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    _write(repo, "main.py", "import db\n\n\ndef main() -> None:\n    db.q()\n")
    _write(repo, "db.py", "def q(conn) -> None:\n    conn.execute('select 1')\n")
    ir, steps, _ = build_sequence_ir(repo, 1, "deadbeef000")
    pairs = {(s["from"], s["to"]) for s in steps}
    assert ("file:main.py", "file:db.py") in pairs
    types = {(e["src"], e["dst"]): e["type"] for e in ir["edges"]}
    assert types[("file:main.py", "file:db.py")] == "sql"


def test_sequence_express_routes(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    _write(
        repo,
        "index.ts",
        "import { h } from './svc';\n\napp.get('/x', h);\n",
    )
    _write(repo, "svc.ts", "export function h() {\n  fetch('https://y');\n}\n")
    ir, steps, _ = build_sequence_ir(repo, 1, "deadbeef000")
    assert validate_ir(ir) == []
    ids = {n["id"] for n in ir["nodes"]}
    assert "ext:network" in ids
    pairs = _pairs(steps)
    assert ("file:index.ts", "file:svc.ts") in pairs
    assert ("file:svc.ts", "ext:network") in pairs
    assert ir["nodes"][-1]["id"] == "ext:network"


def test_cli_sequence(tmp_path: Path) -> None:
    out = tmp_path / "out.json"
    rc = main([str(DEMO_REPO), "--out", str(out), "--type", "sequence"])
    assert rc == 0
    data = json.loads(out.read_text(encoding="utf-8"))
    assert set(data) == {"ir", "steps", "metrics"}  # steps 与 IR 同级的顶层键
    assert data["ir"]["diagramType"] == "sequence"
    assert validate_ir(data["ir"]) == []
    assert data["metrics"]["steps"] == len(data["steps"])
    assert data["metrics"]["warnings"] == []
