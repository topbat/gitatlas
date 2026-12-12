"""workspace 包名 / tsconfig paths 别名 / TS ESM .js->.ts 的确定性解析。"""

from __future__ import annotations

from pathlib import Path

from gitatlas_analyzer.aliases import load_resolve_context
from gitatlas_analyzer.build import build_module_dep_ir
from gitatlas_analyzer.resolve import resolve_tsjs
from gitatlas_analyzer.scan import scan_modules

import json


def _make_alias_repo(root: Path) -> None:
    (root / "packages").mkdir(parents=True)
    (root / "packages" / "db").mkdir()
    (root / "packages" / "db" / "src").mkdir()
    (root / "apps").mkdir(parents=True)
    (root / "apps" / "api" / "src").mkdir(parents=True)
    (root / "apps" / "api" / "lib").mkdir(parents=True)

    (root / "pnpm-workspace.yaml").write_text(
        "packages:\n  - \"apps/*\"\n  - \"packages/*\"\n", encoding="utf-8"
    )
    (root / "packages" / "db" / "package.json").write_text(
        json.dumps({"name": "@x/db"}), encoding="utf-8"
    )
    (root / "packages" / "db" / "src" / "index.ts").write_text(
        "export const db = 1;\n", encoding="utf-8"
    )
    (root / "apps" / "api" / "tsconfig.json").write_text(
        json.dumps(
            {
                "compilerOptions": {
                    "paths": {"@/*": ["./src/*"], "#lib": ["./lib/index.ts"]}
                }
            }
        ),
        encoding="utf-8",
    )
    (root / "apps" / "api" / "src" / "util.ts").write_text(
        "export const u = 1;\n", encoding="utf-8"
    )
    (root / "apps" / "api" / "lib" / "index.ts").write_text(
        "export const lib = 1;\n", encoding="utf-8"
    )
    # server.js 是 TS ESM 的 ".js" 指向 ".ts" 约定
    (root / "apps" / "api" / "src" / "server.ts").write_text(
        "import { u } from './util.js';\nimport { db } from '@x/db';\n"
        "import { lib } from '#lib';\nimport { v } from '@/util';\n"
        "import { z } from 'zod';\n",
        encoding="utf-8",
    )


def test_alias_and_workspace_resolution(tmp_path: Path) -> None:
    _make_alias_repo(tmp_path)
    scan = scan_modules(tmp_path)
    ctx = load_resolve_context(tmp_path)
    assert ctx.workspace_dirs == {"@x/db": "packages/db"}

    src = "apps/api/src/server.ts"
    cases = {
        "./util.js": "mod:apps/api/src",  # .js -> .ts 约定
        "@x/db": "mod:packages/db/src",  # workspace 包名 -> 包内最深模块
        "#lib": "mod:apps/api/lib",  # tsconfig paths 精确别名
        "@/util": "mod:apps/api/src",  # tsconfig paths 通配别名
        "zod": None,  # 外部依赖
    }
    for spec, expected in cases.items():
        uid, heuristic = resolve_tsjs(spec, src, scan, ctx)
        assert uid == expected, f"{spec} -> {uid}, want {expected}"
        assert heuristic is False  # 均为显式声明解析，非启发式


def test_alias_repo_ir_edges(tmp_path: Path) -> None:
    _make_alias_repo(tmp_path)
    ir, metrics = build_module_dep_ir(tmp_path, repo_id=0, commit_sha="unknown")
    pairs = {(e["src"], e["dst"]) for e in ir["edges"]}
    assert pairs == {
        ("mod:apps/api/src", "mod:packages/db/src"),
        ("mod:apps/api/src", "mod:apps/api/lib"),
    }  # self 边（server.ts/util.ts 同模块）与外部 zod 不建边
    assert all(e["confidence"] == 0.9 for e in ir["edges"])
    assert ir["edges"][0]["origin"] == "static"
    assert metrics["circles"] == []
