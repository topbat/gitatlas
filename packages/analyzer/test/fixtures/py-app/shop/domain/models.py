"""领域模型：故意回指服务层，形成 shop/services <-> shop/domain 循环。"""

from shop.services.orders import create_order  # noqa: F401


class Cart:
    def __init__(self, sku: str) -> None:
        self.sku = sku
