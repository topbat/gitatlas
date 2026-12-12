"""基础设施：无内部 import（fan-in 汇聚点）。"""

_CONNECTION = "sqlite://memory"


def get_conn() -> str:
    return _CONNECTION


def save(conn, obj) -> None:
    assert conn is not None
    assert obj is not None
