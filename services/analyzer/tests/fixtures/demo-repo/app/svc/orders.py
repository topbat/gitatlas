"""订单服务：依赖领域模型与基础设施。"""

from app.domain.cart import Cart
import app.infra.db


def create_order(conn, sku: str) -> Cart:
    cart = Cart(sku=sku)
    app.infra.db.save(conn, cart)
    return cart
