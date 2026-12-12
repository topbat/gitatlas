"""图指标：fan-in/fan-out、PageRank（自实现，damping=0.85）、Tarjan SCC 循环检测。

全部确定性算法，无外部依赖、无 LLM。循环边在 IR 中原样保留（不做折环——
折环/降维是渲染前的事，见 docs/DIAGRAMS.md §2 硬规则 5），循环信息进 metrics.circles。
"""

from __future__ import annotations

DAMPING = 0.85
_TOL = 1e-9
_MAX_ITER = 300


def fan_in_out(node_ids: list[str], edges: list[tuple[str, str]]) -> tuple[dict[str, int], dict[str, int]]:
    fan_in = {n: 0 for n in node_ids}
    fan_out = {n: 0 for n in node_ids}
    for src, dst in edges:
        if src in fan_out:
            fan_out[src] += 1
        if dst in fan_in:
            fan_in[dst] += 1
    return fan_in, fan_out


def pagerank(
    node_ids: list[str],
    edges: list[tuple[str, str]],
    damping: float = DAMPING,
    tol: float = _TOL,
    max_iter: int = _MAX_ITER,
) -> dict[str, float]:
    """标准 PageRank（含 dangling 节点重分布）。边方向 src -> dst 传流。"""
    n = len(node_ids)
    if n == 0:
        return {}
    out_neighbors: dict[str, list[str]] = {i: [] for i in node_ids}
    seen: set[tuple[str, str]] = set()
    for src, dst in edges:
        if src == dst or (src, dst) in seen:
            continue
        seen.add((src, dst))
        out_neighbors[src].append(dst)
    ranks = {i: 1.0 / n for i in node_ids}
    dangling = [i for i in node_ids if not out_neighbors[i]]
    base = (1.0 - damping) / n
    for _ in range(max_iter):
        dangling_sum = sum(ranks[i] for i in dangling)
        new = {i: base + damping * dangling_sum / n for i in node_ids}
        for src, dsts in out_neighbors.items():
            if not dsts:
                continue
            share = damping * ranks[src] / len(dsts)
            for dst in dsts:
                new[dst] += share
        err = sum(abs(new[i] - ranks[i]) for i in node_ids)
        ranks = new
        if err < tol:
            break
    # 归一化到 sum=1
    total = sum(ranks.values())
    if total > 0:
        ranks = {i: r / total for i, r in ranks.items()}
    return ranks


def tarjan_scc(node_ids: list[str], edges: list[tuple[str, str]]) -> list[list[str]]:
    """迭代版 Tarjan。返回所有 size>1 的 SCC（自环单节点也计入）。"""
    adj: dict[str, list[str]] = {i: [] for i in node_ids}
    for src, dst in edges:
        if dst not in adj[src]:  # 自环保留（单节点 SCC 也算循环）
            adj[src].append(dst)
    index_of: dict[str, int] = {}
    lowlink: dict[str, int] = {}
    on_stack: set[str] = set()
    stack: list[str] = []
    counter = 0
    sccs: list[list[str]] = []

    for root in node_ids:
        if root in index_of:
            continue
        # 迭代式 DFS：(node, 子节点迭代下标)
        work = [(root, 0)]
        while work:
            node, pi = work[-1]
            if pi == 0:
                index_of[node] = counter
                lowlink[node] = counter
                counter += 1
                stack.append(node)
                on_stack.add(node)
            advanced = False
            children = adj[node]
            for i in range(pi, len(children)):
                ch = children[i]
                if ch not in index_of:
                    work[-1] = (node, i + 1)
                    work.append((ch, 0))
                    advanced = True
                    break
                if ch in on_stack:
                    lowlink[node] = min(lowlink[node], index_of[ch])
            if advanced:
                continue
            # 节点完成
            work.pop()
            if work:
                parent = work[-1][0]
                lowlink[parent] = min(lowlink[parent], lowlink[node])
            if lowlink[node] == index_of[node]:
                scc: list[str] = []
                while True:
                    w = stack.pop()
                    on_stack.discard(w)
                    scc.append(w)
                    if w == node:
                        break
                if len(scc) > 1:
                    sccs.append(sorted(scc))
                elif node in adj[node]:
                    # 自环
                    sccs.append([node])
    return sorted(sccs)


def compute_metrics(
    node_ids: list[str], edges: list[tuple[str, str]]
) -> dict[str, object]:
    fan_in, fan_out = fan_in_out(node_ids, edges)
    return {
        "circles": tarjan_scc(node_ids, edges),
        "pagerank": pagerank(node_ids, edges),
        "fan_in": fan_in,
        "fan_out": fan_out,
    }
