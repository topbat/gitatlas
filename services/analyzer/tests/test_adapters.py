"""Python ast 适配器与 layer 启发式的小单测。"""

from __future__ import annotations

from gitatlas_analyzer.adapters.python_adapter import PythonAstExtractor
from gitatlas_analyzer.layers import classify_layer, has_entry_file


def test_python_ast_extracts_all_forms() -> None:
    src = (
        "import os\n"
        "import a.b.c as alias\n"
        "from x.y import z\n"
        "from . import sibling\n"
        "from ..pkg import thing\n"
    )
    imps = PythonAstExtractor().extract("app/mod.py", src)
    kinds = [(i.kind, i.module, i.level, tuple(i.names)) for i in imps]
    assert ("import", "os", 0, ()) in kinds
    assert ("import", "a.b.c", 0, ()) in kinds
    assert ("from", "x.y", 0, ("z",)) in kinds
    assert ("from", None, 1, ("sibling",)) in kinds
    assert ("from", "pkg", 2, ("thing",)) in kinds
    assert all(i.confidence == 0.9 for i in imps)


def test_python_ast_survives_syntax_error() -> None:
    imps = PythonAstExtractor().extract("broken.py", "def f(:\n")
    assert imps == []


def test_classify_layer_rules() -> None:
    assert classify_layer("src/routes/users.ts") == "api"
    assert classify_layer("src/handlers") == "api"
    assert classify_layer("app/services/orders") == "svc"
    assert classify_layer("src/core") == "svc"
    assert classify_layer("src/domain/cart.py") == "domain"
    assert classify_layer("packages/db/adapters/pg.py") == "infra"
    assert classify_layer("src/infra/repo.py") == "infra"
    assert classify_layer("scripts/main.py") == "entry"  # 入口文件提升
    assert classify_layer("cli/run.py") == "entry"  # 目录段 cli
    assert classify_layer("src/whatever/x.ts") == "svc"  # 兜底


def test_has_entry_file() -> None:
    assert has_entry_file(["app/__init__.py", "app/main.py"])
    assert has_entry_file(["pkg/cli.go"])
    assert not has_entry_file(["pkg/util.py", "pkg/helpers.ts"])
