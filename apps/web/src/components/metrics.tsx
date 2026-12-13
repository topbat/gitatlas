/**
 * 指标徽标：健康 / 可学 / 运行等级 / 可信度 C。
 * 阈值与 docs/METRICS.md、prototype/app-core.js 一致；缺失显示「—」而不是低估。
 */

export function HealthBadge({ value }: { value: number | null }) {
  if (value === null) {
    return (
      <span className="badge badge-plain" title="健康度暂无数据">
        健康 —
      </span>
    );
  }
  const tone = value >= 90 ? "ok" : value >= 80 ? "info" : "warn";
  return (
    <span className={`badge badge-${tone}`} title="健康度：8 维加权 0–100（口径见方法论）">
      健康 {Math.round(value)}
    </span>
  );
}

export function LearnBadge({ value }: { value: number | null }) {
  if (value === null) {
    return (
      <span className="badge badge-plain" title="可学习性暂无数据">
        可学 —
      </span>
    );
  }
  const tone = value >= 85 ? "ok" : value >= 75 ? "info" : "warn";
  return (
    <span className={`badge badge-${tone}`} title="可学习性：7 维加权 0–100（口径见方法论）">
      可学 {Math.round(value)}
    </span>
  );
}

const RUN_TONE = { A: "ok", B: "info", C: "warn", D: "err" } as const;

export function RunBadge({ grade }: { grade: "A" | "B" | "C" | "D" | null }) {
  if (grade === null) {
    return (
      <span className="badge badge-plain" title="可运行度尚未验证">
        运行 —
      </span>
    );
  }
  return (
    <span className={`badge badge-${RUN_TONE[grade]}`} title="A 一键跑 / B 需配置 / C 部分验证 / D 不可运行">
      运行 {grade}
    </span>
  );
}

export function ConfBadge({ value }: { value: number | null }) {
  if (value === null) {
    return (
      <span className="badge badge-plain" title="可信度尚未计算">
        C —
      </span>
    );
  }
  const tone = value >= 0.8 ? "ok" : value >= 0.6 ? "info" : "warn";
  return (
    <span className={`badge badge-${tone}`} title="C = 数据完整度 × 来源一致性 × 防刷信号；<0.4 不进主榜">
      C {value.toFixed(2)}
    </span>
  );
}
