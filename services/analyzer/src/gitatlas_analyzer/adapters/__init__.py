"""适配器注册表：按语言给出 import 提取器（tree-sitter 优先，正则降级兜底）。"""

from __future__ import annotations

from .base import ImportExtractor, STATUS, RawImport, PythonImport, note_mode
from .python_adapter import PythonAstExtractor
from .tree_sitter_adapter import EXTRACTORS as TS_EXTRACTORS, ts_available
from .regex_fallback import REGEX_EXTRACTORS

# 扩展名 -> 语言键
EXT_TO_LANG: dict[str, str] = {}
for _ext in (".py", ".pyi"):
    EXT_TO_LANG[_ext] = "python"
for _ext in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"):
    EXT_TO_LANG[_ext] = "tsjs"
EXT_TO_LANG[".go"] = "go"
EXT_TO_LANG[".rs"] = "rust"
EXT_TO_LANG[".rb"] = "ruby"

_LANG_CACHE: dict[str, ImportExtractor] = {}


def get_extractor(lang: str) -> ImportExtractor:
    """返回该语言的提取器；tree-sitter 语言包探测失败时降级为正则启发式。"""
    if lang in _LANG_CACHE:
        return _LANG_CACHE[lang]
    if lang == "python":
        # stdlib ast：必做、必须真实工作，永远可用
        extractor: ImportExtractor = PythonAstExtractor()
        note_mode("python", extractor.mode, True)
    else:
        ts_ok = ts_available(lang)
        if ts_ok:
            extractor = TS_EXTRACTORS[lang]()
        else:
            # 降级：正则启发式（import/require/use/mod 语句），confidence 0.6
            extractor = REGEX_EXTRACTORS[lang]()
        note_mode(lang, extractor.mode, ts_ok)
    _LANG_CACHE[lang] = extractor
    return extractor


__all__ = [
    "ImportExtractor",
    "RawImport",
    "PythonImport",
    "STATUS",
    "EXT_TO_LANG",
    "get_extractor",
    "note_mode",
]
