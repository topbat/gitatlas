"""入口模块：app.api -> app.svc -> ...（layer=entry：main.py 文件名抬升）。

@app.get 为时序图的框架路由指纹（FastAPI）：分析器据此把本文件识别为
HTTP 入口，沿 import 图走 main -> api -> svc -> infra 主链路。
fastapi 为外部依赖，不建内部边（与 react 同口径）。
"""

from fastapi import FastAPI

import app.api

app = FastAPI()


@app.get("/orders")
def list_orders() -> None:
    app.api.handle()


def main() -> None:
    app.api.handle()


if __name__ == "__main__":
    main()
