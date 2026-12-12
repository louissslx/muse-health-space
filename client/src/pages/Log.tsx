import { useState, type FormEvent } from "react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import { TrendLine } from "../components/charts";
import { Card, Empty, PendingXunji, Stat } from "../components/ui";
import {
  addDays,
  fmtDate,
  round,
  todayLocal,
  type Dashboard,
  type Derived,
} from "../lib/model";

const MEAL_LABEL: Record<string, string> = {
  morning: "早餐",
  noon: "午餐",
  evening: "晚餐",
  night: "夜宵",
  snack: "加餐",
};

function mealName(m: Record<string, unknown>): string {
  const t = typeof m.mealType === "string" ? m.mealType : "";
  return MEAL_LABEL[t] ?? (t || "餐食");
}
const numOf = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function LogPage({
  data,
  derived,
  onAddBodyLog,
  onDeleteBodyLog,
  bodyPending,
  bodyError,
}: {
  data: Dashboard;
  derived: Derived;
  onAddBodyLog: (v: { date: string; weightKg: number | null; bodyFatPct: number | null }) => void;
  onDeleteBodyLog: (id: number) => void;
  bodyPending: boolean;
  bodyError: string;
}) {
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [date, setDate] = useState(todayLocal());
  const [weight, setWeight] = useState("");
  const [fat, setFat] = useState("");
  const [formError, setFormError] = useState("");

  const pending = data.xunji.status === "pending" || (data.xunji.status === "refreshing" && !data.xunji.food.length && !data.xunji.body.length);
  const latestFood = data.xunji.food[0];
  const foodDaily = latestFood ? data.daily.find((d) => d.date === latestFood.date) : undefined;
  const expenditure =
    foodDaily?.activeKcal != null && foodDaily?.basalKcal != null
      ? foodDaily.activeKcal + foodDaily.basalKcal
      : null;
  const balance =
    latestFood?.calories != null && expenditure !== null
      ? latestFood.calories - expenditure
      : null;

  // 体重序列：训记 + 手动，同一天手动优先
  const weightMap = new Map<string, number>();
  for (const b of [...data.xunji.body].reverse()) {
    if (b.weightKg !== null) weightMap.set(b.date, b.weightKg);
  }
  for (const l of [...data.bodyLogs].reverse()) {
    if (l.weightKg !== null) weightMap.set(l.date, l.weightKg);
  }
  const weightSeries = [...weightMap.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, value]) => ({ date, value }));
  const latestWeight = weightSeries.length ? weightSeries[weightSeries.length - 1] : undefined;
  const latestFat =
    data.bodyLogs.find((l) => l.bodyFatPct !== null) ??
    data.xunji.body.find((b) => b.bodyFatPct !== null);
  const latestFatValue = latestFat?.bodyFatPct ?? null;
  const latestFatDate = latestFat?.date ?? null;
  const weightStale =
    latestWeight !== undefined && latestWeight.date < addDays(todayLocal(), -30);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const w = weight.trim() ? Number(weight) : null;
    const f = fat.trim() ? Number(fat) : null;
    if (w === null && f === null) {
      setFormError("体重和体脂至少填一个");
      return;
    }
    if (w !== null && !(w >= 30 && w <= 250)) {
      setFormError("体重应在 30–250kg 之间");
      return;
    }
    if (f !== null && !(f >= 3 && f <= 60)) {
      setFormError("体脂应在 3–60% 之间");
      return;
    }
    setFormError("");
    onAddBodyLog({ date, weightKg: w, bodyFatPct: f });
    setWeight("");
    setFat("");
  };

  return (
    <div className="space-y-3">
      <Card title="能量平衡">
        {pending ? (
          <PendingXunji title={data.xunji.status === "refreshing" ? "训记同步中" : "待接入训记"} message={data.xunji.status === "refreshing" ? "正在拉取饮食与身体数据，好了自动更新。" : data.xunji.message} />
        ) : latestFood ? (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-4xl font-bold tabular-nums text-[var(--text)]">
                {balance !== null ? `${balance >= 0 ? "+" : ""}${Math.round(balance)}` : "--"}
                <span className="ml-1 text-sm font-normal text-[var(--dim)]">千卡</span>
              </p>
              <p className="text-right text-sm tabular-nums text-[var(--dim)]">
                {fmtDate(latestFood.date)}
                <br />
                摄入 {Math.round(latestFood.calories ?? 0)}
                {expenditure !== null ? ` / 消耗 ${Math.round(expenditure)}` : " / 消耗无数据"}
              </p>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3">
              <Stat label="蛋白质" value={latestFood.proteinG != null ? String(round(latestFood.proteinG)) : "--"} unit="g" />
              <Stat label="碳水" value={latestFood.carbsG != null ? String(round(latestFood.carbsG)) : "--"} unit="g" />
              <Stat label="脂肪" value={latestFood.fatG != null ? String(round(latestFood.fatG)) : "--"} unit="g" />
            </div>
            {latestFood.date < addDays(todayLocal(), -7) ? (
              <p className="mt-3 text-xs leading-5 text-[var(--faint)]">
                最近一次饮食记录是 {fmtDate(latestFood.date)}，这几天训记里没记，平衡按那天算。
              </p>
            ) : null}
          </>
        ) : (
          <Empty text="训记近 90 天没有饮食记录。记了之后刷新，这里就有能量平衡。" />
        )}
      </Card>

      {!pending && data.xunji.food.length ? (
        <Card title="饮食记录">
          <div className="divide-y divide-[var(--border)]">
            {data.xunji.food.slice(0, 14).map((day) => (
              <div key={day.date}>
                <button
                  type="button"
                  onClick={() => setOpenDay(openDay === day.date ? null : day.date)}
                  aria-expanded={openDay === day.date}
                  className="flex w-full items-center justify-between py-3 text-left"
                >
                  <span className="text-sm font-medium text-[var(--text)]">{fmtDate(day.date)}</span>
                  <span className="text-sm tabular-nums text-[var(--dim)]">
                    {day.calories != null ? `${Math.round(day.calories)} 千卡` : "--"}
                    <span className="ml-2 text-[var(--faint)]">
                      蛋白 {day.proteinG != null ? round(day.proteinG) : "--"}g
                    </span>
                  </span>
                </button>
                {openDay === day.date ? (
                  <div className="space-y-1.5 pb-3">
                    {day.meals.length ? (
                      day.meals.map((m, i) => (
                        <div key={i} className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="min-w-0 truncate text-[var(--text)]">
                            <span className="mr-2 text-xs text-[var(--faint)]">{mealName(m)}</span>
                            {typeof m.name === "string" ? m.name : "食物"}
                            {numOf(m.amount) !== null ? (
                              <span className="ml-1 text-xs text-[var(--dim)]">
                                {numOf(m.amount)}
                                {typeof m.unit === "string" ? m.unit : "g"}
                              </span>
                            ) : null}
                          </span>
                          <span className="shrink-0 tabular-nums text-[var(--dim)]">
                            {numOf(m.calories) !== null ? `${Math.round(numOf(m.calories) as number)} 千卡` : ""}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-[var(--dim)]">这天只有汇总，没有明细。</p>
                    )}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card title="身体指标">
        <div className="grid grid-cols-2 gap-3">
          <Stat
            label="体重"
            value={latestWeight ? String(round(latestWeight.value, 1)) : "--"}
            unit="kg"
            sub={latestWeight ? `${fmtDate(latestWeight.date)} 记录` : "暂无记录"}
          />
          <Stat
            label="体脂率"
            value={latestFatValue !== null ? String(round(latestFatValue, 1)) : "--"}
            unit="%"
            sub={latestFatDate ? `${fmtDate(latestFatDate)} 记录` : "暂无记录"}
          />
        </div>
        {weightStale ? (
          <p className="mt-2 text-xs leading-5 text-[#f5a623]">
            体重已经一个多月没更新了，称一次记下来，趋势才准。
          </p>
        ) : null}
        {weightSeries.length >= 2 ? (
          <div className="mt-3">
            <TrendLine points={weightSeries} color="#2fd68f" unit="kg" digits={1} height={150} />
          </div>
        ) : null}
        <form onSubmit={submit} className="mt-4 border-t border-[var(--border)] pt-4">
          <p className="text-sm font-medium text-[var(--text)]">记一次体重</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <label className="text-xs text-[var(--dim)]">
              日期
              <input
                type="date"
                aria-label="记录日期"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[var(--surface-2)] px-2.5 py-2 text-sm text-[var(--text)]"
              />
            </label>
            <label className="text-xs text-[var(--dim)]">
              体重 kg
              <input
                type="number"
                inputMode="decimal"
                {...FIELDS.addBodyLog.weightKg}
                aria-label="体重公斤"
                placeholder="70.0"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[var(--surface-2)] px-2.5 py-2 text-sm text-[var(--text)]"
              />
            </label>
            <label className="text-xs text-[var(--dim)]">
              体脂 %
              <input
                type="number"
                inputMode="decimal"
                {...FIELDS.addBodyLog.bodyFatPct}
                aria-label="体脂率百分比"
                placeholder="20.0"
                value={fat}
                onChange={(e) => setFat(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[var(--surface-2)] px-2.5 py-2 text-sm text-[var(--text)]"
              />
            </label>
          </div>
          {formError || bodyError ? (
            <p role="alert" className="mt-2 text-sm text-[#ff6b6b]">
              {formError || bodyError}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={bodyPending}
            className="mt-3 w-full rounded-full bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50"
          >
            {bodyPending ? "保存中…" : "保存记录"}
          </button>
        </form>
        {data.bodyLogs.length ? (
          <div className="mt-3 divide-y divide-[var(--border)]">
            {data.bodyLogs.slice(0, 6).map((l) => (
              <div key={l.id} className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-[var(--dim)]">{fmtDate(l.date)} 手动</span>
                <span className="tabular-nums text-[var(--text)]">
                  {l.weightKg !== null ? `${round(l.weightKg, 1)}kg` : ""}
                  {l.bodyFatPct !== null ? ` · ${round(l.bodyFatPct, 1)}%` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => onDeleteBodyLog(l.id)}
                  aria-label={`删除${fmtDate(l.date)}的记录`}
                  className="rounded-full bg-[var(--surface-2)] px-3 py-1 text-xs text-[var(--dim)]"
                >
                  删除
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      <Card title="训记模板">
        {pending ? (
          <PendingXunji title={data.xunji.status === "refreshing" ? "训记同步中" : "待接入训记"} message={data.xunji.status === "refreshing" ? "正在拉取饮食与身体数据，好了自动更新。" : data.xunji.message} />
        ) : data.xunji.templates.length ? (
          <div className="flex flex-wrap gap-2">
            {data.xunji.templates.map((t) => (
              <span
                key={t.id}
                className="rounded-full bg-[var(--surface-2)] px-3 py-1.5 text-sm text-[var(--text)]"
              >
                {t.name}
              </span>
            ))}
          </div>
        ) : (
          <Empty text="训记 Agent 模板文件夹还是空的。在训记里建了模板，刷新后会显示在这里。" />
        )}
        <p className="mt-2 text-xs text-[var(--faint)]">
          同步状态：{data.xunji.message ?? data.xunji.status}
          {derived.latestDaily ? "" : ""}
        </p>
      </Card>
    </div>
  );
}
