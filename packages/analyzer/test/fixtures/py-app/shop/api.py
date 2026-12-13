"""API 层：转发到服务层与基础设施层。"""

import shop.services.orders
from shop.infra.db import get_conn


def handle() -> None:
    conn = get_conn()
    shop.services.orders.create_order(conn, sku="A-1")
