// 算法层：纯函数，不碰 UI 与网络。准备指数采用个人基线 z-score 法
// （思路参考 Plews/Laursen 的 HRV-guided training 研究与公开的透明公式
// 实现，如 miband-pulse 的权重结构；公式为本空间原创，未复制代码）。
// Apple Health 的 HRV 是 SDNN 口径，与研究中常用的 rMSSD 不同，
// 因此只和自己的基线比，不和他人或文献阈值比。

import type { ApiResponse } from "../api";
import type { api } from "../api";

export type Dashboard = ApiResponse<typeof api, "getDashboard">;
export type Daily = Dashboard["daily"][number];
export type Sleep = Dashboard["sleep"][number];
export type Workout = Dashboard["workouts"][number];
export type XunjiTraining = Dashboard["xunji"]["trainings"][number];

// ---------- 基础工具 ----------
export const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
export const round = (v: number, d = 0) => {
  const p = 10 ** d;
  return Math.round(v * p) / p;
};
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}
export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
export function sd(xs: number[]): number | null {
  const m = mean(xs);
  if (m === null || xs.length < 2) return null;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}
const nums = (xs: (number | null | undefined)[]): number[] =>
  xs.filter((v): v is number => typeof v === "number" && Number.isFinite(v));

// ---------- 日期 ----------
export const dateOf = (dt: string) => dt.slice(0, 10);
export const timeOf = (dt: string) => dt.slice(11, 16);
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  const p = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function fmtDate(date: string): string {
  const [, m = "1", d = "1"] = date.split("-");
  return `${Number(m)}月${Number(d)}日`;
}
export function fmtDateFull(date: string): string {
  const dt = new Date(`${date}T12:00:00`);
  const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][dt.getDay()];
  return `${fmtDate(date)} ${week}`;
}
/** 用户与手表数据都在 Asia/Shanghai，日期一律按该时区算。 */
export const todayLocal = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

// ---------- 睡眠 ----------
export function sleepHours(s: Sleep): number | null {
  const staged = nums([s.coreSec, s.deepSec, s.remSec, s.unspecifiedSec]);
  if (staged.length) return staged.reduce((a, b) => a + b, 0) / 3600;
  if (s.inBedSec !== null) return Math.max(0, s.inBedSec - (s.awakeSec ?? 0)) / 3600;
  return null;
}
/** 入睡时刻分钟数，凌晨入睡记为 24 点之后，便于算规律性。 */
export function bedtimeMin(s: Sleep): number {
  const h = Number(s.startAt.slice(11, 13));
  const m = Number(s.startAt.slice(14, 16));
  const v = h * 60 + m;
  return v < 12 * 60 ? v + 1440 : v;
}
export const fmtBedtime = (min: number) => {
  const v = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
};
export const fmtHours = (h: number | null) =>
  h === null ? "--" : `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, "0")}m`;

// ---------- 训练负荷 ----------
export function workoutLoad(w: Workout): number {
  const min = (w.activeSec ?? 0) / 60;
  if (min > 0 && w.avgHr) return (min * w.avgHr) / 100;
  return (w.energyKcal ?? 0) / 10;
}
/** 每日总负荷：手表运动 + 训记容量（kg/500 折算，避免力量训练被低估）。 */
export function dailyLoadMap(data: Dashboard): Map<string, number> {
  const map = new Map<string, number>();
  for (const w of data.workouts) {
    const d = dateOf(w.startAt);
    map.set(d, (map.get(d) ?? 0) + workoutLoad(w));
  }
  for (const t of data.xunji.trainings) {
    if (t.volumeKg) map.set(t.date, (map.get(t.date) ?? 0) + t.volumeKg / 500);
  }
  return map;
}

// ---------- 准备指数 ----------
export interface ReadinessPart {
  key: string;
  label: string;
  weight: number;
  score: number | null;
  detail: string;
}
export interface Readiness {
  date: string;
  score: number;
  band: "green" | "yellow" | "red";
  bandLabel: string;
  parts: ReadinessPart[];
  hrvZ: number | null;
  rhrZ: number | null;
}

export function computeReadiness(
  data: Dashboard,
  sleep: Sleep,
  sleepGoal: number,
): Readiness | null {
  const anchor = dateOf(sleep.endAt);
  const dailyByDate = new Map(data.daily.map((d) => [d.date, d]));
  // 锚点日指标可能还没同步全，允许往前找 2 天内最近有 HRV/静息心率的一天。
  let today: Daily | undefined;
  for (let i = 0; i <= 2; i++) {
    const d = dailyByDate.get(addDays(anchor, -i));
    if (d && (d.hrvMs !== null || d.restingHr !== null)) {
      today = d;
      break;
    }
  }
  const baseDaily = data.daily.filter(
    (d) => d.date < anchor && d.date >= addDays(anchor, -30),
  );
  const baseSleep = data.sleep.filter(
    (s) => dateOf(s.endAt) < anchor && dateOf(s.endAt) >= addDays(anchor, -30),
  );
  const parts: ReadinessPart[] = [];

  // 睡眠时长 20：对用户目标
  const hours = sleepHours(sleep);
  parts.push({
    key: "sleep",
    label: "睡眠时长",
    weight: 20,
    score:
      hours === null
        ? null
        : hours >= sleepGoal
          ? clamp(92 + (hours - sleepGoal) * 6, 0, 100)
          : clamp(92 - (sleepGoal - hours) * 30, 5, 100),
    detail:
      hours === null
        ? "无睡眠时长数据"
        : `睡了 ${fmtHours(hours)}，目标 ${sleepGoal}h`,
  });

  // 睡眠规律 5：入睡时刻偏离近 30 天中位
  const baseBed = median(baseSleep.map(bedtimeMin));
  const bedDev = baseBed === null ? null : Math.abs(bedtimeMin(sleep) - baseBed);
  parts.push({
    key: "regularity",
    label: "睡眠规律",
    weight: 5,
    score: bedDev === null ? null : clamp(90 - bedDev * 0.55, 10, 100),
    detail:
      bedDev === null || baseBed === null
        ? "基线不足"
        : `${timeOf(sleep.startAt)} 入睡，平时约 ${fmtBedtime(baseBed)}，偏离 ${Math.round(bedDev)} 分钟`,
  });

  // HRV 35：ln 变换后对 30 天基线 z-score（SDNN 口径，只和自己比）
  const baseHrv = nums(baseDaily.map((d) => d.hrvMs)).filter((v) => v > 0);
  const lnBase = baseHrv.map(Math.log);
  const lnMean = mean(lnBase);
  const lnSd = Math.max(sd(lnBase) ?? 0.15, 0.08);
  const hrvZ =
    today?.hrvMs && lnMean !== null && baseHrv.length >= 5
      ? (Math.log(today.hrvMs) - lnMean) / lnSd
      : null;
  parts.push({
    key: "hrv",
    label: "HRV",
    weight: 35,
    score: hrvZ === null ? null : clamp(68 + 17 * hrvZ, 3, 100),
    detail:
      hrvZ === null || !today?.hrvMs
        ? "HRV 数据不足（需近 30 天至少 5 天）"
        : `${round(today.hrvMs)}ms，基线中位 ${round(median(baseHrv) ?? 0)}ms，z=${round(hrvZ, 2)}`,
  });

  // 静息心率 20：高于基线反向扣分，+5bpm 以上额外预警
  const baseRhr = nums(baseDaily.map((d) => d.restingHr));
  const rhrMean = mean(baseRhr);
  const rhrSd = Math.max(sd(baseRhr) ?? 2, 1.5);
  const rhrDelta =
    today?.restingHr != null && rhrMean !== null ? today.restingHr - rhrMean : null;
  const rhrZ = rhrDelta !== null && baseRhr.length >= 5 ? rhrDelta / rhrSd : null;
  parts.push({
    key: "rhr",
    label: "静息心率",
    weight: 20,
    score:
      rhrZ === null || rhrDelta === null
        ? null
        : clamp(68 - 16 * rhrZ - Math.max(0, rhrDelta - 5) * 4, 3, 100),
    detail:
      rhrZ === null || !today?.restingHr
        ? "静息心率数据不足"
        : `${round(today.restingHr)}bpm，基线约 ${round(rhrMean ?? 0)}bpm，${rhrDelta !== null && rhrDelta >= 0 ? "+" : ""}${round(rhrDelta ?? 0, 1)}bpm`,
  });

  // 腕温 10：偏离基线中位
  const baseTemp = median(nums(baseDaily.map((d) => d.wristTempC)));
  const tempDev =
    today?.wristTempC != null && baseTemp !== null
      ? Math.abs(today.wristTempC - baseTemp)
      : null;
  parts.push({
    key: "temp",
    label: "睡眠腕温",
    weight: 10,
    score: tempDev === null ? null : clamp(88 - Math.max(0, tempDev - 0.12) * 110, 5, 100),
    detail:
      tempDev === null || today?.wristTempC == null
        ? "腕温数据缺失"
        : `${round(today.wristTempC, 1)}°C，偏离基线 ${round(tempDev, 2)}°C`,
  });

  // 呼吸+血氧 5
  const baseResp = median(nums(baseDaily.map((d) => d.respiratoryRate)));
  const baseSpo2 = median(nums(baseDaily.map((d) => d.spo2)));
  const respDev =
    today?.respiratoryRate != null && baseResp !== null
      ? Math.abs(today.respiratoryRate - baseResp)
      : null;
  const spo2Drop =
    today?.spo2 != null && baseSpo2 !== null ? Math.max(0, baseSpo2 - today.spo2) : null;
  parts.push({
    key: "resp",
    label: "呼吸与血氧",
    weight: 5,
    score:
      respDev === null && spo2Drop === null
        ? null
        : clamp(
            88 - Math.max(0, (respDev ?? 0) - 0.8) * 12 - (spo2Drop ?? 0) * 800,
            5,
            100,
          ),
    detail:
      today?.respiratoryRate == null && today?.spo2 == null
        ? "呼吸/血氧数据缺失"
        : `呼吸 ${today?.respiratoryRate != null ? round(today.respiratoryRate, 1) : "--"} 次/分，血氧 ${today?.spo2 != null ? `${round(today.spo2 * 100, 1)}%` : "--"}`,
  });

  // 昨日训练负荷 10：对近 42 天有训练日的中位负荷
  const loads = dailyLoadMap(data);
  const yesterday = addDays(anchor, -1);
  const yLoad = loads.get(yesterday) ?? 0;
  const baseLoads = [...loads.entries()]
    .filter(([d, v]) => d < yesterday && d >= addDays(anchor, -42) && v > 0)
    .map(([, v]) => v);
  const medLoad = median(baseLoads);
  const loadRatio = medLoad && medLoad > 0 ? yLoad / medLoad : null;
  parts.push({
    key: "load",
    label: "昨日训练负荷",
    weight: 10,
    score:
      loadRatio === null
        ? yLoad > 0
          ? 70
          : 88
        : clamp(90 - 26 * loadRatio, 15, 90),
    detail:
      yLoad <= 0
        ? "昨日无训练记录"
        : `昨日负荷 ${round(yLoad, 1)}，约为平时训练日的 ${loadRatio !== null ? `${round(loadRatio * 100)}%` : "--"}`,
  });

  const usable = parts.filter((p) => p.score !== null);
  if (!usable.length) return null;
  const wSum = usable.reduce((a, p) => a + p.weight, 0);
  const score = Math.round(
    usable.reduce((a, p) => a + (p.score as number) * p.weight, 0) / wSum,
  );
  const band = score >= 70 ? "green" : score >= 40 ? "yellow" : "red";
  return {
    date: anchor,
    score,
    band,
    bandLabel:
      band === "green" ? "状态很好，可以正常练" : band === "yellow" ? "一般，量力而行" : "优先恢复",
    parts,
    hrvZ,
    rhrZ,
  };
}

// ---------- 派生汇总 ----------
export interface Derived {
  latestSleep: Sleep | null;
  readiness: Readiness | null;
  anchorDaily: Daily | null;
  latestDaily: Daily | null;
  battery: number | null;
  stress: number | null;
  stressLabel: string;
  outputPct: number | null;
  sleepDebt7: { hours: number; nights: number } | null;
  avgSleep7: number | null;
  avgSleep30: number | null;
  consistency: { sdMin: number; score: number; nights: number } | null;
  fatigue: { atl: number; ctl: number; tsb: number } | null;
  advice: string[];
  readinessHistory: { date: string; score: number }[];
}

export function derive(data: Dashboard): Derived {
  const goal = data.sleepGoalHours;
  const latestSleep = data.sleep.length ? (data.sleep[data.sleep.length - 1] as Sleep) : null;
  const readiness = latestSleep ? computeReadiness(data, latestSleep, goal) : null;
  const anchor = readiness?.date ?? latestSleep ? dateOf((latestSleep as Sleep).endAt) : null;
  const anchorDaily =
    (anchor ? data.daily.find((d) => d.date === anchor) : undefined) ??
    (data.daily.length ? (data.daily[data.daily.length - 1] as Daily) : null);
  const latestDaily = data.daily.length
    ? (data.daily[data.daily.length - 1] as Daily)
    : null;

  // 体能输出：锚点日活动能量 / (近30天中位 × 1.4)
  const baseActive = median(
    nums(
      data.daily
        .filter((d) => !anchor || (d.date < anchor && d.date >= addDays(anchor, -30)))
        .map((d) => d.activeKcal),
    ),
  );
  const outputPct =
    anchorDaily?.activeKcal != null && baseActive
      ? clamp((anchorDaily.activeKcal / (baseActive * 1.4)) * 100, 0, 150)
      : null;
  const battery =
    readiness !== null
      ? clamp(Math.round(readiness.score - (outputPct ?? 0) * 0.32), 3, 100)
      : null;

  const stress =
    readiness && (readiness.hrvZ !== null || readiness.rhrZ !== null)
      ? clamp(
          Math.round(38 - 14 * (readiness.hrvZ ?? 0) + 10 * (readiness.rhrZ ?? 0)),
          3,
          97,
        )
      : null;
  const stressLabel =
    stress === null ? "无数据" : stress < 30 ? "放松" : stress < 55 ? "状态正常" : stress < 75 ? "偏高" : "很高";

  const last7 = data.sleep.slice(-7);
  const sleepDebt7 = last7.length
    ? {
        hours: round(
          last7.reduce((a, s) => a + Math.max(0, goal - (sleepHours(s) ?? goal)), 0),
          1,
        ),
        nights: last7.length,
      }
    : null;
  const avgSleep7 = mean(nums(last7.map(sleepHours)));
  const avgSleep30 = mean(nums(data.sleep.slice(-30).map(sleepHours)));
  const bedSds = sd(data.sleep.slice(-14).map(bedtimeMin));
  const consistency =
    bedSds !== null
      ? {
          sdMin: Math.round(bedSds),
          score: Math.round(clamp(100 - bedSds * 0.7, 5, 100)),
          nights: Math.min(14, data.sleep.length),
        }
      : null;

  // 训练疲劳度 ATL(7d)/CTL(42d) 指数加权，TSB=CTL-ATL
  let fatigue: Derived["fatigue"] = null;
  if (latestDaily) {
    const loads = dailyLoadMap(data);
    let atl = 0;
    let ctl = 0;
    for (let i = 89; i >= 0; i--) {
      const d = addDays(latestDaily.date, -i);
      const load = loads.get(d) ?? 0;
      atl += (load - atl) / 7;
      ctl += (load - ctl) / 42;
    }
    fatigue = { atl: round(atl, 1), ctl: round(ctl, 1), tsb: round(ctl - atl, 1) };
  }

  const readinessHistory = data.sleep
    .map((s) => {
      const r = computeReadiness(data, s, goal);
      return r ? { date: r.date, score: r.score } : null;
    })
    .filter((v): v is { date: string; score: number } => v !== null);

  return {
    latestSleep,
    readiness,
    anchorDaily,
    latestDaily,
    battery,
    stress,
    stressLabel,
    outputPct: outputPct === null ? null : Math.round(outputPct),
    sleepDebt7,
    avgSleep7,
    avgSleep30,
    consistency,
    fatigue,
    advice: buildAdvice(data, readiness, sleepDebt7, fatigue),
    readinessHistory,
  };
}

function buildAdvice(
  data: Dashboard,
  readiness: Readiness | null,
  debt: Derived["sleepDebt7"],
  fatigue: Derived["fatigue"],
): string[] {
  if (!readiness) return ["还没有足够的睡眠数据，戴着手表睡一晚，明早就有准备指数了。"];
  const out: string[] = [];
  const yesterday = addDays(readiness.date, -1);
  const yTrain = data.xunji.trainings.find((t) => t.date === yesterday);
  const yWorkout = data.workouts.find((w) => dateOf(w.startAt) === yesterday);
  if (readiness.band === "green") {
    out.push(
      yTrain
        ? `准备度 ${readiness.score}，昨天练了${yTrain.title}，今天可以正常上量，注意别连着冲同一肌群。`
        : `准备度 ${readiness.score}，恢复不错，今天适合正常训练或把强度拉上去。`,
    );
  } else if (readiness.band === "yellow") {
    out.push(
      `准备度 ${readiness.score}，状态一般：今天降一点量，技术动作和有氧为主，别冲极限。`,
    );
  } else {
    out.push(`准备度只有 ${readiness.score}，今天优先恢复：散步、拉伸、早点睡，训练往后挪。`);
  }
  const worst = [...readiness.parts]
    .filter((p) => p.score !== null)
    .sort((a, b) => (a.score as number) - (b.score as number))[0];
  if (worst && (worst.score as number) < 55) {
    out.push(`主要拖累是「${worst.label}」：${worst.detail}。`);
  }
  if (debt && debt.hours >= 3) {
    out.push(`近 ${debt.nights} 晚累计睡眠债务约 ${debt.hours}h，今晚尽量提前半小时上床。`);
  } else if (fatigue && fatigue.tsb < -8) {
    out.push(`训练疲劳度偏高（TSB ${fatigue.tsb}），安排一天低强度或休息更划算。`);
  } else if (!yTrain && !yWorkout && readiness.band !== "red") {
    out.push("昨天没有训练记录，今天动起来正好。");
  }
  return out.slice(0, 3);
}

// ---------- 指标卡基线 ----------
export interface MetricStat {
  latest: number | null;
  latestDate: string | null;
  baseline: number | null;
  delta: number | null;
  series: { date: string; value: number }[];
}
export function metricStat(
  data: Dashboard,
  pick: (d: Daily) => number | null,
): MetricStat {
  const series = data.daily
    // 今天还没同步全（半天数据）时不拿它当最新值
    .filter((d) => !(d.date === todayLocal() && (d.recordCount ?? 48) < 24))
    .map((d) => ({ date: d.date, value: pick(d) }))
    .filter((v): v is { date: string; value: number } => v.value !== null);
  const last = series.length ? series[series.length - 1] : undefined;
  const baseline = last
    ? median(
        series
          .filter((v) => v.date < last.date && v.date >= addDays(last.date, -30))
          .map((v) => v.value),
      )
    : null;
  return {
    latest: last?.value ?? null,
    latestDate: last?.date ?? null,
    baseline,
    delta: last && baseline !== null ? last.value - baseline : null,
    series,
  };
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
