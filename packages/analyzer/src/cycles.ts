/**
 * 循环依赖（Tarjan SCC）-> 可读的模块 path 数组。
 *
 * 与 Python 侧 metrics.circles 同算法；这里只把 unit id（mod:<rel>）翻成
 * 模块 path，方便前端/文档直接展示，同时保证「同一份输入两次运行深相等」。
 */

import type { Graph } from "./modules.js";
import { compareStr } from "./util.js";

export function cycleModuleNames(graph: Graph): string[][] {
  return graph.metrics.circles
    .map((ids) => ids.map((id) => graph.scan.units.get(id)?.path ?? id).sort(compareStr))
    .sort((a, b) => compareStr(a.join("\u0000"), b.join("\u0000")));
}
