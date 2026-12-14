import { MiniLine, SleepBars } from "../components/charts";
import { Bar, Card, Empty, Stat } from "../components/ui";
import {
  addDays,
  dateOf,
  dateStamp,
  fmtDate,
  fmtHours,
  metricStat,
  pulledStamp,
  round,
  sleepHours,
  timeOf,
  todayLocal,
  type Dashboard,
  type Derived,
  type MetricStat,
} from "../lib/model";

function MetricCard({
  title,
  stat,
  unit,
  digits,
  color,
  goodWhenDown,
}: {
  title: string;
  stat: MetricStat;
  unit: string;
  digits: number;
  color: string;
  goodWhenDown?: boolean;
}) {
  const delta = stat.delta;
  const good =
    delta === null || Math.abs(delta) < 10 ** -digits / 2
      ? null
      : goodWhenDown
        ? delta < 0
        : delta > 0;
  return (
    <Card title={title} stamp={dateStamp(stat.latestDate, 2, "数据")}>
      <p className="text-3xl font-bold tabular-nums text-[var(--text)]">
        {stat.latest !== null ? stat.latest.toFixed(digits) : "--"}
        <span className="ml-1 text-sm font-normal text-[var(--dim)]">{unit}</span>
      </p>
      <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
        {stat.baseline !== null && delta !== null ? (
          <>
            基线 {stat.baseline.toFixed(digits)}
            {unit} ·{" "}
            <span style={{ color: good === null ? undefined : good ? "#2fd68f" : "#f5a623" }}>
              {delta >= 0 ? "+" : ""}
              {delta.toFixed(digits)}
            </span>
          </>
        ) : (
          "基线不足"
        )}
      </p>
      <div className="mt-2">
        <MiniLine points={stat.series.slice(-30)} color={color} />
      </div>
    </Card>
  );
}

export function HealthPage({
  data,
  derived,
  onSetGoal,
  goalPending,
}: {
  data: Dashboard;
  derived: Derived;
  onSetGoal: (hours: number) => void;
  goalPending: boolean;
}) {
  const sleep = derived.latestSleep;
  // 近 14 天日期轴铺满：没睡/没同步的夜晚留空断开，不拿相邻夜晚冒充
  const sleepByEnd = new Map(data.sleep.map((s) => [dateOf(s.endAt), s]));
  const sleepPoints = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(todayLocal(), i - 13);
    const night = sleepByEnd.get(date);
    const h = night ? sleepHours(night) : null;
    return { date, value: h !== null ? round(h, 2) : null };
  });
  const vo2 = metricStat(data, (d) => d.vo2Max);
  const anchor = derived.anchorDaily;

  return (
    <div className="space-y-3">
      <Card
        title="睡眠"
        stamp={`${dateStamp(sleep ? dateOf(sleep.endAt) : null, 2, "数据")} · ${pulledStamp(data.appleSync.updatedAt, "手表拉取")}`}
        right={
          sleep ? (
            <span className="text-xs text-[var(--dim)]">
              {fmtDate(dateOf(sleep.endAt))} {timeOf(sleep.startAt)}–{timeOf(sleep.endAt)}
            </span>
          ) : null
        }
      >
        {sleep ? (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="昨晚时长" value={fmtHours(sleepHours(sleep))} />
              <Stat
                label="质量分"
                value={sleep.qualityScore != null ? String(Math.round(sleep.qualityScore)) : "--"}
                sub={sleep.awakenings != null ? `醒 ${Math.round(sleep.awakenings)} 次` : undefined}
              />
              <Stat
                label="睡眠效率"
                value={sleep.efficiency != null ? `${round(sleep.efficiency, 1)}%` : "--"}
              />
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-[var(--border)] pt-4">
              <Stat
                label="睡眠债务"
                value={derived.sleepDebt7 ? `${derived.sleepDebt7.hours}h` : "--"}
                sub={derived.sleepDebt7 ? `近 ${derived.sleepDebt7.nights} 晚累计` : undefined}
                color={derived.sleepDebt7 && derived.sleepDebt7.hours >= 3 ? "#f5a623" : undefined}
              />
              <Stat
                label="平均时长"
                value={fmtHours(derived.avgSleep7)}
                sub={`近7晚 · 30晚 ${fmtHours(derived.avgSleep30)}`}
              />
              <Stat
                label="作息一致性"
                value={derived.consistency ? String(derived.consistency.score) : "--"}
                sub={
                  derived.consistency
                    ? `入睡波动 ±${derived.consistency.sdMin} 分钟`
                    : undefined
                }
              />
            </div>
            {derived.sleepScore ? (
              <div className="mt-4 border-t border-[var(--border)] pt-4">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <span className="text-sm font-medium text-[var(--text)]">昨夜睡眠评分</span>
                  <span
                    className="text-3xl font-bold tabular-nums"
                    style={{
                      color:
                        derived.sleepScore.score >= 70
                          ? "#2fd68f"
                          : derived.sleepScore.score >= 55
                            ? "#f5a623"
                            : "#ff6b6b",
                    }}
                  >
                    {derived.sleepScore.score}
                  </span>
                  <span className="text-xs text-[var(--dim)]">
                    {derived.sleepScore.bandLabel} · {derived.sleepScore.ageBandLabel}参照
                  </span>
                </div>
                <div className="mt-3 space-y-3">
                  {derived.sleepScore.parts.map((p) => (
                    <div key={p.key}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="text-[var(--text)]">
                          {p.label}
                          <span className="ml-1.5 text-xs text-[var(--faint)]">
                            权重 {p.weight}
                          </span>
                        </span>
                        <span className="font-semibold tabular-nums text-[var(--text)]">
                          {p.score === null ? "--" : Math.round(p.score)}
                        </span>
                      </div>
                      <div className="mt-1">
                        <Bar
                          pct={p.score ?? 0}
                          color={
                            p.score === null
                              ? "#3a3b40"
                              : p.score >= 70
                                ? "#2fd68f"
                                : p.score >= 40
                                  ? "#f5a623"
                                  : "#ff6b6b"
                          }
                          height={6}
                        />
                      </div>
                      <p className="mt-1 text-xs leading-5 text-[var(--dim)]">{p.detail}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs leading-5 text-[var(--faint)]">
                  参照：NSF 成人时长推荐、Ohayon 2004 分期随年龄变化量级。手表分期为估算，非医疗结论。
                </p>
              </div>
            ) : null}
            <div className="mt-4">
              <SleepBars points={sleepPoints} goal={data.sleepGoalHours} />
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-sm text-[var(--dim)]">睡眠目标</span>
              <div className="flex gap-1.5" role="group" aria-label="睡眠目标小时">
                {[7, 7.5, 8, 8.5, 9].map((h) => (
                  <button
                    key={h}
                    type="button"
                    disabled={goalPending}
                    onClick={() => onSetGoal(h)}
                    aria-pressed={data.sleepGoalHours === h}
                    className={`rounded-full px-3 py-1.5 text-sm tabular-nums ${
                      data.sleepGoalHours === h
                        ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                        : "bg-[var(--surface-2)] text-[var(--dim)]"
                    }`}
                  >
                    {h}h
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <Empty text="暂无睡眠记录，戴着手表睡一晚再来看。" />
        )}
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <MetricCard title="HRV" stat={metricStat(data, (d) => d.hrvMs)} unit="ms" digits={0} color="#ff6b6b" />
        <MetricCard title="静息心率" stat={metricStat(data, (d) => d.restingHr)} unit="bpm" digits={0} color="#f472b6" goodWhenDown />
        <MetricCard title="血氧" stat={metricStat(data, (d) => (d.spo2 !== null ? d.spo2 * 100 : null))} unit="%" digits={1} color="#4da3ff" />
        <MetricCard title="呼吸频率" stat={metricStat(data, (d) => d.respiratoryRate)} unit="次/分" digits={1} color="#2fd68f" />
        <MetricCard title="睡眠腕温" stat={metricStat(data, (d) => d.wristTempC)} unit="°C" digits={1} color="#f5a623" />
        <MetricCard title="VO2max" stat={vo2} unit="ml/kg·min" digits={1} color="#a78bfa" />
      </div>

      <Card
        title="日常活动"
        stamp={`${dateStamp(anchor?.date, 2, "数据")} · ${pulledStamp(data.appleSync.updatedAt, "手表拉取")}`}
      >
        {anchor ? (
          <div className="grid grid-cols-3 gap-3">
            <Stat
              label="步数"
              value={anchor.steps != null ? Math.round(anchor.steps).toLocaleString() : "--"}
              sub={anchor.distanceM != null ? `${round(anchor.distanceM / 1000, 1)} 公里` : undefined}
            />
            <Stat
              label="活动能量"
              value={anchor.activeKcal != null ? String(Math.round(anchor.activeKcal)) : "--"}
              unit="千卡"
              sub={anchor.exerciseMin != null ? `锻炼 ${Math.round(anchor.exerciseMin)} 分钟` : undefined}
            />
            <Stat
              label="站立"
              value={anchor.standMin != null ? String(Math.round(anchor.standMin)) : "--"}
              unit="分钟"
              sub={anchor.flights != null ? `爬楼 ${Math.round(anchor.flights)} 层` : undefined}
            />
          </div>
        ) : (
          <Empty text="暂无活动数据" />
        )}
        <p className="mt-3 text-xs leading-5 text-[var(--faint)]">
          HRV 为 Apple Health 的 SDNN 口径，与基线比较时只看相对变化。指标异常持续多日请就医，本空间不做诊断。
        </p>
      </Card>
    </div>
  );
}
