import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import {
  Bar,
  Card,
  Empty,
  FatigueHuman,
  PagedToggle,
  PendingXunjiCard,
  Stat,
  usePaged,
  xunjiPending,
} from "../components/ui";
import {
  addDays,
  dateOf,
  dateStamp,
  duplicateGroups,
  fmtDate,
  pulledStamp,
  round,
  timeOf,
  todayLocal,
  workoutLabel,
  type Dashboard,
  type Derived,
  type DuplicateGroup,
} from "../lib/model";

export interface DedupeSuggestion {
  key: string;
  verdict: "same" | "different" | "unsure";
  reason: string;
}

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

function xunjiText(g: DuplicateGroup): string {
  const t = g.training;
  return `${fmtDate(t.date)}「${t.title}」${t.durationMin ? ` ${round(t.durationMin)} 分钟` : ""}${t.volumeKg ? `，容量 ${Math.round(t.volumeKg).toLocaleString()}kg` : ""}${t.exerciseCount !== null ? `，${t.exerciseCount} 个动作` : ""}`;
}
function watchText(g: DuplicateGroup): string {
  const w = g.workout;
  return `${fmtDate(dateOf(w.startAt))} ${timeOf(w.startAt)} ${workoutLabel(w.type)}${w.activeSec ? ` ${round(w.activeSec / 60)} 分钟` : ""}${w.energyKcal ? `，${Math.round(w.energyKcal)} 千卡` : ""}${w.avgHr ? `，均心率 ${Math.round(w.avgHr)}` : ""}`;
}

export function SportPage({
  data,
  derived,
  onDedupeDecision,
  dedupePending,
  dedupeError,
  onJudgeDuplicates,
  judging,
  judgeError,
  suggestions,
}: {
  data: Dashboard;
  derived: Derived;
  onDedupeDecision: (v: {
    pairKey: string;
    decision: "merged" | "kept" | "clear";
  }) => void;
  dedupePending: boolean;
  dedupeError: string;
  onJudgeDuplicates: (
    groups: { key: string; xunjiText: string; watchText: string; reason: string }[],
  ) => void;
  judging: boolean;
  judgeError: string;
  suggestions: DedupeSuggestion[];
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  // 长列表默认只显汇总，每次展开 10 条（共用分页口径）
  const trainingsPaged = usePaged();
  const workoutsPaged = usePaged();
  const mergedPaged = usePaged();
  const keptPaged = usePaged();
  const trainingDetail = useQuery({
    queryKey: ["trainingDetail", openId],
    queryFn: () => api.getTrainingDetail({ id: openId as string }),
    enabled: openId !== null,
  });
  const today = todayLocal();
  const weekStart = addDays(today, -6);
  const monthStart = addDays(today, -29);
  const weekWorkouts = data.workouts.filter((w) => dateOf(w.startAt) >= weekStart);
  const weekTrainings = data.xunji.trainings.filter((t) => t.date >= weekStart);
  const weekVolume = weekTrainings.reduce((a, t) => a + (t.volumeKg ?? 0), 0);
  // 去重口径：已合并/待确认的同场只算一次次数与时长（时长取手表实测）。
  const groups = duplicateGroups(data);
  const pendingGroups = groups.filter((g) => g.status === "pending");
  const mergedGroups = groups.filter((g) => g.status === "merged");
  const keptGroups = groups.filter((g) => g.status === "kept");
  const pairedThisWeek = groups.filter(
    (g) => g.status !== "kept" && g.date >= weekStart,
  );
  const weekCount =
    weekTrainings.length + weekWorkouts.length - pairedThisWeek.length;
  const weekMinutes =
    weekWorkouts.reduce((a, w) => a + (w.activeSec ?? 0) / 60, 0) +
    weekTrainings
      .filter(
        (t) => !pairedThisWeek.some((g) => g.training.id === t.id),
      )
      .reduce((a, t) => a + (t.durationMin ?? 0), 0);
  const suggestionOf = (key: string) => suggestions.find((s) => s.key === key);
  const pending = xunjiPending(data, data.xunji.trainings.length > 0);

  const muscleCount = new Map<string, number>();
  for (const t of data.xunji.trainings.filter((t) => t.date >= monthStart)) {
    for (const m of t.muscleGroups) muscleCount.set(m, (muscleCount.get(m) ?? 0) + 1);
  }
  const muscles = [...muscleCount.entries()].sort((a, b) => b[1] - a[1]);
  const maxMuscle = muscles.length ? (muscles[0] as [string, number])[1] : 0;

  return (
    <div className="space-y-3">
      <Card
        title="近 7 天训练量"
        stamp={`${fmtDate(weekStart)}–${fmtDate(today)} · ${pulledStamp(data.xunji.updatedAt, "训记拉取")} · ${pulledStamp(data.appleSync.updatedAt, "手表拉取")}`}
      >
        <div className="grid grid-cols-3 gap-3">
          <Stat
            label="训练次数"
            value={String(weekCount)}
            sub={
              pairedThisWeek.length
                ? `去重后 · 同场 ${pairedThisWeek.length} 次`
                : `训记 ${weekTrainings.length} · 手表 ${weekWorkouts.length}`
            }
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
            <p className="mb-2.5 text-sm font-medium text-[var(--text)]">训练疲劳度</p>
            <FatigueHuman fatigue={derived.fatigue} />
            <p className="mt-3 text-xs leading-5 text-[var(--faint)]">
              单日负荷 = 手表运动（时长×平均心率/100）+ 训记容量折算，同场重复只计一份（见下方记录去重）；近 7 天与近 42
              天都是指数加权平均。负荷比只作负荷变化描述，不作伤病预测。
            </p>
          </div>
        ) : null}
      </Card>

      <Card
        title="记录去重"
        stamp={dateStamp(groups[0]?.date, 30, "最近一组")}
        right={
          pendingGroups.length ? (
            <span className="rounded-full bg-[#3d3423] px-2.5 py-1 text-xs font-semibold text-[#e8c87a]">
              待确认 {pendingGroups.length} 组
            </span>
          ) : mergedGroups.length ? (
            <span className="text-xs text-[var(--dim)]">
              已合并 {mergedGroups.length} 组
            </span>
          ) : null
        }
      >
        <p className="text-xs leading-5 text-[var(--dim)]">
          同一场训练在训记和手表里各有一条时，负荷与次数只算一份，原始记录不删，随时可拆开。时长几乎一致的高置信组已自动合并；拿不准的在下面等你拍板，确认前先按一份算，不虚高。
        </p>

        {pendingGroups.length ? (
          <>
            <div className="mt-3 space-y-3">
              {pendingGroups.map((g) => {
                const s = suggestionOf(g.key);
                return (
                  <div
                    key={g.key}
                    className="rounded-2xl border border-[#3d3423] bg-[#211c11] p-3.5"
                  >
                    <p className="text-sm font-medium text-[var(--text)]">
                      疑似同一场 · {fmtDate(g.date)}
                    </p>
                    <p className="mt-1.5 text-sm leading-6 text-[var(--dim)]">
                      训记：{xunjiText(g)}
                      <br />
                      手表：{watchText(g)}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-[#e8c87a]">{g.reason}</p>
                    {s ? (
                      <p className="mt-2 rounded-xl bg-[#100f1a] px-3 py-2 text-xs leading-5 text-[#c4b5fd]">
                        Muse 判断：
                        {s.verdict === "same"
                          ? "同一场"
                          : s.verdict === "different"
                            ? "不同场"
                            : "不确定"}
                        ——{s.reason}（建议仅供参考，点下面才生效）
                      </p>
                    ) : null}
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={dedupePending}
                        onClick={() =>
                          onDedupeDecision({ pairKey: g.key, decision: "merged" })
                        }
                        aria-label={`确认${fmtDate(g.date)}是同一场并合并`}
                        className="rounded-full bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50"
                      >
                        是同一场，合并
                      </button>
                      <button
                        type="button"
                        disabled={dedupePending}
                        onClick={() =>
                          onDedupeDecision({ pairKey: g.key, decision: "kept" })
                        }
                        aria-label={`确认${fmtDate(g.date)}是两场都保留`}
                        className="rounded-full bg-[var(--surface-2)] py-2.5 text-sm font-medium text-[var(--text)] disabled:opacity-50"
                      >
                        不是，都保留
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              disabled={judging}
              onClick={() =>
                onJudgeDuplicates(
                  pendingGroups.slice(0, 10).map((g) => ({
                    key: g.key,
                    xunjiText: xunjiText(g),
                    watchText: watchText(g),
                    reason: g.reason,
                  })),
                )
              }
              className="mt-3 w-full rounded-full bg-[#232136] py-2.5 text-sm font-medium text-[#c4b5fd] disabled:opacity-50"
            >
              {judging
                ? "Muse 对比中…"
                : `让 Muse 对比待确认记录（${Math.min(pendingGroups.length, 10)} 组）`}
            </button>
            {judgeError ? (
              <p role="alert" className="mt-2 text-sm text-[#ff6b6b]">
                {judgeError}
              </p>
            ) : null}
          </>
        ) : null}

        {mergedGroups.length ? (
          <div className="mt-3 divide-y divide-[var(--border)]">
            {mergedGroups.slice(0, mergedPaged.visible).map((g) => (
              <div key={g.key} className="flex items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-[var(--text)]">
                    {g.training.title}
                    <span className="ml-2 text-xs text-[var(--dim)]">
                      训记 + 苹果健康{g.auto ? " · 自动合并" : " · 已合并"}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs leading-5 text-[var(--dim)]">
                    {fmtDate(g.date)} · {g.reason}，负荷只计一份
                  </p>
                </div>
                <button
                  type="button"
                  disabled={dedupePending}
                  onClick={() =>
                    onDedupeDecision({
                      pairKey: g.key,
                      decision: g.auto ? "kept" : "clear",
                    })
                  }
                  aria-label={`拆开${fmtDate(g.date)}${g.training.title}的合并`}
                  className="shrink-0 rounded-full bg-[var(--surface-2)] px-3 py-1.5 text-xs text-[var(--dim)] disabled:opacity-50"
                >
                  拆开
                </button>
              </div>
            ))}
            <PagedToggle
              total={mergedGroups.length}
              visible={mergedPaged.visible}
              label="已合并记录"
              summary={`已合并 ${mergedGroups.length} 组，负荷只计一份`}
              onMore={mergedPaged.showMore}
              onCollapse={mergedPaged.collapse}
            />
          </div>
        ) : null}

        {keptGroups.length ? (
          <div className="mt-2 divide-y divide-[var(--border)]">
            {keptGroups.slice(0, keptPaged.visible).map((g) => (
              <div key={g.key} className="flex items-center gap-2 py-2.5">
                <p className="min-w-0 flex-1 truncate text-sm text-[var(--dim)]">
                  {fmtDate(g.date)}「{g.training.title}」已确认是两场，按两份算
                </p>
                <button
                  type="button"
                  disabled={dedupePending}
                  onClick={() =>
                    onDedupeDecision({ pairKey: g.key, decision: "clear" })
                  }
                  aria-label={`撤销${fmtDate(g.date)}都保留的决定`}
                  className="shrink-0 rounded-full bg-[var(--surface-2)] px-3 py-1.5 text-xs text-[var(--dim)] disabled:opacity-50"
                >
                  撤销
                </button>
              </div>
            ))}
            <PagedToggle
              total={keptGroups.length}
              visible={keptPaged.visible}
              label="都保留记录"
              summary={`已确认两场 ${keptGroups.length} 组，按两份算`}
              onMore={keptPaged.showMore}
              onCollapse={keptPaged.collapse}
            />
          </div>
        ) : null}

        {!groups.length ? (
          <Empty text="没有发现重复记录。以后训记与手表同日同类型、时长接近的记录会自动出现在这里。" />
        ) : null}
        {dedupeError ? (
          <p role="alert" className="mt-2 text-sm text-[#ff6b6b]">
            {dedupeError}
          </p>
        ) : null}
      </Card>

      <Card
        title="肌群分布（近 30 天）"
        stamp={`${fmtDate(monthStart)}–${fmtDate(today)} · ${pulledStamp(data.xunji.updatedAt, "训记拉取")}`}
      >
        {pending ? (
          <PendingXunjiCard data={data} refreshingText="正在逐日拉取近 90 天训练（接口限频），分批入库，好了自动更新。" />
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

      <Card
        title="训记训练记录"
        stamp={`${dateStamp(data.xunji.trainings[0]?.date, 14, "最近一次")} · ${pulledStamp(data.xunji.updatedAt, "训记拉取")}`}
      >
        {pending ? (
          <PendingXunjiCard data={data} refreshingText="正在逐日拉取近 90 天训练（接口限频），分批入库，好了自动更新。" />
        ) : data.xunji.trainings.length ? (
          <>
          <div className="divide-y divide-[var(--border)]">
            {data.xunji.trainings.slice(0, trainingsPaged.visible).map((t) => {
              const exercises =
                openId === t.id && trainingDetail.data
                  ? exercisesOf(trainingDetail.data.detail)
                  : [];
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
                      {trainingDetail.isPending ? (
                        <p className="text-sm text-[var(--dim)]">动作明细加载中…</p>
                      ) : trainingDetail.isError ? (
                        <p className="text-sm text-[#ff6b6b]">
                          明细没拉到，汇总照常显示；刷新再看。
                        </p>
                      ) : exercises.length ? (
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
          <PagedToggle
            total={data.xunji.trainings.length}
            visible={trainingsPaged.visible}
            label="训练记录"
            summary={`共 ${data.counts.trainings} 次训练，最近 ${data.xunji.trainings[0] ? `${fmtDate(data.xunji.trainings[0].date)}「${data.xunji.trainings[0].title}」` : "--"}${data.counts.trainings > data.xunji.trainings.length ? `（页面已载最近 ${data.xunji.trainings.length} 次）` : ""}`}
            onMore={trainingsPaged.showMore}
            onCollapse={trainingsPaged.collapse}
          />
          </>
        ) : (
          <Empty text="训记近 90 天没有训练记录。去训记记一次，回来刷新。" />
        )}
      </Card>

      <Card
        title="手表运动记录"
        stamp={`${dateStamp(data.workouts[0] ? dateOf(data.workouts[0].startAt) : null, 14, "最近一次")} · ${pulledStamp(data.appleSync.updatedAt, "手表拉取")}`}
      >
        {data.workouts.length ? (
          <>
          <div className="divide-y divide-[var(--border)]">
            {data.workouts.slice(0, workoutsPaged.visible).map((w) => (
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
          <PagedToggle
            total={data.workouts.length}
            visible={workoutsPaged.visible}
            label="运动记录"
            summary={`共 ${data.counts.workouts} 次运动，最近 ${data.workouts[0] ? `${fmtDate(dateOf(data.workouts[0].startAt))} ${workoutLabel(data.workouts[0].type)}` : "--"}${data.counts.workouts > data.workouts.length ? `（页面已载最近 ${data.workouts.length} 次）` : ""}`}
            onMore={workoutsPaged.showMore}
            onCollapse={workoutsPaged.collapse}
          />
          </>
        ) : (
          <Empty text="手表暂无运动记录" />
        )}
      </Card>
    </div>
  );
}
