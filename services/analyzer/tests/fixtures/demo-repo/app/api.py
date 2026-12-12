"""API 层：转发到服务层与基础设施层。"""

import app.svc.orders
from app.infra.db import get_conn


def handle() -> None:
    conn = get_conn()
    app.svc.orders.create_order(conn, sku="A-1")
