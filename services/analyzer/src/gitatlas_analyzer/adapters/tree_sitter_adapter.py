"""tree-sitter 通用适配器：TS/TSX/JS/JSX、Go、Rust、Ruby。

若对应语言 wheel 在本机（Python 3.14）不可安装/不可导入，registry 会自动降级到
regex_fallback 的同名适配器（mode="regex"，confidence 0.6），不会让安装失败阻塞交付。

提取方式：定位语言特定的 import 节点类型，再取其中字符串字面量/路径文本。
这不是逐语言的完整语义解析，但节点类型是 tree-sitter 语法树的确定性产物，
解析出的都是显式 import 语句（confidence 0.9）。
"""

from __future__ import annotations

from typing import Any

from .base import ImportExtractor, RawImport

# ---------------------------------------------------------------------------
# 语言包探测：Python 3.14 wheel 缺失时 ImportError -> 降级 regex（见 registry）
# ---------------------------------------------------------------------------
try:  # pragma: no cover - 视环境而定
    import tree_sitter as _ts
    from tree_sitter import Language, Parser

    _TS_CORE_OK = True
except Exception:  # ImportError 及任何加载失败（abi 兼容问题等）
    _TS_CORE_OK = False

_LANG_IMPORTS: dict[str, tuple[str, str]] = {
    "tsjs": ("tree_sitter_typescript", "language_typescript"),
    "go": ("tree_sitter_go", "language"),
    "rust": ("tree_sitter_rust", "language"),
    "ruby": ("tree_sitter_ruby", "language"),
}


def ts_available(lang: str) -> bool:
    """探测某语言的 tree-sitter 语言包是否真实可用（可导入并可构造 Parser）。"""
    if not _TS_CORE_OK or lang not in _LANG_IMPORTS:
        return False
    try:
        parser = _make_parser(lang)
        # 用一句话真实 parse 一次，确认 abi 兼容
        parser.parse(b"1")
        return True
    except Exception:
        return False


def _make_parser(lang: str) -> Any:
    module_name, func_name = _LANG_IMPORTS[lang]
    import importlib

    mod = importlib.import_module(module_name)
    lang_obj = Language(getattr(mod, func_name)())
    try:
        return Parser(lang_obj)
    except TypeError:  # 旧 API：parser.language = lang
        parser = Parser()
        parser.language = lang_obj  # type: ignore[union-attr]
        return parser


def _walk(root: Any):
    """迭代遍历语法树（避免深表达式触发递归上限）。"""
    stack = [root]
    while stack:
        node = stack.pop()
        yield node
        for child in reversed(node.children):
            stack.append(child)


def _text(node: Any, source: bytes) -> str:
    try:
        return node.text.decode("utf-8", "replace")
    except Exception:
        return source[node.start_byte : node.end_byte].decode("utf-8", "replace")


def _first_string_content(node: Any, source: bytes) -> str | None:
    """在节点子树中找第一个字符串字面量的内容文本。

    不同语法命名不同：TS/JS 为 string_fragment，Python 侧的 Ruby/Rust 等为
    string_content；Go 走 interpreted_string/raw_string 分支（剥引号）。
    """
    for n in _walk(node):
        if n.type in ("string_content", "string_fragment"):
            return _text(n, source)
        if n.type in ("interpreted_string", "raw_string"):
            return _text(n, source).strip('"`')
    return None


class _TreeSitterExtractorBase(ImportExtractor):
    mode = "tree_sitter"

    def __init__(self) -> None:
        self._parser = _make_parser(self.language)

    def extract(self, rel_path: str, source: str) -> list[RawImport]:
        data = source.encode("utf-8")
        try:
            tree = self._parser.parse(data)
        except Exception:
            return []
        out: list[RawImport] = []
        for node in _walk(tree.root_node):
            spec = self._spec_from_node(node, data)
            if spec is not None and spec != "":
                out.append(RawImport(spec=spec, line=node.start_point[0] + 1))
        return out

    def _spec_from_node(self, node: Any, source: bytes) -> str | None:
        raise NotImplementedError


class TsJsTreeSitterExtractor(_TreeSitterExtractorBase):
    """import ... from 'x' / import 'x' / export ... from 'x' / require('x') / import('x')"""

    language = "tsjs"

    def _spec_from_node(self, node: Any, source: bytes) -> str | None:
        t = node.type
        if t in ("import_statement", "export_statement"):
            # export ... from 'x' 才带 source 字符串；普通 export 无 string 子节点
            for child in node.children:
                if child.type == "string":
                    return _first_string_content(child, source)
            return None
        if t == "call_expression":
            fn = node.child_by_field_name("function")
            if fn is not None and _text(fn, source) in ("require", "import"):
                args = node.child_by_field_name("arguments")
                if args is not None:
                    spec = _first_string_content(args, source)
                    if spec is not None and _text(fn, source) == "import":
                        # 动态 import('x')：confidence 降为 0.6
                        return spec
                    return spec
            return None
        return None


class GoTreeSitterExtractor(_TreeSitterExtractorBase):
    """import "path" 与 import ( ... "path" ) 块内的 import_spec。"""

    language = "go"

    def _spec_from_node(self, node: Any, source: bytes) -> str | None:
        if node.type == "import_spec":
            for child in node.children:
                if child.type in ("interpreted_string", "raw_string"):
                    return _text(child, source).strip('"`')
        return None


class RustTreeSitterExtractor(_TreeSitterExtractorBase):
    """use crate::a::b; / use self::x; / use super::y; / mod z;（mod 声明为子模块引用）。

    use 的路径参数取整段文本再按 :: 切分（tree-sitter 负责精确定位语句，
    路径文本的切分是确定性的字符串操作，仍属显式解析）。
    """

    language = "rust"

    def _spec_from_node(self, node: Any, source: bytes) -> str | None:
        if node.type == "use_declaration":
            arg = node.child_by_field_name("argument")
            if arg is None:
                # 无 argument 命名字段时取 use 关键字后的第一个子节点
                for child in node.children:
                    if child.type not in ("use", ";"):
                        arg = child
                        break
            if arg is None:
                return None
            text = _text(arg, source).strip().rstrip(";").strip()
            # 取最外层路径前缀：use a::b::{c, d} / use a::b as c -> 取 a::b
            prefix = text.split("::", 1)[0]
            head = f"{prefix}::{text[len(prefix) + 2 :].split('::', 1)[0]}" if "::" in text else prefix
            if head.endswith("{") or "{" in head:
                head = head.split("{", 1)[0].rstrip(":")
            return head
        if node.type == "mod_item":
            # mod foo; -> 相对子模块引用（foo.rs 或 foo/mod.rs）
            name = node.child_by_field_name("name")
            if name is not None:
                return f"mod::{_text(name, source)}"
        return None


class RubyTreeSitterExtractor(_TreeSitterExtractorBase):
    """require 'a/b' / require_relative 'a/b'（call 节点）。flavor 记录语句变体。"""

    language = "ruby"

    def extract(self, rel_path: str, source: str) -> list[RawImport]:
        data = source.encode("utf-8")
        try:
            tree = self._parser.parse(data)
        except Exception:
            return []
        out: list[RawImport] = []
        for node in _walk(tree.root_node):
            if node.type != "call":
                continue
            method = node.child_by_field_name("method")
            if method is None:
                continue
            name = _text(method, data)
            if name not in ("require", "require_relative"):
                continue
            args = node.child_by_field_name("arguments")
            if args is None:
                continue
            spec = _first_string_content(args, data)
            if spec:
                out.append(
                    RawImport(
                        spec=spec,
                        line=node.start_point[0] + 1,
                        flavor=name,
                    )
                )
        return out

    def _spec_from_node(self, node: Any, source: bytes) -> str | None:
        return None  # flavor 需要方法名，改在 extract() 内处理


EXTRACTORS: dict[str, type[_TreeSitterExtractorBase]] = {
    "tsjs": TsJsTreeSitterExtractor,
    "go": GoTreeSitterExtractor,
    "rust": RustTreeSitterExtractor,
    "ruby": RubyTreeSitterExtractor,
}
