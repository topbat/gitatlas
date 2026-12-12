"""import 规约符 → 模块单元 id 的解析（确定性，无 LLM）。

resolve_* 返回 (unit_id | None, heuristic: bool)：
- None 表示外部依赖或无法定位（不建内部边）；
- heuristic=True 表示解析过程含名字匹配启发（confidence 降为 0.6），如
  Go 无 go.mod 时的后缀匹配、Ruby 顶层 require 的内部命中。
"""

from __future__ import annotations

import posixpath
from pathlib import Path
from typing import TYPE_CHECKING

from .adapters.base import PythonImport, RawImport
from .scan import ScanResult

if TYPE_CHECKING:  # 仅类型标注用，避免循环导入
    from .aliases import ResolveContext

_TS_EXTS = (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs")
_TS_INDEX = tuple(f"/index{e}" for e in _TS_EXTS)


def _parts(rel: str) -> list[str]:
    return [p for p in rel.split("/") if p not in ("", ".")]


def deepest_unit_for_package(scan: ScanResult, dir_rel: str) -> str | None:
    """workspace 包根 -> 包内主模块：优先包根自身，其次唯一子模块，
    再按 src/lib 约定，最后回退到祖先查找。"""
    uid = scan.unit_of_dir.get(dir_rel)
    if uid is not None:
        return uid
    prefix = dir_rel + "/"
    subs = [d for d in scan.unit_of_dir if d.startswith(prefix)]
    if len(subs) == 1:
        return scan.unit_of_dir[subs[0]]
    for preferred in ("src", "lib"):
        d = f"{dir_rel}/{preferred}"
        if d in scan.unit_of_dir:
            return scan.unit_of_dir[d]
    return deepest_unit_for_dir(scan, dir_rel)


def deepest_unit_for_dir(scan: ScanResult, dir_rel: str) -> str | None:
    """从 dir_rel 向上找最近的目录模块（含自身）。dir_rel 为 '' 或 '.' 表示仓库根。"""
    parts = _parts(dir_rel)
    for i in range(len(parts), 0, -1):
        cand = "/".join(parts[:i])
        uid = scan.unit_of_dir.get(cand)
        if uid is not None:
            return uid
    return None


# ---------------------------------------------------------------------------
# Python
# ---------------------------------------------------------------------------

def _py_package_parts(scan: ScanResult, file_rel: str) -> list[str]:
    uid = scan.file_to_unit[file_rel]
    unit = scan.units[uid]
    base = unit.path if not unit.is_file_unit else unit.dir
    return _parts(base)


def _resolve_dotted(scan: ScanResult, parts: list[str]) -> str | None:
    """点分模块路径 → 最深命中：先试目录模块，再试同名 .py 文件模块，逐级上溯。"""
    for i in range(len(parts), 0, -1):
        prefix = parts[:i]
        d = "/".join(prefix)
        uid = scan.unit_of_dir.get(d)
        if uid is not None:
            return uid
        f = d + ".py"
        uid = scan.file_to_unit.get(f)
        if uid is not None:
            return uid
    return None


def resolve_python(
    imp: PythonImport, file_rel: str, scan: ScanResult
) -> tuple[str | None, bool]:
    """ast 产物解析。相对导入 level 按 PEP 328 对齐到所在包。"""
    pkg_parts = _py_package_parts(scan, file_rel)
    if imp.kind == "import":
        # 点分模块路径 -> 路径段（"a.b.c" -> ["a","b","c"]）
        parts = (imp.module or "").split(".")
        return _resolve_dotted(scan, [p for p in parts if p]), False

    # from 语句
    if imp.level > 0:
        ups = imp.level - 1
        base = pkg_parts[: len(pkg_parts) - ups] if ups else pkg_parts
        if imp.module:
            parts = base + [p for p in imp.module.split(".") if p]
            return _resolve_dotted(scan, parts), False
        # from . import a, b：a/b 为当前包的子模块
        for name in imp.names:
            if name == "*":
                continue
            uid = _resolve_dotted(scan, base + [name])
            if uid is not None and uid != scan.file_to_unit.get(file_rel):
                return uid, False
        return None, False

    parts = [p for p in (imp.module or "").split(".") if p]
    # from x.y import z：z 可能是子模块 x.y.z，也可能是 x.y 里的符号
    first_name = next((n for n in imp.names if n != "*"), None)
    if first_name is not None:
        hit = _resolve_dotted(scan, parts + [first_name])
        if hit is not None:
            return hit, False
    return _resolve_dotted(scan, parts), False


# ---------------------------------------------------------------------------
# TS / JS
# ---------------------------------------------------------------------------

_TS_EXT_MAP = {".js": ".ts", ".mjs": ".mts", ".cjs": ".cts", ".jsx": ".tsx"}


def _probe_candidates(scan: ScanResult, rel: str) -> str | None:
    """rel 路径（无扩展名或有扩展名） -> 命中的模块单元 id；逐级上溯。"""
    parts = _parts(rel)
    for i in range(len(parts), 0, -1):
        cand = "/".join(parts[:i])
        uid = scan.unit_of_dir.get(cand)
        if uid is not None:
            return uid
        for ext in _TS_EXTS:
            uid = scan.file_to_unit.get(cand + ext)
            if uid is not None:
                return uid
        for idx in _TS_INDEX:
            uid = scan.file_to_unit.get(cand + idx)
            if uid is not None:
                return uid
        # TS ESM 约定：源码里写 "./server.js" 实际指向 "./server.ts"
        stem, ext = posixpath.splitext(cand)
        if ext in _TS_EXT_MAP:
            for ts_ext in (_TS_EXT_MAP[ext], ".tsx"):
                uid = scan.file_to_unit.get(stem + ts_ext)
                if uid is not None:
                    return uid
    return None


def resolve_tsjs(
    spec: str,
    file_rel: str,
    scan: ScanResult,
    ctx: "ResolveContext | None" = None,
) -> tuple[str | None, bool]:
    if spec.startswith("."):
        base = posixpath.dirname(file_rel)
        target = posixpath.normpath(posixpath.join(base, spec))
        return _probe_candidates(scan, target), False

    if ctx is not None:
        # 1) workspace 包名（显式声明）：@gitatlas/db 或 @gitatlas/db/src/x
        pkg_dir = _workspace_match(ctx, spec)
        if pkg_dir is not None:
            uid = _probe_candidates(scan, pkg_dir)
            if uid is not None:
                return uid, False
            return deepest_unit_for_package(scan, pkg_dir), False
        # 2) tsconfig paths 别名（显式声明）：@/* -> <project>/src/*
        hit = _alias_match(ctx, file_rel, spec, scan)
        if hit is not None:
            return hit, False
    return None, False  # 其余裸包名：外部依赖


def _workspace_match(ctx: "ResolveContext", spec: str) -> str | None:
    if spec in ctx.workspace_dirs:
        return ctx.workspace_dirs[spec]
    # 带子路径：最长包名优先
    for name in sorted(ctx.workspace_dirs, key=len, reverse=True):
        if spec.startswith(name + "/"):
            sub = spec[len(name) + 1 :]
            return posixpath.join(ctx.workspace_dirs[name], sub)
    return None


def _alias_match(
    ctx: "ResolveContext", file_rel: str, spec: str, scan: ScanResult
) -> str | None:
    for project_rel, alias, targets in ctx.ts_aliases:
        if not file_rel.startswith(project_rel + "/"):
            continue
        if alias.endswith("*"):
            prefix = alias[:-1]
            if not spec.startswith(prefix):
                continue
            rest = spec[len(prefix) :]
            for t in targets:
                tdir = t[:-1] + rest if t.endswith("*") else t + "/" + rest
                uid = _probe_candidates(scan, tdir)
                if uid is not None:
                    return uid
        elif spec == alias:
            for t in targets:
                uid = _probe_candidates(scan, t)
                if uid is not None:
                    return uid
    return None


# ---------------------------------------------------------------------------
# Go
# ---------------------------------------------------------------------------

def read_go_module(root: Path) -> str | None:
    gomod = root / "go.mod"
    if not gomod.is_file():
        return None
    try:
        for line in gomod.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if line.startswith("module "):
                return line[len("module ") :].strip()
    except OSError:
        return None
    return None


def resolve_go(
    spec: str, file_rel: str, scan: ScanResult, go_module: str | None
) -> tuple[str | None, bool]:
    if go_module and spec.startswith(go_module):
        rel = spec[len(go_module) :].lstrip("/")
        if not rel:
            return None, False
        uid = deepest_unit_for_dir(scan, rel)
        return uid, False
    # 无 go.mod（或路径不在本 module 内）：最长后缀启发式
    best: tuple[int, str] | None = None
    for d, uid in scan.unit_of_dir.items():
        if spec == d or spec.endswith("/" + d):
            if best is None or len(d) > best[0]:
                best = (len(d), uid)
    if best is not None:
        return best[1], True  # 启发式：confidence 0.6
    return None, False


# ---------------------------------------------------------------------------
# Rust
# ---------------------------------------------------------------------------

def resolve_rust(spec: str, file_rel: str, scan: ScanResult) -> tuple[str | None, bool]:
    crate_root = "src" if (scan.root / "src").is_dir() else ""
    head, _, rest = spec.partition("::")

    if head == "mod":
        # mod foo; 声明：相对所在文件目录的子模块
        base = posixpath.dirname(file_rel)
        cand = posixpath.join(base, rest) if rest else base
        uid = _resolve_rust_candidate(scan, cand)
        if uid is not None:
            return uid, False
        return None, False

    if head in ("crate", "self", "super"):
        if head == "crate":
            base = crate_root
        elif head == "self":
            base = posixpath.dirname(file_rel)
        else:  # super
            base = posixpath.dirname(posixpath.dirname(file_rel))
        cand = posixpath.join(base, rest) if rest else base
        uid = _resolve_rust_candidate(scan, cand)
        if uid is not None:
            return uid, False
        return None, False

    return None, False  # 外部 crate


def _resolve_rust_candidate(scan: ScanResult, cand: str) -> str | None:
    cand = posixpath.normpath(cand)
    if cand in (".", ""):
        return None
    uid = scan.unit_of_dir.get(cand)
    if uid is not None:
        return uid
    for suffix in (".rs", "/mod.rs"):
        uid = scan.file_to_unit.get(cand + suffix)
        if uid is not None:
            return uid
    return deepest_unit_for_dir(scan, cand)


# ---------------------------------------------------------------------------
# Ruby
# ---------------------------------------------------------------------------

def resolve_ruby(spec: str, file_rel: str, scan: ScanResult, relative: bool) -> tuple[str | None, bool]:
    if relative:
        base = posixpath.dirname(file_rel)
        cand = posixpath.normpath(posixpath.join(base, spec))
        uid = _resolve_ruby_candidate(scan, cand)
        if uid is not None:
            return uid, False
        return None, False
    # 顶层 require：内部命中按启发式计（0.6）
    cand = spec
    uid = _resolve_ruby_candidate(scan, cand)
    if uid is not None:
        return uid, True
    return None, False


def _resolve_ruby_candidate(scan: ScanResult, cand: str) -> str | None:
    uid = scan.unit_of_dir.get(cand)
    if uid is not None:
        return uid
    uid = scan.file_to_unit.get(cand + ".rb")
    if uid is not None:
        return uid
    return deepest_unit_for_dir(scan, cand)


def resolve_raw(
    imp: RawImport,
    file_rel: str,
    scan: ScanResult,
    go_module: str | None,
    ctx: "ResolveContext | None" = None,
) -> tuple[str | None, bool]:
    """按源文件语言分发 RawImport（tsjs/go/rust/ruby）。"""
    lang = _file_lang(file_rel)
    if lang == "tsjs":
        return resolve_tsjs(imp.spec, file_rel, scan, ctx)
    if lang == "go":
        return resolve_go(imp.spec, file_rel, scan, go_module)
    if lang == "rust":
        return resolve_rust(imp.spec, file_rel, scan)
    if lang == "ruby":
        return resolve_ruby(
            imp.spec, file_rel, scan, relative=imp.flavor == "require_relative"
        )
    return None, False


# 文件扩展名 -> 语言（resolve 分发用）
_LANG_OF_EXT = {
    ".ts": "tsjs", ".tsx": "tsjs", ".js": "tsjs", ".jsx": "tsjs",
    ".mjs": "tsjs", ".cjs": "tsjs",
    ".go": "go", ".rs": "rust", ".rb": "ruby",
}


def _file_lang(file_rel: str) -> str:
    ext = posixpath.splitext(file_rel)[1].lower()
    return _LANG_OF_EXT.get(ext, "")
