import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import { TrendLine } from "../components/charts";
import {
  Bar,
  Card,
  Empty,
  MacroBar,
  PagedToggle,
  PendingXunjiCard,
  Stat,
  usePaged,
  xunjiPending,
} from "../components/ui";
import {
  addDays,
  dateStamp,
  fmtDate,
  latestWeight as latestWeightOf,
  nutritionOf,
  pulledStamp,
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
  const [nutritionDate, setNutritionDate] = useState<string | null>(null);
  const [microsOpen, setMicrosOpen] = useState(false);
  // 洞察折叠：默认前 3 条，展开状态记住（同步 EnergyOS insightsExpanded）
  const [insightsExpanded, setInsightsExpanded] = useState(false);
  useEffect(() => {
    try {
      setInsightsExpanded(localStorage.getItem("jiankang-insights-expanded") === "1");
    } catch {
      // 存储不可用时保持默认折叠
    }
  }, []);
  const toggleInsights = () => {
    setInsightsExpanded((v) => {
      try {
        localStorage.setItem("jiankang-insights-expanded", v ? "0" : "1");
      } catch {
        // 忽略
      }
      return !v;
    });
  };
  const foodPaged = usePaged();
  const bodyPaged = usePaged();
  const [date, setDate] = useState(todayLocal());
  const [weight, setWeight] = useState("");
  const [fat, setFat] = useState("");
  const [formError, setFormError] = useState("");

  const pending = xunjiPending(
    data,
    data.xunji.food.length > 0 || data.xunji.body.length > 0,
  );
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
  const weightInfo = latestWeightOf(data);
  const nutritionDay =
    data.xunji.food.find((d) => d.date === nutritionDate) ?? latestFood;
  const detailDate = openDay ?? nutritionDay?.date ?? null;
  const foodDetail = useQuery({
    queryKey: ["foodDetail", detailDate],
    queryFn: () => api.getFoodDetail({ date: detailDate as string }),
    enabled: !pending && detailDate !== null,
  });
  const mealsFor = (date: string) =>
    detailDate === date ? (foodDetail.data?.meals ?? []) : [];
  const nutrition = nutritionDay
    ? nutritionOf(
        { ...nutritionDay, meals: mealsFor(nutritionDay.date) },
        weightInfo?.kg ?? null,
      )
    : null;
  // 近 7 个有记录的日子：平均只按记录日算，没记的日子不按 0 摊。
  const recentFoodDays = data.xunji.food.slice(0, 7);
  const avgOf = (pick: (d: (typeof recentFoodDays)[number]) => number | null) => {
    const vals = recentFoodDays
      .map(pick)
      .filter((v): v is number => v !== null);
    return vals.length
      ? round(vals.reduce((a, b) => a + b, 0) / vals.length)
      : null;
  };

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

  const insights = derived.insights;
  const shownInsights = insightsExpanded ? insights : insights.slice(0, 3);

  return (
    <div className="space-y-3">
      <Card
        title="洞察"
        stamp={`${dateStamp(derived.readiness?.date, 2, "数据至")} · ${pulledStamp(data.appleSync.updatedAt, "手表拉取")}`}
      >
        <p className="text-xs leading-5 text-[var(--dim)]">
          行为与次日准备指数的关联（中位数差）。样本不够不给结论，只说关联不说导致。
        </p>
        {insights.length === 0 ? (
          <Empty text="还没有足够记录。手表数据积累几天后，入睡偏晚、力量训练、步数等自动标签会开始出关联。" />
        ) : (
          <>
            <div className="mt-1 divide-y divide-[var(--border)]">
              {shownInsights.map((ins) => (
                <div key={ins.key} className="py-3">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-[var(--text)]">
                      {ins.name}
                    </span>
                    {ins.effect !== null && ins.tier !== "样本积累中" ? (
                      <span
                        className="shrink-0 text-[15px] font-bold tabular-nums"
                        style={{ color: ins.effect >= 0 ? "#2fd68f" : "#ff6b6b" }}
                      >
                        {ins.effect >= 0 ? "+" : ""}
                        {ins.effect} 分
                      </span>
                    ) : null}
                    <span className="shrink-0 rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[11px] text-[var(--dim)]">
                      {ins.tier}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-6 text-[var(--dim)]">
                    {ins.tier === "样本积累中" || ins.effect === null
                      ? `已记录：有 ${ins.yesCount} 天 / 无 ${ins.noCount} 天，凑够 5+5 天出初步关联。`
                      : `有「${ins.name}」的次日，准备指数中位数${ins.effect >= 0 ? "高" : "低"}约 ${Math.abs(ins.effect)} 分（有 ${ins.yesCount} 天 / 无 ${ins.noCount} 天${ins.ciLow !== null && ins.ciHigh !== null ? `，区间 ${round(ins.ciLow, 1)} ~ ${round(ins.ciHigh, 1)}` : ""}）。`}
                  </p>
                  {ins.coOccurNote ? (
                    <p className="mt-0.5 text-xs leading-5 text-[var(--faint)]">{ins.coOccurNote}</p>
                  ) : null}
                </div>
              ))}
            </div>
            {insights.length > 3 ? (
              <button
                type="button"
                onClick={toggleInsights}
                aria-expanded={insightsExpanded}
                className="mt-1 flex items-center gap-1 py-1.5 text-sm text-[var(--blue)]"
              >
                {insightsExpanded ? "收起" : `展开全部洞察（共 ${insights.length} 条）`}
                <span aria-hidden="true">{insightsExpanded ? "▴" : "▾"}</span>
              </button>
            ) : null}
          </>
        )}
      </Card>

      <Card
        title="能量平衡"
        stamp={`${dateStamp(latestFood?.date, 7, "饮食数据")} · ${pulledStamp(data.xunji.updatedAt, "训记拉取")}`}
      >
        {pending ? (
          <PendingXunjiCard data={data} refreshingText="正在拉取饮食与身体数据，好了自动更新。" />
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

      {!pending && nutrition && nutritionDay ? (
        <Card
          title="饮食营养"
          stamp={`${dateStamp(nutritionDay.date, 7, "饮食数据")} · ${pulledStamp(data.xunji.updatedAt, "训记拉取")}`}
          right={
            <span className="text-xs text-[var(--dim)]">
              {fmtDate(nutritionDay.date)} · 训记记录
            </span>
          }
        >
          <MacroBar nutrition={nutrition} />
          <div className="mt-3 space-y-2.5">
            {nutrition.macros.map((m) => (
              <div key={m.key}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-[var(--text)]">
                    <span
                      className="mr-1.5 inline-block h-2 w-2 rounded-full"
                      style={{ background: m.color }}
                    />
                    {m.label}
                  </span>
                  <span className="tabular-nums text-[var(--dim)]">
                    {m.grams !== null ? `${round(m.grams)}g` : "--"}
                    {m.kcalShare !== null ? ` · 占热量 ${m.kcalShare}%` : ""}
                  </span>
                </div>
                {m.key === "protein" && nutrition.proteinRange ? (
                  <>
                    <div className="mt-1.5">
                      <Bar
                        pct={
                          m.grams !== null
                            ? (m.grams / nutrition.proteinRange.hi) * 100
                            : 0
                        }
                        color={
                          nutrition.proteinState === "below"
                            ? "#f5a623"
                            : "#2fd68f"
                        }
                        height={6}
                      />
                    </div>
                    <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
                      参考区间 {nutrition.proteinRange.lo}–
                      {nutrition.proteinRange.hi}g（体重{" "}
                      {nutrition.proteinRange.weightKg}kg
                      {weightInfo ? `，${fmtDate(weightInfo.date)}记录` : ""} ×
                      1.6–2.2g/kg，力量训练常见口径，不是处方）
                      {weightInfo && weightInfo.date < addDays(todayLocal(), -30)
                        ? "。体重记录有点旧，更新后区间更准"
                        : ""}
                      。
                    </p>
                  </>
                ) : null}
              </div>
            ))}
          </div>

          {foodDetail.isPending && detailDate === nutritionDay.date ? (
            <p className="mt-4 border-t border-[var(--border)] pt-3 text-sm text-[var(--dim)]">
              分餐明细加载中…
            </p>
          ) : foodDetail.isError && detailDate === nutritionDay.date ? (
            <p className="mt-4 border-t border-[var(--border)] pt-3 text-sm text-[#ff6b6b]">
              分餐明细没拉到，汇总数据照常显示；点右上角刷新再看。
            </p>
          ) : null}
          {nutrition.mealGroups.length ? (
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <p className="text-sm font-medium text-[var(--text)]">分餐</p>
              <div className="mt-2 space-y-2">
                {nutrition.mealGroups.map((g) => (
                  <div
                    key={g.mealType}
                    className="flex items-baseline justify-between gap-2 text-sm"
                  >
                    <span className="text-[var(--text)]">
                      {g.label}
                      <span className="ml-2 text-xs text-[var(--faint)]">
                        {g.items.length} 样
                      </span>
                    </span>
                    <span className="text-right tabular-nums text-[var(--dim)]">
                      {g.calories !== null ? `${Math.round(g.calories)} 千卡` : "--"}
                      <span className="ml-2 text-xs">
                        蛋白 {g.proteinG !== null ? `${round(g.proteinG)}g` : "--"} ·
                        碳水 {g.carbsG !== null ? `${round(g.carbsG)}g` : "--"} · 脂肪{" "}
                        {g.fatG !== null ? `${round(g.fatG)}g` : "--"}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="mt-4 space-y-1.5 border-t border-[var(--border)] pt-3">
            {nutrition.notes.map((note) => (
              <p key={note} className="text-sm leading-6 text-[var(--text)]">
                {note}
              </p>
            ))}
            <p className="text-xs leading-5 text-[var(--faint)]">
              本地规则提示，只看这天的记录；想结合训练安排问，今日页可以让 Muse 分析。
            </p>
          </div>

          <button
            type="button"
            onClick={() => setMicrosOpen((v) => !v)}
            aria-expanded={microsOpen}
            className="mt-3 flex items-center gap-1 py-1 text-sm text-[var(--blue)]"
          >
            微量元素（维生素/矿物质）
            <span aria-hidden="true">{microsOpen ? "▴" : "▾"}</span>
          </button>
          {microsOpen ? (
            nutrition.micros.length ? (
              <div className="mt-1 space-y-1.5">
                {nutrition.micros.map((m) => (
                  <div
                    key={m.name}
                    className="flex justify-between text-sm tabular-nums"
                  >
                    <span className="text-[var(--text)]">{m.name}</span>
                    <span className="text-[var(--dim)]">{m.value}</span>
                  </div>
                ))}
                <p className="text-xs leading-5 text-[var(--faint)]">
                  来自训记食物营养字段汇总，单位以训记原始字段为准。
                </p>
              </div>
            ) : (
              <p className="mt-1 text-sm leading-6 text-[var(--dim)]">
                这天的训记记录只有热量和三大宏量，微量元素没有数据——不按 0 算，也不编。以后同步带上营养字段时这里会自动显示。
              </p>
            )
          ) : null}

          {recentFoodDays.length > 1 ? (
            <p className="mt-3 border-t border-[var(--border)] pt-3 text-xs leading-5 text-[var(--dim)]">
              最近 {recentFoodDays.length} 个记录日平均：摄入{" "}
              {avgOf((d) => d.calories) ?? "--"} 千卡、蛋白{" "}
              {avgOf((d) => d.proteinG) ?? "--"}g（只按有记录的日子算，没记的不摊成 0）。
            </p>
          ) : (
            <p className="mt-3 border-t border-[var(--border)] pt-3 text-xs leading-5 text-[var(--dim)]">
              近 90 天只有 {recentFoodDays.length} 天饮食记录，记满几天后这里会出平均摄入。点下方任意一天，营养详情切到那天。
            </p>
          )}
        </Card>
      ) : null}

      {!pending && data.xunji.food.length ? (
        <Card
          title="饮食记录"
          stamp={`${dateStamp(latestFood?.date, 7, "最近记录")} · ${pulledStamp(data.xunji.updatedAt, "训记拉取")}`}
        >
          <div className="divide-y divide-[var(--border)]">
            {data.xunji.food.slice(0, foodPaged.visible).map((day) => (
              <div key={day.date}>
                <button
                  type="button"
                  onClick={() => {
                    setOpenDay(openDay === day.date ? null : day.date);
                    setNutritionDate(day.date);
                  }}
                  aria-expanded={openDay === day.date}
                  aria-label={`看${fmtDate(day.date)}饮食明细与营养`}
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
                    {foodDetail.isPending ? (
                      <p className="text-sm text-[var(--dim)]">明细加载中…</p>
                    ) : foodDetail.isError ? (
                      <p className="text-sm text-[#ff6b6b]">
                        明细没拉到，汇总照常显示；刷新再看。
                      </p>
                    ) : mealsFor(day.date).length ? (
                      mealsFor(day.date).map((m, i) => (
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
                          <span className="shrink-0 text-right tabular-nums text-[var(--dim)]">
                            {numOf(m.calories) !== null ? `${Math.round(numOf(m.calories) as number)} 千卡` : ""}
                            {numOf(m.proteinG) !== null ? (
                              <span className="block text-xs text-[var(--faint)]">
                                蛋白 {round(numOf(m.proteinG) as number, 1)}g
                              </span>
                            ) : null}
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
          <PagedToggle
            total={data.xunji.food.length}
            visible={foodPaged.visible}
            label="饮食记录"
            summary={`共 ${data.counts.foodDays} 天有记录，最近 ${latestFood ? fmtDate(latestFood.date) : "--"}${data.counts.foodDays > data.xunji.food.length ? `（页面已载最近 ${data.xunji.food.length} 天）` : ""}`}
            onMore={foodPaged.showMore}
            onCollapse={foodPaged.collapse}
          />
        </Card>
      ) : null}

      <Card
        title="身体指标"
        stamp={`${dateStamp(latestWeight?.date, 30, "体重数据")} · ${pulledStamp(data.xunji.updatedAt, "训记拉取")}`}
      >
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
                placeholder="22.5"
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
          <>
          <div className="mt-3 divide-y divide-[var(--border)]">
            {data.bodyLogs.slice(0, bodyPaged.visible).map((l) => (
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
          <PagedToggle
            total={data.bodyLogs.length}
            visible={bodyPaged.visible}
            label="手动记录"
            summary={`手动记录共 ${data.counts.bodyLogs} 条`}
            onMore={bodyPaged.showMore}
            onCollapse={bodyPaged.collapse}
          />
          </>
        ) : null}
      </Card>

      <Card
        title="训记模板"
        stamp={pulledStamp(data.xunji.updatedAt, "训记拉取")}
      >
        {pending ? (
          <PendingXunjiCard data={data} refreshingText="正在拉取饮食与身体数据，好了自动更新。" />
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
