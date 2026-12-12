"""layer 启发式（docs 任务书口径，确定性、纯名字匹配，无 LLM）：

- 目录段名 entrypoints/api/cli 系 → entry
- routes/handlers 系 → api
- service/core 系 → svc；domain/model 系 → domain
- db/adapters/infra 系 → infra
- 兜底 svc；另外 main/cli/__main__ 入口文件可把所在模块抬升为 entry。

从浅到深逐段匹配，第一个命中的规则生效。
"""

from __future__ import annotations

from typing import Final

_ENTRY_DIRS: Final[frozenset[str]] = frozenset(
    {
        "entrypoint",
        "entrypoints",
        "entry",
        "cli",
        "bin",
        "cmd",
        "scripts",
        "bootstrap",
        "launch",
    }
)
_API_DIRS: Final[frozenset[str]] = frozenset(
    {
        "routes",
        "route",
        "handlers",
        "handler",
        "api",
        "apis",
        "controller",
        "controllers",
        "endpoints",
        "endpoint",
        "views",
        "graphql",
        "rest",
    }
)
_SVC_DIRS: Final[frozenset[str]] = frozenset(
    {
        "services",
        "service",
        "svc",
        "core",
        "engine",
        "business",
        "usecase",
        "usecases",
        "use_cases",
    }
)
_DOMAIN_DIRS: Final[frozenset[str]] = frozenset(
    {
        "domain",
        "models",
        "model",
        "entities",
        "entity",
        "valueobjects",
        "value_objects",
        "types",
    }
)
_INFRA_DIRS: Final[frozenset[str]] = frozenset(
    {
        "db",
        "database",
        "databases",
        "adapters",
        "adapter",
        "infra",
        "infrastructure",
        "repositories",
        "repository",
        "repos",
        "dao",
        "storage",
        "persistence",
        "cache",
        "queue",
        "queues",
        "gateway",
    }
)

# 入口文件名（不含扩展名）：可把所在模块抬升为 entry。
# index（TS 包入口）/ wsgi / asgi 亦按任务书口径视为入口文件名。
ENTRY_FILE_STEMS: Final[frozenset[str]] = frozenset(
    {"main", "cli", "__main__", "server", "bootstrap", "app", "index", "wsgi", "asgi"}
)

# 时序图参与者排序（docs/DIAGRAMS.md：entry→api→svc→infra→external，domain 居中）
LAYER_ORDER: Final[dict[str, int]] = {
    "entry": 0,
    "api": 1,
    "svc": 2,
    "domain": 3,
    "infra": 4,
    "external": 5,
}


def has_entry_file(files: list[str]) -> bool:
    """模块内是否含入口文件（main.py / cli.ts / __main__.py 等）。"""
    for f in files:
        stem = f.replace("\\", "/").rsplit("/", 1)[-1].rsplit(".", 1)[0].lower()
        if stem in ENTRY_FILE_STEMS:
            return True
    return False


def classify_layer(path: str, *, entry_file_boost: bool = True) -> str:
    """按路径段名做确定性分层。path 为 posix 相对路径（目录或文件）。"""
    segments = [s.lower() for s in path.replace("\\", "/").split("/") if s]
    # 去掉末段文件名（保留目录段参与匹配）
    if segments and ("." in segments[-1]):
        segments = segments[:-1]
    for seg in segments:
        if seg in _ENTRY_DIRS:
            return "entry"
        if seg in _API_DIRS:
            return "api"
        if seg in _SVC_DIRS:
            return "svc"
        if seg in _DOMAIN_DIRS:
            return "domain"
        if seg in _INFRA_DIRS:
            return "infra"
    if entry_file_boost:
        last = path.replace("\\", "/").rsplit("/", 1)[-1]
        if "." in last:  # 仅文件路径参与入口文件提升；目录提升由调用方用 has_entry_file
            stem = last.rsplit(".", 1)[0].lower()
            if stem in ENTRY_FILE_STEMS:
                return "entry"
    return "svc"


def classify_file_layer(path: str, *, has_routes: bool = False) -> str:
    """文件级分层（组件图 / 时序图参与者）。优先级（确定性，第一个命中生效）：

    1. 入口文件词根（main/app/cli/index/...） -> entry；
    2. 框架路由指纹（FastAPI/Express 路由所在文件） -> api；
    3. 目录段关键词（与 classify_layer 同一套词表）；
    4. 文件名词根关键词（api.py / db.py / cart→无 但目录已命中则走 3）；
    5. 兜底 svc。
    """
    p = path.replace("\\", "/")
    last = p.rsplit("/", 1)[-1]
    stem = last.rsplit(".", 1)[0].lower() if "." in last else last.lower()
    if stem in ENTRY_FILE_STEMS:
        return "entry"
    if has_routes:
        return "api"
    segments = [s.lower() for s in p.split("/") if s]
    if segments and "." in segments[-1]:
        segments = segments[:-1]
    for seg in segments:
        if seg in _ENTRY_DIRS:
            return "entry"
        if seg in _API_DIRS:
            return "api"
        if seg in _SVC_DIRS:
            return "svc"
        if seg in _DOMAIN_DIRS:
            return "domain"
        if seg in _INFRA_DIRS:
            return "infra"
    for wordset, layer in (
        (_API_DIRS, "api"),
        (_SVC_DIRS, "svc"),
        (_DOMAIN_DIRS, "domain"),
        (_INFRA_DIRS, "infra"),
    ):
        if stem in wordset:
            return layer
    return "svc"
