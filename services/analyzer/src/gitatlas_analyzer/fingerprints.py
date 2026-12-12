"""框架指纹（时序图用）：入口文件 / 路由 / 外部 HTTP 调用 / SQL 调用。

全部确定性规则（ast + 正则），无 LLM、无网络（docs/DIAGRAMS.md §1 图 5：
「入口点 + L1 调用链 + 框架指纹」的静态信号部分）：

- 入口：文件名词根 ∈ layers.ENTRY_FILE_STEMS（main/app/cli/index/server/...）；
- 路由（api 起点）：
  * Python 经 ast 识别 ``@<obj>.<method>(...)`` 装饰器（FastAPI/Flask；
    ``@app.route`` 取 methods= kwarg 的首个方法，缺省 GET）；
  * TS/JS 经正则识别 ``app.get("/x", ...)`` / ``router.post(...)``（Express/Koa 风格）；
- 外部 HTTP 调用点：httpx/requests/aiohttp/urllib.request/urllib3 的
  .get/.post/... 调用；fetch(...) 与 axios(...)/axios.get(...)；
- SQL 调用点：.execute/.query/.fetchone/.scalars 等 DB-API/ORM 形态
  （仅用于把进入 infra 文件的边标注为 sql 类型）。
"""

from __future__ import annotations

import ast
import re
from bisect import bisect_right
from dataclasses import dataclass

from .layers import ENTRY_FILE_STEMS

ENTRY_EXTS = frozenset({"py", "ts", "tsx", "js", "jsx", "mjs", "cjs"})


@dataclass(frozen=True)
class RouteSite:
    """一处路由指纹：HTTP 方法 + 路径 + 行号。"""

    method: str
    path: str
    line: int


@dataclass(frozen=True)
class CallSite:
    """一处调用点指纹：kind ∈ {http, sql}。"""

    kind: str
    detail: str
    line: int


def is_entry_file(rel: str) -> bool:
    """入口文件判定（文件名词根 + 源码扩展名，确定性）。"""
    name = rel.replace("\\", "/").rsplit("/", 1)[-1].lower()
    if "." not in name:
        return False
    stem, _, ext = name.rpartition(".")
    return ext in ENTRY_EXTS and stem in ENTRY_FILE_STEMS


# ---------------------------------------------------------------------------
# 路由指纹
# ---------------------------------------------------------------------------

_HTTP_DECOR_ATTRS = frozenset(
    {"get", "post", "put", "patch", "delete", "options", "head", "route", "api_route"}
)


def find_py_routes(rel: str, source: str) -> list[RouteSite]:
    """Python 路由装饰器（ast）：@app.get("/x") / @router.post(...) / @app.route(...)。"""
    try:
        tree = ast.parse(source, filename=rel)
    except SyntaxError:
        return []
    sites: list[RouteSite] = []
    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for dec in node.decorator_list:
            call = dec if isinstance(dec, ast.Call) else None
            func = call.func if call is not None else dec
            if not (isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name)):
                continue
            attr = func.attr.lower()
            if attr not in _HTTP_DECOR_ATTRS:
                continue
            method = "GET" if attr in ("route", "api_route") else attr.upper()
            path = ""
            if call is not None:
                if call.args and isinstance(call.args[0], ast.Constant) and isinstance(
                    call.args[0].value, str
                ):
                    path = call.args[0].value
                for kw in call.keywords:
                    if kw.arg == "methods" and isinstance(kw.value, (ast.List, ast.Tuple)):
                        ms = [
                            e.value
                            for e in kw.value.elts
                            if isinstance(e, ast.Constant) and isinstance(e.value, str)
                        ]
                        if ms:
                            method = ms[0].upper()
            sites.append(RouteSite(method=method, path=path, line=dec.lineno))
    return sorted(sites, key=lambda s: (s.line, s.method, s.path))


_TS_ROUTE_RE = re.compile(
    r"""\b(?:app|router)\s*\.\s*(get|post|put|patch|delete|all)\s*\(\s*["'`]([^"'`]+)["'`]""",
    re.IGNORECASE,
)


def find_ts_routes(rel: str, source: str) -> list[RouteSite]:
    """TS/JS 路由调用（正则）：app.get("/x", handler) / router.post(...)。"""
    starts = _line_starts(source)
    sites = [
        RouteSite(method=m.group(1).upper(), path=m.group(2), line=_line_of(starts, m.start()))
        for m in _TS_ROUTE_RE.finditer(source)
    ]
    return sorted(sites, key=lambda s: (s.line, s.method, s.path))


# ---------------------------------------------------------------------------
# 外部调用 / SQL 指纹
# ---------------------------------------------------------------------------

_PY_HTTP_RE = re.compile(
    r"\b(?:httpx|requests|aiohttp|urllib3|urllib\.request)\s*\.\s*"
    r"(?:get|post|put|patch|delete|head|options|request|urlopen)\s*\("
)
_TS_HTTP_RE = re.compile(r"\b(?:fetch|axios)(?:\s*\.\s*\w+)?\s*\(")
_PY_SQL_RE = re.compile(
    r"\.\s*(?:execute|executemany|executescript|query|fetchone|fetchall|scalars|run)\s*\("
)
_TS_SQL_RE = re.compile(r"\.\s*(?:query|raw|execute)\s*\(")


def find_calls(rel: str, source: str, lang: str) -> list[CallSite]:
    """文件内的外部 HTTP / SQL 调用点（带行号，确定性）。"""
    starts = _line_starts(source)
    if lang == "python":
        http_re, sql_re = _PY_HTTP_RE, _PY_SQL_RE
    else:
        http_re, sql_re = _TS_HTTP_RE, _TS_SQL_RE
    out: list[CallSite] = []
    for m in http_re.finditer(source):
        out.append(CallSite(kind="http", detail=m.group(0).strip(), line=_line_of(starts, m.start())))
    for m in sql_re.finditer(source):
        out.append(CallSite(kind="sql", detail=m.group(0).strip(), line=_line_of(starts, m.start())))
    return sorted(out, key=lambda c: (c.line, c.kind, c.detail))


# ---------------------------------------------------------------------------
# 行号工具（正则命中位置 -> 1-based 行号）
# ---------------------------------------------------------------------------


def _line_starts(source: str) -> list[int]:
    starts = [0]
    for i, ch in enumerate(source):
        if ch == "\n":
            starts.append(i + 1)
    return starts


def _line_of(starts: list[int], pos: int) -> int:
    return bisect_right(starts, pos)
