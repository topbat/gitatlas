"""指标单元测试：PageRank（damping=0.85）、Tarjan SCC、fan-in/out。"""

from __future__ import annotations

from gitatlas_analyzer.metrics import compute_metrics, pagerank, tarjan_scc


def test_pagerank_two_node_symmetric() -> None:
    pr = pagerank(["a", "b"], [("a", "b"), ("b", "a")])
    assert abs(pr["a"] - 0.5) < 1e-6
    assert abs(sum(pr.values()) - 1.0) < 1e-9


def test_pagerank_hub_gets_more() -> None:
    # c <- a, b 都指向 c
    pr = pagerank(["a", "b", "c"], [("a", "c"), ("b", "c")])
    assert pr["c"] > pr["a"]


def test_tarjan_simple_cycle() -> None:
    sccs = tarjan_scc(["a", "b", "c"], [("a", "b"), ("b", "a"), ("c", "a")])
    assert sccs == [["a", "b"]]


def test_tarjan_self_loop() -> None:
    assert tarjan_scc(["a"], [("a", "a")]) == [["a"]]


def test_tarjan_diamond_no_cycle() -> None:
    sccs = tarjan_scc(
        ["a", "b", "c", "d"],
        [("a", "b"), ("a", "c"), ("b", "d"), ("c", "d")],
    )
    assert sccs == []


def test_compute_metrics_shape() -> None:
    m = compute_metrics(["a", "b"], [("a", "b")])
    assert set(m) == {"circles", "pagerank", "fan_in", "fan_out"}
    assert m["fan_in"] == {"a": 0, "b": 1}
    assert m["fan_out"] == {"a": 1, "b": 0}
    assert m["circles"] == []
