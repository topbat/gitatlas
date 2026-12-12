"""语言适配器基类与注册表。

置信度口径（任务书）：真实语法解析出的显式 import = 0.9；降级正则启发式 = 0.6；
动态 import / 纯启发式解析 = 0.6。所有连线均 origin="static"（LLM 禁止连线，D15）。

每个适配器在构造时探测运行环境（tree-sitter 语言包是否可导入），
不可用则自动降级为正则启发式，绝不阻塞整体交付。
"""

from __future__ import annotations

import abc
from dataclasses import dataclass, field


@dataclass(frozen=True)
class RawImport:
    """一次 import 语句的原始记录（解析产物，尚未解析为模块节点）。"""

    spec: str
    line: int
    dynamic: bool = False  # 动态 import（JS import()）；confidence 降为 0.6
    flavor: str = ""  # 语言内变体，如 Ruby 的 "require" / "require_relative"

    @property
    def confidence(self) -> float:
        return 0.6 if self.dynamic else 0.9


@dataclass(frozen=True)
class PythonImport:
    """Python ast 专用：需要 level（相对导入层级）与 names（from X import a, b）。"""

    kind: str  # "import" | "from"
    module: str | None  # 点分模块路径；from . import x 时为 None
    names: tuple[str, ...] = ()
    level: int = 0
    line: int = 0
    dynamic: bool = False  # Python 无动态 import 语法（importlib 不追），恒 False

    @property
    def confidence(self) -> float:
        return 0.9  # stdlib ast 解析显式 import


class ImportExtractor(abc.ABC):
    """单语言 import 提取器。"""

    language: str = ""
    mode: str = "abstract"  # "ast" | "tree_sitter" | "regex"

    @abc.abstractmethod
    def extract(self, rel_path: str, source: str) -> list[RawImport | PythonImport]:
        raise NotImplementedError


@dataclass
class AdapterStatus:
    """运行期适配器状态（报告与测试断言用）。"""

    tree_sitter_available: dict[str, bool] = field(default_factory=dict)
    modes: dict[str, str] = field(default_factory=dict)


STATUS = AdapterStatus()


def note_mode(lang: str, mode: str, ts_available: bool) -> None:
    STATUS.modes[lang] = mode
    STATUS.tree_sitter_available[lang] = ts_available
