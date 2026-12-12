"""TS/JS 裸说明符的确定性解析上下文（全部来自显式声明，无启发猜测）：

- pnpm/npm workspace：pnpm-workspace.yaml 的 packages 列表（或 package.json
  "workspaces"），每个包的 package.json "name" -> 包目录。
- tsconfig.json compilerOptions.paths：别名前缀 -> 相对目标目录（如 "@/*": ["./src/*"]）。

这两类映射是仓库显式声明的，因此经它们解析出的边 confidence 仍为 0.9（显式口径）。
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class ResolveContext:
    root: Path
    workspace_dirs: dict[str, str] = field(default_factory=dict)  # 包名 -> rel dir
    # (项目目录 rel, 别名前缀, [目标 rel 前缀])；前缀含尾部 "*" 表示通配
    ts_aliases: list[tuple[str, str, list[str]]] = field(default_factory=list)


def _workspace_globs(root: Path) -> list[str]:
    globs: list[str] = []
    pkg_json = root / "package.json"
    if pkg_json.is_file():
        try:
            data = json.loads(pkg_json.read_text(encoding="utf-8"))
            ws = data.get("workspaces")
            if isinstance(ws, list):
                globs.extend(g for g in ws if isinstance(g, str))
            elif isinstance(ws, dict):
                globs.extend(
                    g for g in ws.get("packages", []) if isinstance(g, str)
                )
        except (OSError, json.JSONDecodeError):
            pass
    pnpm_ws = root / "pnpm-workspace.yaml"
    if pnpm_ws.is_file() and not globs:
        # 最小 yaml 解析：仅支持 "packages:" 下的 "- glob" 列表（pnpm 标准写法）
        in_packages = False
        try:
            for raw in pnpm_ws.read_text(encoding="utf-8").splitlines():
                line = raw.rstrip()
                if line == "packages:":
                    in_packages = True
                    continue
                if in_packages:
                    s = line.strip()
                    if s.startswith("- "):
                        globs.append(s[2:].strip().strip("'\""))
                    elif s and not s.startswith("#"):
                        in_packages = False
        except OSError:
            pass
    return globs


def _package_name(d: Path) -> str | None:
    pj = d / "package.json"
    if not pj.is_file():
        return None
    try:
        data = json.loads(pj.read_text(encoding="utf-8"))
        name = data.get("name")
        return name if isinstance(name, str) and name else None
    except (OSError, json.JSONDecodeError):
        return None


def _rel(root: Path, p: Path) -> str:
    return p.relative_to(root).as_posix().replace("\\", "/")


def _iter_tsconfigs(root: Path):
    for dirpath, files in _walk_sorted(root):
        for f in files:
            if f.name.startswith("tsconfig") and f.suffix == ".json":
                yield f


def _walk_sorted(d: Path):
    stack = [d]
    while stack:
        cur = stack.pop()
        try:
            entries = sorted(cur.iterdir(), key=lambda p: p.name)
        except OSError:
            continue
        subdirs, files = [], []
        for e in entries:
            if e.is_dir():
                if e.name.startswith(".") or e.name in ("node_modules",):
                    continue
                subdirs.append(e)
            elif e.is_file():
                files.append(e)
        yield cur, files
        stack.extend(reversed(subdirs))


def load_resolve_context(root: Path) -> ResolveContext:
    ctx = ResolveContext(root=root)
    for pattern in _workspace_globs(root):
        base = root / pattern
        parents = base.parents if "*" not in pattern else [root]
        # 直接 glob（支持 apps/* 形式）
        try:
            matches = sorted(root.glob(pattern))
        except (OSError, ValueError):
            matches = []
        for m in matches:
            if m.is_dir():
                name = _package_name(m)
                if name:
                    ctx.workspace_dirs[name] = _rel(root, m)
    # tsconfig paths
    for tsconfig in _iter_tsconfigs(root):
        try:
            data = json.loads(tsconfig.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        paths = (data.get("compilerOptions") or {}).get("paths")
        if not isinstance(paths, dict):
            continue
        project_rel = _rel(root, tsconfig.parent)
        for alias, targets in paths.items():
            if not isinstance(alias, str) or not isinstance(targets, list):
                continue
            target_rels = []
            for t in targets:
                if not isinstance(t, str):
                    continue
                tr = _rel(root, (tsconfig.parent / t).resolve())
                target_rels.append(tr)
            if target_rels:
                ctx.ts_aliases.append((project_rel, alias, target_rels))
    # 长前缀优先
    ctx.ts_aliases.sort(key=lambda a: -len(a[1].rstrip("*")))
    return ctx
