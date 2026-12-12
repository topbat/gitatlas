"""降级通道：tree-sitter 不可用时，正则启发式适配器产出 confidence=0.6 的边。

模拟方式：monkeypatch build.get_extractor，把 tsjs 强制替换为 regex 提取器
（真实降级场景 = 语言 wheel 缺失 -> registry 自动落到同一实现）。
"""

from __future__ import annotations

import pytest

from conftest import DEMO_REPO

from gitatlas_analyzer.adapters.regex_fallback import TsJsRegexExtractor
from gitatlas_analyzer.build import build_module_dep_ir


def test_regex_fallback_ts_edge_confidence_06(monkeypatch) -> None:
    import gitatlas_analyzer.build as build_mod
    from gitatlas_analyzer.adapters import get_extractor as real_get_extractor

    def fake_get_extractor(lang: str):
        if lang == "tsjs":
            return TsJsRegexExtractor()
        return real_get_extractor(lang)

    monkeypatch.setattr(build_mod, "get_extractor", fake_get_extractor)
    ir, metrics = build_module_dep_ir(DEMO_REPO, repo_id=1, commit_sha="deadbeef000")

    conf = {
        (e["src"], e["dst"]): e["confidence"]
        for e in ir["edges"]
    }
    # ts 边降级为 0.6；py 边（ast）保持 0.9
    assert conf[("mod:web", "mod:web/helpers")] == 0.6
    assert conf[("mod:app/svc", "mod:app/domain")] == 0.9
    # 循环依赖照常检出；节点/边数量与 tree-sitter 模式一致（降级不改变图的形状）
    assert metrics["circles"] == [["mod:app/domain", "mod:app/svc"]]
    assert len(ir["nodes"]) == 6
    assert len(ir["edges"]) == 6


def test_regex_extractor_extracts_same_specifiers() -> None:
    src = (
        "import { formatPrice } from './helpers/math';\n"
        "import React from 'react';\n"
        "export * from './reexport';\n"
        "const lazy = () => import('./lazy');\n"
        "const fs = require('fs');\n"
    )
    imports = TsJsRegexExtractor().extract("web/client.ts", src)
    specs = {i.spec for i in imports}
    assert specs == {"./helpers/math", "react", "./reexport", "./lazy", "fs"}
    dyn = [i for i in imports if i.dynamic]
    assert len(dyn) == 1 and dyn[0].spec == "./lazy"
    assert dyn[0].confidence == 0.6
