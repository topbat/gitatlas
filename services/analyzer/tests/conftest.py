"""共享 fixture：demo-repo 路径与一次性构建的 IR/metrics。"""

from __future__ import annotations

from pathlib import Path

import pytest

from gitatlas_analyzer.build import build_module_dep_ir
from gitatlas_analyzer.tree import build_tree_ir

TESTS_DIR = Path(__file__).resolve().parent
DEMO_REPO = TESTS_DIR / "fixtures" / "demo-repo"

EXPECTED_NODE_IDS = {
    "mod:app",
    "mod:app/svc",
    "mod:app/domain",
    "mod:app/infra",
    "mod:web",
    "mod:web/helpers",
}
EXPECTED_EDGES = {
    ("mod:app", "mod:app/svc"),
    ("mod:app", "mod:app/infra"),
    ("mod:app/svc", "mod:app/domain"),
    ("mod:app/svc", "mod:app/infra"),
    ("mod:app/domain", "mod:app/svc"),
    ("mod:web", "mod:web/helpers"),
}


@pytest.fixture(scope="session")
def demo_repo() -> Path:
    assert DEMO_REPO.is_dir(), f"fixture missing: {DEMO_REPO}"
    return DEMO_REPO


@pytest.fixture(scope="session")
def built(demo_repo: Path) -> tuple[dict, dict]:
    ir, metrics = build_module_dep_ir(
        demo_repo, repo_id=1, commit_sha="deadbeef000"
    )
    return ir, metrics


@pytest.fixture(scope="session")
def tree_built(demo_repo: Path) -> tuple[dict, dict]:
    return build_tree_ir(demo_repo, repo_id=1, commit_sha="deadbeef000")
