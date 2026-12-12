"""领域模型（循环依赖的一半：回到 svc 层取定价规则）。"""

from app.svc.orders import create_order  # noqa: F401  故意的循环依赖（测试用）


class Cart:
    def __init__(self, sku: str) -> None:
        self.sku = sku
