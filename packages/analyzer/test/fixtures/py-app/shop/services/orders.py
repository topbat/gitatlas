"""服务层：依赖领域模型。"""

from shop.domain.models import Cart


def create_order(conn: str, sku: str) -> Cart:
    return Cart(sku)
