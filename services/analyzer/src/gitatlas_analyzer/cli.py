"""CLI：python -m gitatlas_analyzer.cli <repo-path> --out out.json --type module_dep|tree

输出 JSON：{ir, metrics}。渲染前自校验（ir.ts zod schema 的 Python 等价断言）。
无 LLM 调用；连线全部来自确定性静态解析（origin="static"）。
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

from .adapters import STATUS, get_extractor
from .build import build_module_dep_ir
from .ir import validate_ir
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="gitatlas-analyzer",
        description="GitAtlas static analyzer: repo -> diagram IR (module_dep | tree)",
    )
    parser.add_argument("repo", help="path to the repository to analyze")
    parser.add_argument("--out", default="out.json", help="output JSON path")
    parser.add_argument(
        "--type",
        dest="diagram_type",
        choices=("module_dep", "tree"),
        default="module_dep",
        help="diagram type (default: module_dep)",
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

    repo = Path(args.repo).resolve()
    if not repo.is_dir():
        print(f"error: repo path not found: {repo}", file=sys.stderr)
        return 2

    _ensure_adapters_initialized()
    commit_sha = args.commit_sha or _git_commit_sha(repo)

    if args.diagram_type == "tree":
        ir, metrics = build_tree_ir(repo, args.repo_id, commit_sha)
    else:
        ir, metrics = build_module_dep_ir(repo, args.repo_id, commit_sha)

    errors = validate_ir(ir)
    if errors:
        print("IR validation failed (python mirror of ir.ts zod schema):", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 3

    out_path = Path(args.out)
    out_path.write_text(
        json.dumps({"ir": ir, "metrics": metrics}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    n_cycles = len(metrics.get("circles", []))
    print(
        f"[gitatlas-analyzer] {args.diagram_type}: nodes={len(ir['nodes'])} "
        f"edges={len(ir['edges'])} groups={len(ir['groups'])} cycles={n_cycles}"
    )
    print(f"[gitatlas-analyzer] IR OK (ir/v1) -> {out_path}")
    if args.report_adapters:
        for lang, mode in sorted(STATUS.modes.items()):
            ts = STATUS.tree_sitter_available.get(lang)
            note = "" if ts else " (degraded: tree-sitter wheel unavailable)"
            print(f"[gitatlas-analyzer] adapter {lang}: mode={mode}{note}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
