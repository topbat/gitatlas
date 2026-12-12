"""GitAtlas static analyzer：仓库 -> 统一图 IR（ir/v1）+ 指标。

连线全部来自确定性静态解析（stdlib ast / tree-sitter / 正则降级），
origin 恒为 "static"；LLM 禁止连线（docs/ARCHITECTURE.md §0.1 D15）。
"""

from .adapters import STATUS, get_extractor
from .build import build_module_dep_ir
from .ir import (
    IrEdge,
    IrGroup,
    IrNode,
    IR_VERSION,
    build_ir,
    validate_ir,
)
from .layers import classify_layer
from .metrics import compute_metrics, pagerank, tarjan_scc
from .scan import scan_modules
from .tree import build_tree_ir

__version__ = "0.2.0"
ANALYZER_READY = True

__all__ = [
    "ANALYZER_READY",
    "IR_VERSION",
    "STATUS",
    "IrEdge",
    "IrGroup",
    "IrNode",
    "build_ir",
    "build_module_dep_ir",
    "build_tree_ir",
    "classify_layer",
    "compute_metrics",
    "get_extractor",
    "pagerank",
    "scan_modules",
    "tarjan_scc",
    "validate_ir",
]
