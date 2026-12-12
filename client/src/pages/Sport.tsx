import { useState } from "react";
import { Bar, Card, Empty, PendingXunji, SegmentBar, Stat } from "../components/ui";
import {
  addDays,
  dateOf,
  fmtDate,
  round,
  timeOf,
  todayLocal,
  workoutLabel,
  type Dashboard,
  type Derived,
} from "../lib/model";

interface Exercise {
  name: string;
  type?: string;
  sets: { weightKg: number | null; reps: number | null; done: boolean }[];
}
function exercisesOf(detail: Record<string, unknown>): Exercise[] {
  const raw = detail.exercises;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Record<string, unknown> => !!e && typeof e === "object")
    .map((e) => ({
      name: typeof e.name === "string" ? e.name : "动作",
      type: typeof e.type === "string" ? e.type : undefined,
      sets: Array.isArray(e.sets)
        ? e.sets
            .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
            .map((s) => ({
              weightKg: typeof s.weightKg === "number" ? s.weightKg : null,
              reps: typeof s.reps === "number" ? s.reps : null,
              done: s.done !== false,
            }))
        : [],
    }));
}

export function SportPage({ data, derived }: { data: Dashboard; derived: Derived }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const today = todayLocal();
  const weekStart = addDays(today, -6);
  const monthStart = addDays(today, -29);
  const weekWorkouts = data.workouts.filter((w) => dateOf(w.startAt) >= weekStart);
  const weekTrainings = data.xunji.trainings.filter((t) => t.date >= weekStart);
  const weekVolume = weekTrainings.reduce((a, t) => a + (t.volumeKg ?? 0), 0);
  const weekMinutes =
    weekWorkouts.reduce((a, w) => a + (w.activeSec ?? 0) / 60, 0) +
    weekTrainings.reduce((a, t) => a + (t.durationMin ?? 0), 0);
  const pending = data.xunji.status === "pending" || (data.xunji.status === "refreshing" && !data.xunji.trainings.length);

  const muscleCount = new Map<string, number>();
  for (const t of data.xunji.trainings.filter((t) => t.date >= monthStart)) {
    for (const m of t.muscleGroups) muscleCount.set(m, (muscleCount.get(m) ?? 0) + 1);
  }
  const muscles = [...muscleCount.entries()].sort((a, b) => b[1] - a[1]);
  const maxMuscle = muscles.length ? (muscles[0] as [string, number])[1] : 0;

  return (
    <div className="space-y-3">
      <Card title="近 7 天训练量">
        <div className="grid grid-cols-3 gap-3">
          <Stat
            label="训练次数"
            value={String(weekTrainings.length + weekWorkouts.length)}
            sub={`训记 ${weekTrainings.length} · 手表 ${weekWorkouts.length}`}
          />
          <Stat
            label="力量容量"
            value={weekVolume > 0 ? Math.round(weekVolume).toLocaleString() : "--"}
            unit="kg"
            sub="训记各组重量×次数"
          />
          <Stat label="总时长" value={String(Math.round(weekMinutes))} unit="分钟" />
        </div>
        {derived.fatigue ? (
          <div className="mt-4 border-t border-[var(--border)] pt-4">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-medium text-[var(--text)]">训练疲劳度</span>
              <span className="text-sm tabular-nums text-[var(--dim)]">
                TSB <span className="font-semibold text-[var(--blue)]">{derived.fatigue.tsb}</span>
                {" · "}ATL {derived.fatigue.atl} / CTL {derived.fatigue.ctl}
              </span>
            </div>
            <div className="mt-2.5">
              <SegmentBar
                pct={((20 - derived.fatigue.tsb) / 40) * 100}
                colors={["#4da3ff", "#2fd68f", "#f5a623", "#ff6b6b"]}
              />
            </div>
            <p className="mt-2 text-xs leading-5 text-[var(--dim)]">
              {derived.fatigue.tsb >= 5
                ? "状态新鲜，可以安排高强度课。"
                : derived.fatigue.tsb >= -8
                  ? "负荷与恢复基本平衡。"
                  : "疲劳累积明显，减量或休息一天更划算。"}
              ATL 为近 7 天负荷、CTL 为近 42 天体能储备。
            </p>
          </div>
        ) : null}
      </Card>

      <Card title="肌群分布（近 30 天）">
        {pending ? (
          <PendingXunji title={data.xunji.status === "refreshing" ? "训记同步中" : "待接入训记"} message={data.xunji.status === "refreshing" ? "正在逐日拉取近 90 天训练（接口限频），分批入库，好了自动更新。" : data.xunji.message} />
        ) : muscles.length ? (
          <div className="space-y-2.5">
            {muscles.map(([name, count]) => (
              <div key={name} className="flex items-center gap-3">
                <span className="w-14 shrink-0 truncate text-sm text-[var(--text)]">{name}</span>
                <div className="flex-1">
                  <Bar pct={(count / maxMuscle) * 100} color="#a78bfa" height={10} />
                </div>
                <span className="w-10 shrink-0 text-right text-sm tabular-nums text-[var(--dim)]">
                  {count} 次
                </span>
              </div>
            ))}
          </div>
        ) : (
          <Empty text="近 30 天训记里没有力量训练记录，练了之后刷新就能看到分布。" />
        )}
      </Card>

      <Card title="训记训练记录">
        {pending ? (
          <PendingXunji title={data.xunji.status === "refreshing" ? "训记同步中" : "待接入训记"} message={data.xunji.status === "refreshing" ? "正在逐日拉取近 90 天训练（接口限频），分批入库，好了自动更新。" : data.xunji.message} />
        ) : data.xunji.trainings.length ? (
          <div className="divide-y divide-[var(--border)]">
            {data.xunji.trainings.slice(0, 20).map((t) => {
              const exercises = exercisesOf(t.detail);
              const open = openId === t.id;
              return (
                <div key={t.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(open ? null : t.id)}
                    aria-expanded={open}
                    className="w-full py-3 text-left"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-[15px] font-medium text-[var(--text)]">
                        {t.title}
                      </span>
                      <span className="shrink-0 text-sm text-[var(--dim)]">{fmtDate(t.date)}</span>
                    </div>
                    <p className="mt-0.5 text-sm tabular-nums text-[var(--dim)]">
                      {t.muscleGroups.length ? `${t.muscleGroups.join("/")} · ` : ""}
                      {t.exerciseCount !== null ? `${t.exerciseCount} 个动作` : ""}
                      {t.setCount !== null ? ` · ${t.setCount} 组` : ""}
                      {t.volumeKg ? ` · 容量 ${Math.round(t.volumeKg).toLocaleString()}kg` : ""}
                      {t.durationMin ? ` · ${Math.round(t.durationMin)} 分钟` : ""}
                    </p>
                  </button>
                  {open ? (
                    <div className="space-y-2 pb-3">
                      {exercises.length ? (
                        exercises.map((e, i) => (
                          <div key={i} className="rounded-2xl bg-[var(--surface-2)] px-3 py-2.5">
                            <p className="text-sm font-medium text-[var(--text)]">
                              {e.name}
                              {e.type ? (
                                <span className="ml-2 text-xs text-[var(--faint)]">{e.type}</span>
                              ) : null}
                            </p>
                            <p className="mt-1 text-sm tabular-nums text-[var(--dim)]">
                              {e.sets
                                .map(
                                  (s) =>
                                    `${s.weightKg !== null ? `${round(s.weightKg, 1)}kg` : "自重"}×${s.reps ?? "--"}`,
                                )
                                .join(" · ") || "无组数据"}
                            </p>
                          </div>
                        ))
                      ) : (
                        <p className="text-sm text-[var(--dim)]">这次训练没有动作明细。</p>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <Empty text="训记近 90 天没有训练记录。去训记记一次，回来刷新。" />
        )}
      </Card>

      <Card title="手表运动记录">
        {data.workouts.length ? (
          <div className="divide-y divide-[var(--border)]">
            {data.workouts.slice(0, 20).map((w) => (
              <div key={w.id} className="flex items-baseline justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-medium text-[var(--text)]">
                    {workoutLabel(w.type)}
                  </p>
                  <p className="mt-0.5 text-sm tabular-nums text-[var(--dim)]">
                    {fmtDate(dateOf(w.startAt))} {timeOf(w.startAt)}
                    {w.activeSec ? ` · ${Math.round(w.activeSec / 60)} 分钟` : ""}
                    {w.distanceM && w.distanceM > 500
                      ? ` · ${round(w.distanceM / 1000, 1)} 公里`
                      : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right text-sm tabular-nums text-[var(--dim)]">
                  {w.energyKcal ? `${Math.round(w.energyKcal)} 千卡` : ""}
                  {w.avgHr ? <div className="text-xs">均心率 {Math.round(w.avgHr)}</div> : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty text="手表暂无运动记录" />
        )}
      </Card>
    </div>
  );
}
