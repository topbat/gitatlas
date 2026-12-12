"""正则启发式降级适配器（tree-sitter 语言包不可用时的兜底，绝不阻塞交付）。

mode="regex"：产出的边 confidence=0.6（启发式口径），并在报告与 ADAPTER 状态中
明确标注降级。Python 不走此路径（stdlib ast 永远可用）。
"""

from __future__ import annotations

import re

from .base import ImportExtractor, RawImport

# TS/JS: import x from 'a' / import 'a' / export ... from 'a' / require('a') / import('a')
_TSJS_RE = re.compile(
    r"""\b(?:
        import\s[^'";]*?from\s*['"](?P<from>[^'"]+)['"]
      | import\s*['"](?P<side>[^'"]+)['"]
      | require\s*\(\s*['"](?P<req>[^'"]+)['"]\s*\)
      | import\s*\(\s*['"](?P<dyn>[^'"]+)['"]\s*\)
      | export\s[^'";]*?from\s*['"](?P<exp>[^'"]+)['"]
    )""",
    re.VERBOSE,
)
# Go: 单行 import "x" / import 别名 "x"，以及 import ( ... ) 块内所有 "x"
_GO_LINE_RE = re.compile(r'^\s*(?:import|_\s+)\s+(?:[\w.]+\s+)?"([^"]+)"', re.MULTILINE)
_GO_BLOCK_RE = re.compile(r"import\s*\(([^)]*)\)", re.DOTALL)
_GO_BLOCK_STR_RE = re.compile(r'"([^"]+)"')
# Rust: use a::b::c; / pub use ...; / mod x; / pub mod x;
_RUST_USE_RE = re.compile(r"^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+([\w:]+)", re.MULTILINE)
_RUST_MOD_RE = re.compile(r"^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;", re.MULTILINE)
# Ruby: require 'x' / require_relative 'x'
_RUBY_RE = re.compile(
    r"^\s*require(?:_relative)?\s+['\"]([^'\"]+)['\"]", re.MULTILINE
)


def _line_of(source: str, pos: int) -> int:
    return source.count("\n", 0, pos) + 1


class TsJsRegexExtractor(ImportExtractor):
    language = "tsjs"
    mode = "regex"  # 降级：tree-sitter 不可用时的正则启发式

    def extract(self, rel_path: str, source: str) -> list[RawImport]:
        out: list[RawImport] = []
        for m in _TSJS_RE.finditer(source):
            spec = m.group("from") or m.group("side") or m.group("req") or m.group("dyn") or m.group("exp")
            if spec:
                out.append(
                    RawImport(
                        spec=spec,
                        line=_line_of(source, m.start()),
                        dynamic=m.group("dyn") is not None,
                    )
                )
        return out


class GoRegexExtractor(ImportExtractor):
    language = "go"
    mode = "regex"

    def extract(self, rel_path: str, source: str) -> list[RawImport]:
        out: list[RawImport] = []
        for m in _GO_LINE_RE.finditer(source):
            out.append(RawImport(spec=m.group(1), line=_line_of(source, m.start())))
        for m in _GO_BLOCK_RE.finditer(source):
            base_line = _line_of(source, m.start())
            for sm in _GO_BLOCK_STR_RE.finditer(m.group(1)):
                line = base_line + sm.group(1).count("\n") + sm.start()
                out.append(RawImport(spec=sm.group(1), line=line))
        return out


class RustRegexExtractor(ImportExtractor):
    language = "rust"
    mode = "regex"

    def extract(self, rel_path: str, source: str) -> list[RawImport]:
        out: list[RawImport] = []
        for m in _RUST_USE_RE.finditer(source):
            path = m.group(1)
            # use a::b::{c, d} / use a::b as c -> 取前两段路径前缀
            parts = path.split("::")
            spec = "::".join(parts[:2]) if len(parts) > 1 else parts[0]
            out.append(RawImport(spec=spec, line=_line_of(source, m.start())))
        for m in _RUST_MOD_RE.finditer(source):
            out.append(
                RawImport(spec=f"mod::{m.group(1)}", line=_line_of(source, m.start()))
            )
        return out


class RubyRegexExtractor(ImportExtractor):
    language = "ruby"
    mode = "regex"

    def extract(self, rel_path: str, source: str) -> list[RawImport]:
        out: list[RawImport] = []
        for m in _RUBY_RE.finditer(source):
            relative = "require_relative" in m.group(0)
            out.append(
                RawImport(
                    spec=m.group(1),
                    line=_line_of(source, m.start()),
                    flavor="require_relative" if relative else "require",
                )
            )
        return out


REGEX_EXTRACTORS: dict[str, type[ImportExtractor]] = {
    "tsjs": TsJsRegexExtractor,
    "go": GoRegexExtractor,
    "rust": RustRegexExtractor,
    "ruby": RubyRegexExtractor,
}
