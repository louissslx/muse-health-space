import { useMemo, useState } from "react";
import { SleepBars, TrendLine, type Point } from "../components/charts";
import { Card, Empty, Stat } from "../components/ui";
import {
  addDays,
  dateOf,
  mean,
  round,
  sleepHours,
  todayLocal,
  type Dashboard,
  type Derived,
} from "../lib/model";

type MetricKey = "readiness" | "sleep" | "hrv" | "rhr" | "steps" | "weight";
const METRICS: {
  key: MetricKey;
  label: string;
  color: string;
  unit: string;
  digits: number;
}[] = [
  { key: "readiness", label: "准备指数", color: "#2fd68f", unit: "", digits: 0 },
  { key: "sleep", label: "睡眠", color: "#4da3ff", unit: "h", digits: 1 },
  { key: "hrv", label: "HRV", color: "#ff6b6b", unit: "ms", digits: 0 },
  { key: "rhr", label: "静息心率", color: "#f472b6", unit: "bpm", digits: 0 },
  { key: "steps", label: "步数", color: "#f5a623", unit: "步", digits: 0 },
  { key: "weight", label: "体重", color: "#a78bfa", unit: "kg", digits: 1 },
];

export function TrendsPage({ data, derived }: { data: Dashboard; derived: Derived }) {
  const [range, setRange] = useState<7 | 30 | 90>(30);
  const [metric, setMetric] = useState<MetricKey>("readiness");
  const meta = METRICS.find((m) => m.key === metric) ?? (METRICS[0] as (typeof METRICS)[number]);

  const points = useMemo<Point[]>(() => {
    const start = addDays(todayLocal(), -(range - 1));
    const byDate = new Map<string, number | null>();
    // 先铺满日期轴，缺失日留空断开
    for (let i = 0; i < range; i++) byDate.set(addDays(start, i), null);
    const put = (date: string, value: number | null) => {
      if (date >= start && value !== null) byDate.set(date, value);
    };
    if (metric === "readiness") {
      for (const h of derived.readinessHistory) put(h.date, h.score);
    } else if (metric === "sleep") {
      for (const s of data.sleep) {
        const h = sleepHours(s);
        put(dateOf(s.endAt), h !== null ? round(h, 2) : null);
      }
    } else if (metric === "weight") {
      for (const b of data.xunji.body) put(b.date, b.weightKg);
      for (const l of data.bodyLogs) put(l.date, l.weightKg);
      // 体重记录稀疏，只画有点位
      return [...byDate.entries()]
        .filter(([d, v]) => v !== null || d >= addDays(todayLocal(), -6))
        .map(([date, value]) => ({ date, value }));
    } else {
      for (const d of data.daily) {
        if (d.date === todayLocal() && (d.recordCount ?? 48) < 24) continue;
        put(
          d.date,
          metric === "hrv" ? d.hrvMs : metric === "rhr" ? d.restingHr : d.steps,
        );
      }
    }
    return [...byDate.entries()].map(([date, value]) => ({ date, value }));
  }, [data, derived, metric, range]);

  const values = points
    .map((p) => p.value)
    .filter((v): v is number => v !== null);
  const latest = values.length ? values[values.length - 1] : undefined;
  const first = values.length ? values[0] : undefined;
  const avg = mean(values);
  const change = latest !== undefined && first !== undefined ? latest - first : null;

  return (
    <div className="space-y-3">
      <Card>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="趋势指标">
          {METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setMetric(m.key)}
              aria-pressed={metric === m.key}
              className={`rounded-full px-3.5 py-2 text-sm ${
                metric === m.key
                  ? "bg-[var(--text)] font-semibold text-black"
                  : "bg-[var(--surface-2)] text-[var(--dim)]"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="mt-3 flex gap-1.5" role="group" aria-label="趋势时间范围">
          {([7, 30, 90] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              aria-pressed={range === r}
              className={`flex-1 rounded-full py-2 text-sm tabular-nums ${
                range === r
                  ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                  : "bg-[var(--surface-2)] text-[var(--dim)]"
              }`}
            >
              {r} 天
            </button>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          <Stat
            label="最近"
            value={latest !== undefined ? latest.toFixed(meta.digits) : "--"}
            unit={meta.unit}
          />
          <Stat
            label={`${range} 天平均`}
            value={avg !== null ? avg.toFixed(meta.digits) : "--"}
            unit={meta.unit}
            sub={`${values.length} 个数据日`}
          />
          <Stat
            label="区间变化"
            value={
              change !== null
                ? `${change >= 0 ? "+" : ""}${change.toFixed(meta.digits)}`
                : "--"
            }
            unit={meta.unit}
          />
        </div>

        <div className="mt-3">
          {values.length >= 2 ? (
            metric === "sleep" ? (
              <SleepBars points={points} goal={data.sleepGoalHours} height={210} />
            ) : (
              <TrendLine
                points={points}
                color={meta.color}
                unit={meta.unit}
                digits={meta.digits}
                height={210}
                refValue={metric === "readiness" ? 70 : undefined}
                refLabel={metric === "readiness" ? "绿区 70" : undefined}
              />
            )
          ) : (
            <Empty
              text={
                metric === "weight"
                  ? "体重记录太少画不出趋势，在日志页记几次就有了。"
                  : "这个范围里数据不足，换个范围或等同步几天。"
              }
            />
          )}
        </div>
        <p className="mt-2 text-xs leading-5 text-[var(--faint)]">
          缺失的日期直接断开，不插值。准备指数为本空间按个人基线回算的历史值。
        </p>
      </Card>

      <Card title="一句话周报">
        <p className="text-[15px] leading-7 text-[var(--text)]">
          {weeklySummary(data, derived)}
        </p>
      </Card>
    </div>
  );
}

function weeklySummary(data: Dashboard, derived: Derived): string {
  const parts: string[] = [];
  if (derived.avgSleep7 !== null) {
    parts.push(
      `近 7 晚平均睡 ${round(derived.avgSleep7, 1)}h${derived.sleepDebt7 && derived.sleepDebt7.hours >= 2 ? `，睡眠债务约 ${derived.sleepDebt7.hours}h` : ""}`,
    );
  }
  const weekStart = addDays(todayLocal(), -6);
  const trainings = data.xunji.trainings.filter((t) => t.date >= weekStart).length;
  const workouts = data.workouts.filter((w) => dateOf(w.startAt) >= weekStart).length;
  parts.push(`这周训记训练 ${trainings} 次、手表运动 ${workouts} 次`);
  const steps = data.daily
    .filter((d) => d.date >= weekStart && d.steps !== null)
    .map((d) => d.steps as number);
  if (steps.length) {
    parts.push(`日均 ${Math.round(mean(steps) ?? 0).toLocaleString()} 步`);
  }
  if (derived.readiness) {
    parts.push(`最近准备指数 ${derived.readiness.score}（${derived.readiness.bandLabel}）`);
  }
  return parts.length ? `${parts.join("；")}。` : "数据还不够生成周报，同步几天再看。";
}
