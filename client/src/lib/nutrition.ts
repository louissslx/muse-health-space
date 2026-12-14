// 算法层拆分（2026-12-14 同步 EnergyOS 口径）：纯函数，不碰 UI 与网络。
import { nums, round, type Dashboard } from "./base";

// ---------- 饮食营养（同步 EnergyOS 0.4 饮食详情思路） ----------
// 只用训记真实记录：热量 + 三大宏量 + 分餐明细。微量元素接口没给
// 就明说无数据，不按 0 算；新同步若带 micros 才展示。
export type FoodDay = Dashboard["xunji"]["food"][number];

export interface MealGroup {
  mealType: string;
  label: string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  items: Record<string, unknown>[];
}

export interface Nutrition {
  date: string;
  calories: number | null;
  macros: {
    key: "protein" | "carbs" | "fat";
    label: string;
    grams: number | null;
    kcalShare: number | null; // 占三大宏量热量 %
    color: string;
  }[];
  /** 按体重 1.6–2.2g/kg 的蛋白参考区间（力量训练常见口径，非处方） */
  proteinRange: { lo: number; hi: number; weightKg: number } | null;
  proteinState: "below" | "in" | "above" | null;
  mealGroups: MealGroup[];
  micros: { name: string; value: number }[];
  notes: string[];
}

const MEAL_LABELS: Record<string, string> = {
  morning: "早餐",
  noon: "午餐",
  evening: "晚餐",
  night: "夜宵",
  snack: "加餐",
};
const MEAL_ORDER = ["morning", "noon", "evening", "snack", "night"];

const numOf = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

export function nutritionOf(day: FoodDay, weightKg: number | null): Nutrition {
  const p = day.proteinG;
  const c = day.carbsG;
  const f = day.fatG;
  const macroKcal =
    p !== null && c !== null && f !== null ? p * 4 + c * 4 + f * 9 : null;
  const share = (grams: number | null, per: number) =>
    grams !== null && macroKcal && macroKcal > 0
      ? round((grams * per * 100) / macroKcal)
      : null;

  const proteinRange =
    weightKg !== null && weightKg > 0
      ? { lo: round(weightKg * 1.6), hi: round(weightKg * 2.2), weightKg }
      : null;
  const proteinState =
    p === null || proteinRange === null
      ? null
      : p < proteinRange.lo
        ? "below"
        : p > proteinRange.hi
          ? "above"
          : "in";

  const byMeal = new Map<string, Record<string, unknown>[]>();
  for (const m of day.meals) {
    const t = typeof m.mealType === "string" && m.mealType ? m.mealType : "other";
    byMeal.set(t, [...(byMeal.get(t) ?? []), m]);
  }
  const sumField = (items: Record<string, unknown>[], field: string) => {
    const vals = nums(items.map((m) => numOf(m[field])));
    return vals.length ? round(vals.reduce((a, b) => a + b, 0), 1) : null;
  };
  const mealGroups: MealGroup[] = [...byMeal.entries()]
    .sort(
      ([a], [b]) =>
        (MEAL_ORDER.indexOf(a) === -1 ? 99 : MEAL_ORDER.indexOf(a)) -
        (MEAL_ORDER.indexOf(b) === -1 ? 99 : MEAL_ORDER.indexOf(b)),
    )
    .map(([mealType, items]) => ({
      mealType,
      label: MEAL_LABELS[mealType] ?? mealType,
      calories: sumField(items, "calories"),
      proteinG: sumField(items, "proteinG"),
      carbsG: sumField(items, "carbsG"),
      fatG: sumField(items, "fatG"),
      items,
    }));

  const microTotals = new Map<string, number>();
  for (const m of day.meals) {
    const micros = m.micros;
    if (micros && typeof micros === "object" && !Array.isArray(micros)) {
      for (const [name, v] of Object.entries(
        micros as Record<string, unknown>,
      )) {
        const n = numOf(v);
        if (n !== null) microTotals.set(name, (microTotals.get(name) ?? 0) + n);
      }
    }
  }

  const notes: string[] = [];
  if (proteinState === "below" && p !== null && proteinRange) {
    notes.push(
      `蛋白 ${round(p)}g，低于按体重算的参考下限 ${proteinRange.lo}g，还差约 ${proteinRange.lo - round(p)}g（一个鸡蛋约 6g、一勺蛋白粉约 20g）。`,
    );
  } else if (proteinState === "in" && p !== null && proteinRange) {
    notes.push(
      `蛋白 ${round(p)}g，在参考区间 ${proteinRange.lo}–${proteinRange.hi}g 内，力量训练够用了。`,
    );
  } else if (proteinState === "above" && p !== null && proteinRange) {
    notes.push(`蛋白 ${round(p)}g，高于参考上限 ${proteinRange.hi}g，多了不额外长肌肉，注意总热量。`);
  }
  const fatShare = share(f, 9);
  if (fatShare !== null && fatShare >= 40) {
    notes.push(`脂肪占热量约 ${fatShare}%，偏高，碳水被挤占了，训练日可以把一部分脂肪换成主食。`);
  }
  const carbShare = share(c, 4);
  if (carbShare !== null && carbShare < 30 && day.calories !== null) {
    notes.push(`碳水占热量约 ${carbShare}%，偏低；练大肌群那天碳水太少容易没劲。`);
  }
  if (!notes.length && day.calories !== null) {
    notes.push("这天宏量结构没有明显短板，继续按这个配比吃就行。");
  }

  return {
    date: day.date,
    calories: day.calories,
    macros: [
      { key: "protein", label: "蛋白质", grams: p, kcalShare: share(p, 4), color: "#2fd68f" },
      { key: "carbs", label: "碳水", grams: c, kcalShare: share(c, 4), color: "#f5a623" },
      { key: "fat", label: "脂肪", grams: f, kcalShare: share(f, 9), color: "#4da3ff" },
    ],
    proteinRange,
    proteinState,
    mealGroups,
    micros: [...microTotals.entries()].map(([name, value]) => ({
      name,
      value: round(value, 1),
    })),
    notes,
  };
}

/** 最近体重（手动优先，其次训记），带日期供标注新旧。 */
export function latestWeight(
  data: Dashboard,
): { kg: number; date: string } | null {
  const manual = data.bodyLogs.find((l) => l.weightKg !== null);
  const xunji = data.xunji.body.find((b) => b.weightKg !== null);
  if (manual && manual.weightKg !== null) {
    if (!xunji || manual.date >= xunji.date) {
      return { kg: manual.weightKg, date: manual.date };
    }
  }
  return xunji && xunji.weightKg !== null
    ? { kg: xunji.weightKg, date: xunji.date }
    : null;
}

