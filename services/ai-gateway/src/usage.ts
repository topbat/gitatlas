/** 按任务/模型聚合用量（后续持久化到 PG，当前进程内） */
export class UsageLedger {
  private byKey = new Map<
    string,
    { calls: number; costUsd: number; outputTokens: number; cacheHits: number }
  >();

  record(
    task: string,
    model: string,
    usage: { costUsd: number; outputTokens: number },
    cacheHit = false,
  ) {
    const key = `${task}|${model}`;
    const cur = this.byKey.get(key) ?? { calls: 0, costUsd: 0, outputTokens: 0, cacheHits: 0 };
    cur.calls += 1;
    if (cacheHit) cur.cacheHits += 1;
    cur.costUsd = Math.round((cur.costUsd + usage.costUsd) * 1e6) / 1e6;
    cur.outputTokens += usage.outputTokens;
    this.byKey.set(key, cur);
  }

  snapshot() {
    return Object.fromEntries([...this.byKey.entries()]);
  }
}
