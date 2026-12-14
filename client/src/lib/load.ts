// 算法层拆分（2026-12-14 同步 EnergyOS 口径）：纯函数，不碰 UI 与网络。
import {
  addDays,
  dateOf,
  round,
  todayLocal,
  type Dashboard,
  type Workout,
  type XunjiTraining,
} from "./base";

// ---------- 训练疲劳度人话（同步 EnergyOS FatigueHumanView） ----------
export interface FatigueHuman {
  index: number; // 0 新鲜 1 正常 2 疲劳 3 过载
  label: string;
  conclusion: string;
  color: string;
}
export function fatigueHuman(tsb: number): FatigueHuman {
  if (tsb >= 5) return { index: 0, label: "新鲜", conclusion: "状态新鲜，适合上强度或冲一冲", color: "#2fd68f" };
  if (tsb >= -10) return { index: 1, label: "正常", conclusion: "状态正常，按计划练没问题", color: "#4da3ff" };
  if (tsb >= -20) return { index: 2, label: "疲劳", conclusion: "疲劳在积累，今天别连着冲", color: "#f5a623" };
  return { index: 3, label: "过载", conclusion: "疲劳较深，安排减量或休息", color: "#ff6b6b" };
}

// ---------- 记录去重（同步 EnergyOS 0.4） ----------
// 同一场训练常同时在训记与苹果健康手表里各有一条（训记时长与手表
// 几乎一致就是同步过去的）。本地规则先行：高置信自动合并展示，
// 中置信进待确认由用户拍板（也可让 Muse 辅助判断）；原始记录
// 永不删除，合并只是展示与计算层标记，可拆开还原。
// 计算口径：已合并与待确认都只计一份负荷（取两边较大者），
// 用户选「都保留」后才按两场算。
export interface DuplicateGroup {
  key: string;
  date: string;
  confidence: "high" | "medium";
  reason: string;
  /** pending=待确认 merged=已合并（含自动） kept=用户确认是两场 */
  status: "pending" | "merged" | "kept";
  auto: boolean;
  training: XunjiTraining;
  workout: Workout;
}

const TITLE_TYPE: [RegExp, string][] = [
  [/自行车|骑行/, "cycling"],
  [/跑步|慢跑/, "running"],
  [/步行|走路|散步/, "walking"],
  [/远足|徒步|登山/, "hiking"],
  [/羽毛球/, "badminton"],
  [/游泳/, "swimming"],
  [/瑜伽/, "yoga"],
];
const STRENGTH_TYPES = new Set([
  "traditionalStrengthTraining",
  "functionalStrengthTraining",
]);

/** 训记记录推断的类型：有肌群/多个动作按力量，标题命中按对应运动。 */
function trainingKind(t: XunjiTraining): string | null {
  for (const [re, kind] of TITLE_TYPE) if (re.test(t.title)) return kind;
  if (t.muscleGroups.length || (t.exerciseCount ?? 0) > 1) return "strength";
  return null;
}
function kindMatches(kind: string | null, w: Workout): boolean | null {
  if (kind === null) return null;
  if (kind === "strength") return STRENGTH_TYPES.has(w.type);
  return w.type === kind;
}

const dedupeCache = new WeakMap<Dashboard, DuplicateGroup[]>();

export function duplicateGroups(data: Dashboard): DuplicateGroup[] {
  const cached = dedupeCache.get(data);
  if (cached) return cached;

  interface Candidate {
    training: XunjiTraining;
    workout: Workout;
    score: number;
    confidence: "high" | "medium";
    reason: string;
  }
  const candidates: Candidate[] = [];
  for (const t of data.xunji.trainings) {
    const kind = trainingKind(t);
    const tStart =
      typeof t.detail.startAt === "string" ? t.detail.startAt : null;
    for (const w of data.workouts) {
      if (dateOf(w.startAt) !== t.date) continue;
      const match = kindMatches(kind, w);
      if (match === false) continue;
      const tMin = t.durationMin;
      const wMin = w.activeSec !== null ? w.activeSec / 60 : null;
      const ratio =
        tMin && wMin ? Math.min(tMin, wMin) / Math.max(tMin, wMin) : null;
      // 时长差太多不硬凑：低于 0.4 更像两场或手表只记了一段。
      if (ratio !== null && ratio < 0.4) continue;
      if (ratio === null && match !== true) continue;

      let confidence: "high" | "medium" = "medium";
      let reason: string;
      // 训记带开始时间时（新同步起）：开始差 ≤10 分钟且重叠过半 = 高置信
      const startDiffMin =
        tStart && tStart.length >= 16
          ? Math.abs(
              (new Date(tStart.replace(" ", "T")).getTime() -
                new Date(w.startAt.replace(" ", "T")).getTime()) /
                60000,
            )
          : null;
      if (
        startDiffMin !== null &&
        Number.isFinite(startDiffMin) &&
        startDiffMin <= 10 &&
        ratio !== null &&
        ratio >= 0.5
      ) {
        confidence = "high";
        reason = `开始时间只差 ${Math.round(startDiffMin)} 分钟，时长重叠大半`;
      } else if (
        match === true &&
        ratio !== null &&
        ratio >= 0.9 &&
        tMin !== null &&
        wMin !== null &&
        Math.abs(tMin - wMin) <= 6
      ) {
        confidence = "high";
        reason = `同日同类型，时长 ${round(tMin)} 分钟对 ${round(wMin)} 分钟，几乎一致`;
      } else if (ratio !== null && tMin !== null && wMin !== null) {
        reason = `同日${match === true ? "同类型" : ""}记录，时长 ${round(tMin)} 分钟对 ${round(wMin)} 分钟`;
      } else {
        reason = "同日同类型记录，时长数据不全";
      }
      const score =
        (match === true ? 2 : 0) + (ratio ?? 0) + (confidence === "high" ? 2 : 0);
      candidates.push({ training: t, workout: w, score, confidence, reason });
    }
  }

  // 全局贪心配对：一边一条记录只进一组，分数高的先配。
  candidates.sort((a, b) => b.score - a.score);
  const usedTrainings = new Set<string>();
  const usedWorkouts = new Set<string>();
  const groups: DuplicateGroup[] = [];
  for (const c of candidates) {
    if (usedTrainings.has(c.training.id) || usedWorkouts.has(c.workout.id)) {
      continue;
    }
    usedTrainings.add(c.training.id);
    usedWorkouts.add(c.workout.id);
    const key = `${c.training.id}::${c.workout.id}`;
    const decision = data.dedupeDecisions[key];
    const auto = c.confidence === "high" && decision === undefined;
    groups.push({
      key,
      date: c.training.date,
      confidence: c.confidence,
      reason: c.reason,
      status:
        decision === "kept"
          ? "kept"
          : decision === "merged" || c.confidence === "high"
            ? "merged"
            : "pending",
      auto,
      training: c.training,
      workout: c.workout,
    });
  }
  groups.sort((a, b) => (a.date < b.date ? 1 : -1));
  dedupeCache.set(data, groups);
  return groups;
}

// ---------- 训练负荷 ----------
export function workoutLoad(w: Workout): number {
  const min = (w.activeSec ?? 0) / 60;
  if (min > 0 && w.avgHr) return (min * w.avgHr) / 100;
  return (w.energyKcal ?? 0) / 10;
}
/**
 * 每日总负荷：手表运动 + 训记容量（kg/500 折算，避免力量训练被低估）。
 * 疑似重复组（已合并/待确认）只计一份，取手表负荷与容量折算的较大者；
 * 用户确认是两场（kept）后按两份算。
 */
export function dailyLoadMap(data: Dashboard): Map<string, number> {
  const map = new Map<string, number>();
  const add = (date: string, v: number) =>
    map.set(date, (map.get(date) ?? 0) + v);
  const pairedTrainings = new Set<string>();
  const pairedWorkouts = new Set<string>();
  for (const g of duplicateGroups(data)) {
    if (g.status === "kept") continue;
    pairedTrainings.add(g.training.id);
    pairedWorkouts.add(g.workout.id);
    add(
      g.date,
      Math.max(workoutLoad(g.workout), (g.training.volumeKg ?? 0) / 500),
    );
  }
  for (const w of data.workouts) {
    if (!pairedWorkouts.has(w.id)) add(dateOf(w.startAt), workoutLoad(w));
  }
  for (const t of data.xunji.trainings) {
    if (t.volumeKg && !pairedTrainings.has(t.id)) {
      add(t.date, t.volumeKg / 500);
    }
  }
  return map;
}


/**
 * 训练负荷日序列 —— 曲线口径（同步 EnergyOS，防复发）：
 * 输出原始日值、不平滑不插值；有手表日数据覆盖且无训练 = 休息日 0；
 * 没数据覆盖 = null 断点（不按 0 算）。今天还没过完且无训练时也是
 * null，不提前判休息日。
 */
export function dailyLoadSeries(
  data: Dashboard,
  start: string,
  days: number,
): { date: string; value: number | null }[] {
  const loads = dailyLoadMap(data);
  const covered = new Set(data.daily.map((d) => d.date));
  const today = todayLocal();
  const out: { date: string; value: number | null }[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i);
    const load = loads.get(date);
    if (load !== undefined && load > 0) {
      out.push({ date, value: round(load, 1) });
    } else if (covered.has(date) && date < today) {
      out.push({ date, value: 0 });
    } else {
      out.push({ date, value: null });
    }
  }
  return out;
}

export const WORKOUT_LABEL: Record<string, string> = {
  traditionalStrengthTraining: "力量训练",
  functionalStrengthTraining: "功能性力量",
  cycling: "骑行",
  running: "跑步",
  walking: "步行",
  hiking: "徒步",
  badminton: "羽毛球",
  swimming: "游泳",
  yoga: "瑜伽",
  other: "运动",
};
export const workoutLabel = (t: string) => WORKOUT_LABEL[t] ?? t;
