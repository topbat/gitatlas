"""入口：FastAPI 路由 + 调用 API 层。"""

from fastapi import FastAPI

import shop.api

app = FastAPI()


@app.get("/orders")
def list_orders() -> None:
    shop.api.handle()
