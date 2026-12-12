"""仓库扫描：源文件发现 + 模块单元（module unit）归并。

模块粒度（确定性规则）：
- Python：最深含 __init__.py 的祖先目录为一个模块（包）；无任何包祖先的散文件
  自成一个模块（id 为文件路径）。
- TS/JS/Go/Rust/Ruby：源文件所在目录为一个模块；仓库根目录下的散文件各自成模块。

节点 id 统一为 ``mod:<posix 相对路径>``（目录模块无尾斜杠，文件模块带扩展名）。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from .adapters import EXT_TO_LANG

# 大目录/产物目录：一律跳过（分析的是源码，不是依赖与构建产物）
IGNORED_DIR_NAMES = frozenset(
    {
        ".git",
        ".hg",
        ".svn",
        "node_modules",
        "__pycache__",
        ".venv",
        "venv",
        ".mypy_cache",
        ".pytest_cache",
        ".ruff_cache",
        "dist",
        "build",
        "out",
        "target",
        "vendor",
        ".next",
        ".nuxt",
        "coverage",
        ".tox",
        ".eggs",
        "site-packages",
    }
)

LANGS = ("python", "tsjs", "go", "rust", "ruby")


@dataclass
class ModuleUnit:
    id: str  # mod:<posix rel path>
    label: str
    path: str  # posix rel（目录或文件）
    files: list[str] = field(default_factory=list)  # 源文件 posix rel 路径
    langs: set[str] = field(default_factory=set)
    is_file_unit: bool = False

    @property
    def dir(self) -> str:
        """包含目录（文件单元为其所在目录）。"""
        if self.is_file_unit:
            return self.path.rsplit("/", 1)[0] if "/" in self.path else "."
        return self.path


@dataclass
class ScanResult:
    root: Path
    units: dict[str, ModuleUnit] = field(default_factory=dict)
    file_to_unit: dict[str, str] = field(default_factory=dict)  # 源文件 rel posix -> unit id
    unit_of_dir: dict[str, str] = field(default_factory=dict)  # 目录 rel posix -> unit id（目录模块）


def _rel_posix(p: Path, root: Path) -> str:
    return p.relative_to(root).as_posix()


def iter_source_files(root: Path) -> list[tuple[Path, str]]:
    """返回 (绝对路径, 语言) 列表，跳过 IGNORED_DIR_NAMES 与隐藏目录。"""
    out: list[tuple[Path, str]] = []
    for dirpath, files in _walk(root):
        for f in files:
            ext = f.suffix.lower()
            lang = EXT_TO_LANG.get(ext)
            if lang:
                out.append((f, lang))
    return out


def _walk(root: Path):
    """os.walk 的确定性排序版（按名字排序，保证输出可复现）。"""
    stack = [root]
    while stack:
        d = stack.pop()
        try:
            entries = sorted(d.iterdir(), key=lambda p: p.name)
        except OSError:
            continue
        subdirs = []
        files = []
        for e in entries:
            if e.is_dir():
                if e.name.startswith(".") or e.name in IGNORED_DIR_NAMES:
                    continue
                subdirs.append(e)
            elif e.is_file():
                files.append(e)
        yield d, files
        stack.extend(reversed(subdirs))


def scan_modules(root: Path) -> ScanResult:
    result = ScanResult(root=root)
    files_with_lang = iter_source_files(root)

    # 先按语言分组收集，再按各自粒度归并
    py_files: list[tuple[str, str]] = []  # (rel, abs)
    other_files: list[tuple[str, str, str]] = []  # (rel, abs, lang)
    for abspath, lang in files_with_lang:
        rel = _rel_posix(abspath, root)
        if lang == "python":
            py_files.append((rel, str(abspath)))
        else:
            other_files.append((rel, str(abspath), lang))

    _units_python(root, py_files, result)
    _units_by_dir(root, other_files, result)
    return result


def _add_unit(result: ScanResult, unit: ModuleUnit) -> None:
    result.units[unit.id] = unit
    if not unit.is_file_unit:
        result.unit_of_dir[unit.path] = unit.id
    for f in unit.files:
        result.file_to_unit[f] = unit.id


def _units_python(root: Path, py_files: list[tuple[str, str]], result: ScanResult) -> None:
    # 收集所有含 __init__.py 的目录（posix rel）
    package_dirs: set[str] = set()
    for rel, _ in py_files:
        p = Path(rel)
        for ancestor in p.parents[:-1]:  # 去掉 '.' 顶层（Path.parents 最后是 '.'）
            if ancestor != Path("."):
                if (root / ancestor / "__init__.py").exists():
                    package_dirs.add(ancestor.as_posix())

    units: dict[str, ModuleUnit] = {}
    for rel, abspath in py_files:
        p = Path(rel)
        # 最深包祖先
        pkg: str | None = None
        for ancestor in p.parents[:-1]:
            ap = ancestor.as_posix()
            if ap in package_dirs:
                pkg = ap
                break  # p.parents 从最近祖先开始，命中即最深包
        if pkg is None:
            uid = f"mod:{rel}"
            unit = units.get(uid)
            if unit is None:
                unit = ModuleUnit(
                    id=uid,
                    label=p.stem,
                    path=rel,
                    is_file_unit=True,
                )
                units[uid] = unit
            unit.files.append(rel)
            unit.langs.add("python")
        else:
            uid = f"mod:{pkg}"
            unit = units.get(uid)
            if unit is None:
                unit = ModuleUnit(
                    id=uid,
                    label=pkg.rsplit("/", 1)[-1],
                    path=pkg,
                )
                units[uid] = unit
            unit.files.append(rel)
            unit.langs.add("python")

    for uid in sorted(units):
        _add_unit(result, units[uid])


def _units_by_dir(
    root: Path, files: list[tuple[str, str, str]], result: ScanResult
) -> None:
    units: dict[str, ModuleUnit] = {}
    for rel, _abspath, lang in files:
        p = Path(rel)
        parent = p.parent
        if parent == Path("."):
            # 根目录散文件：各自成模块
            uid = f"mod:{rel}"
            unit = units.get(uid)
            if unit is None:
                unit = ModuleUnit(
                    id=uid,
                    label=p.stem,
                    path=rel,
                    is_file_unit=True,
                )
                units[uid] = unit
            unit.files.append(rel)
            unit.langs.add(lang)
        else:
            d = parent.as_posix()
            uid = f"mod:{d}"
            unit = units.get(uid)
            if unit is None:
                unit = ModuleUnit(id=uid, label=d.rsplit("/", 1)[-1], path=d)
                units[uid] = unit
            unit.files.append(rel)
            unit.langs.add(lang)

    for uid in sorted(units):
        _add_unit(result, units[uid])
