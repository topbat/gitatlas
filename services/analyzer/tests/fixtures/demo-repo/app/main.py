"""入口模块：app.api -> app.svc -> ...（layer=entry 由 main.py 文件名抬升）。"""

import app.api


def main() -> None:
    app.api.handle()


if __name__ == "__main__":
    main()
