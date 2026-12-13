"""CLI：python -m gitatlas_analyzer.cli <repo-path> --out out.json
    --type module_dep|tree|component|sequence
    [--module <dir>] [--depth N]        # component 专用
    [--diff ir1.json ir2.json]          # 图 diff（忽略 repo）

输出 JSON：{ir, metrics}（sequence 另含顶层 steps；diff 模式输出 {diff}）。
渲染前自校验（ir.ts zod schema 的 Python 等价断言）。
无 LLM 调用；连线全部来自确定性静态解析（origin="static"）。
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

from .adapters import STATUS, get_extractor
from .build import build_module_dep_ir
from .component import build_component_ir
from .diff import diff_ir
from .ir import validate_ir
from .sequence import build_sequence_ir
from .tree import build_tree_ir


def _git_commit_sha(repo: Path) -> str:
    try:
        out = subprocess.run(
            ["git", "-C", str(repo), "rev-parse", "HEAD"],
            capture_output=True,
            text=True,
            timeout=10,
            check=True,
        )
        sha = out.stdout.strip()
        if len(sha) >= 7:
            return sha
    except Exception:
        pass
    return "unknown"  # 非仓库 / 无 git：占位（满足 IR commitSha min(7)）


def _ensure_adapters_initialized() -> None:
    # 触发各语言适配器探测，填充 STATUS（供 --report-adapters 与降级标注）
    for lang in ("python", "tsjs", "go", "rust", "ruby"):
        get_extractor(lang)


def _load_ir_file(path: Path) -> tuple[dict[str, Any] | None, str]:
    """读取 IR JSON；兼容 {ir, metrics} 包装与裸 IR 文档两种形态。"""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return None, f"cannot read IR file {path}: {exc}"
    if isinstance(data, dict) and isinstance(data.get("ir"), dict):
        data = data["ir"]
    if not (
        isinstance(data, dict)
        and isinstance(data.get("nodes"), list)
        and isinstance(data.get("edges"), list)
    ):
        return None, f"{path}: not an IR document (need nodes/edges arrays)"
    return data, ""


def _run_diff(args: argparse.Namespace) -> int:
    ir1, err1 = _load_ir_file(Path(args.diff[0]))
    if ir1 is None:
        print(f"error: {err1}", file=sys.stderr)
        return 2
    ir2, err2 = _load_ir_file(Path(args.diff[1]))
    if ir2 is None:
        print(f"error: {err2}", file=sys.stderr)
        return 2
    result = diff_ir(ir1, ir2)
    out_path = Path(args.out)
    out_path.write_text(
        json.dumps({"diff": result}, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        f"[gitatlas-analyzer] diff: nodes +{len(result['added_nodes'])}/"
        f"-{len(result['removed_nodes'])}, edges +{len(result['added_edges'])}/"
        f"-{len(result['removed_edges'])}, moved={len(result['moved'])}"
    )
    print(f"[gitatlas-analyzer] diff OK -> {out_path}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="gitatlas-analyzer",
        description=(
            "GitAtlas static analyzer: repo -> diagram IR "
            "(module_dep | tree | component | sequence) or IR diff"
        ),
    )
    parser.add_argument(
        "repo", nargs="?", default=None, help="path to the repository to analyze"
    )
    parser.add_argument("--out", default="out.json", help="output JSON path")
    parser.add_argument(
        "--type",
        dest="diagram_type",
        choices=("module_dep", "tree", "component", "sequence"),
        default="module_dep",
        help="diagram type (default: module_dep)",
    )
    parser.add_argument(
        "--module",
        default=None,
        help="component: scope to a module dir (repo-relative posix path, e.g. app)",
    )
    parser.add_argument(
        "--depth",
        type=int,
        default=0,
        help="component: recursion levels below the module dir (0 = unlimited)",
    )
    parser.add_argument(
        "--diff",
        nargs=2,
        metavar=("IR1", "IR2"),
        default=None,
        help="diff two IR JSON documents (repo positional is ignored)",
    )
    parser.add_argument("--repo-id", type=int, default=0, help="repo id for the IR")
    parser.add_argument(
        "--commit-sha", default=None, help="commit sha (default: git rev-parse HEAD)"
    )
    parser.add_argument(
        "--report-adapters",
        action="store_true",
        help="print per-language adapter mode (tree_sitter/regex degraded)",
    )
    args = parser.parse_args(argv)

    if args.diff:
        return _run_diff(args)

    if args.repo is None:
        parser.error("repo is required unless --diff")
        return 2  # pragma: no cover（parser.error 直接退出）

    repo = Path(args.repo).resolve()
    if not repo.is_dir():
        print(f"error: repo path not found: {repo}", file=sys.stderr)
        return 2

    _ensure_adapters_initialized()
    commit_sha = args.commit_sha or _git_commit_sha(repo)

    steps: list[dict[str, Any]] | None = None
    if args.diagram_type == "tree":
        ir, metrics = build_tree_ir(repo, args.repo_id, commit_sha)
    elif args.diagram_type == "component":
        ir, metrics = build_component_ir(
            repo, args.repo_id, commit_sha, module=args.module, depth=args.depth
        )
    elif args.diagram_type == "sequence":
        ir, steps, metrics = build_sequence_ir(repo, args.repo_id, commit_sha)
    else:
        ir, metrics = build_module_dep_ir(repo, args.repo_id, commit_sha)

    errors = validate_ir(ir)
    if errors:
        print("IR validation failed (python mirror of ir.ts zod schema):", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 3

    payload: dict[str, Any] = {"ir": ir, "metrics": metrics}
    if steps is not None:
        # 时序步骤走顶层 steps（TS 契约不变：zod 非严格模式剥离边上的 seq 键）
        payload["steps"] = steps
    encoded = json.dumps(payload, ensure_ascii=False, indent=2)
    to_stdout = args.out == "-"
    if to_stdout:
        # 迁移门禁/脚本用：JSON 走 stdout，人读日志走 stderr，互不污染
        sys.stdout.write(encoded + "\n")
        sys.stdout.flush()

        def log(message: str) -> None:
            print(message, file=sys.stderr)
    else:
        out_path = Path(args.out)
        out_path.write_text(encoded, encoding="utf-8")

        def log(message: str) -> None:
            print(message)

    n_cycles = len(metrics.get("circles", []))
    extra = f" steps={len(steps)}" if steps is not None else ""
    log(
        f"[gitatlas-analyzer] {args.diagram_type}: nodes={len(ir['nodes'])} "
        f"edges={len(ir['edges'])} groups={len(ir['groups'])} cycles={n_cycles}{extra}"
    )
    for w in metrics.get("warnings", []):
        log(f"[gitatlas-analyzer] warning: {w}")
    log("[gitatlas-analyzer] IR OK (ir/v1) -> " + ("<stdout>" if to_stdout else args.out))
    if args.report_adapters:
        for lang, mode in sorted(STATUS.modes.items()):
            ts = STATUS.tree_sitter_available.get(lang)
            note = "" if ts else " (degraded: tree-sitter wheel unavailable)"
            log(f"[gitatlas-analyzer] adapter {lang}: mode={mode}{note}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
