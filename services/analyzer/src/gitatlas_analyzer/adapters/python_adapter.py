"""Python 适配器：stdlib `ast`（必做、必须真实工作）。

提取 import X.Y.Z / from W import a, b / from .rel import c（含 level），
解析为模块节点在 resolve 阶段完成（见 resolve.py）。
"""

from __future__ import annotations

import ast

from .base import ImportExtractor, PythonImport


class PythonAstExtractor(ImportExtractor):
    language = "python"
    mode = "ast"

    def extract(self, rel_path: str, source: str) -> list[PythonImport]:
        try:
            tree = ast.parse(source, filename=rel_path)
        except SyntaxError:
            # 语法不完整的文件（片段/模板）跳过，不影响其他文件
            return []
        out: list[PythonImport] = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    out.append(
                        PythonImport(
                            kind="import", module=alias.name, line=node.lineno
                        )
                    )
            elif isinstance(node, ast.ImportFrom):
                names = tuple(a.name for a in node.names)
                out.append(
                    PythonImport(
                        kind="from",
                        module=node.module,
                        names=names,
                        level=node.level or 0,
                        line=node.lineno,
                    )
                )
        return out
