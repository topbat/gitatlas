"""基础设施：无内部 import。"""

_CONNECTION = "sqlite://memory"


def get_conn() -> str:
    return _CONNECTION
