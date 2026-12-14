// 算法层拆分（2026-12-14 同步 EnergyOS 口径）：纯函数，不碰 UI 与网络。
import {
  addDays,
  clamp,
  dateOf,
  mean,
  median,
  nums,
  round,
  sd,
  timeOf,
  todayLocal,
  type Daily,
  type Dashboard,
  type Sleep,
} from "./base";
import { dailyLoadMap } from "./load";
import { bedtimeMin, fmtBedtime, fmtHours, sleepHours } from "./sleep";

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

// ---------- 日志洞察（同步 EnergyOS Insights.tagInsights，自动标签版） ----------
// 行为日 D 的自动标签 vs 次日 D+1 准备指数：中位数差 + 小样本收缩 +
// Bootstrap 置信区间。样本不够不给结论，只说关联不说导致。
export type InsightTier = "样本积累中" | "初步关联" | "较稳定";
export interface TagInsight {
  key: string;
  name: string;
  yesCount: number;
  noCount: number;
  effect: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  tier: InsightTier;
  coOccurNote: string | null;
}

const AUTO_TAGS: { key: string; name: string }[] = [
  { key: "lateBed", name: "入睡偏晚" },
  { key: "shortSleep", name: "睡眠不足" },
  { key: "strength", name: "力量训练" },
  { key: "steps", name: "步数达标" },
  { key: "sedentary", name: "久坐一天" },
  { key: "flights", name: "爬楼达标" },
  { key: "stand", name: "站立充足" },
];

/** 每日自动标签：只在算得出的日子给出 true/false，算不出不进样本。 */
function autoTagsByDate(data: Dashboard): Map<string, Map<string, boolean>> {
  const sleepByEnd = new Map<string, Sleep>();
  for (const s of data.sleep) sleepByEnd.set(dateOf(s.endAt), s);
  const baseBed = median(data.sleep.slice(-30).map(bedtimeMin));
  const strengthDays = new Set<string>();
  for (const w of data.workouts) {
    if (
      (w.type === "traditionalStrengthTraining" || w.type === "functionalStrengthTraining") &&
      (w.activeSec ?? 0) / 60 >= 20
    ) {
      strengthDays.add(dateOf(w.startAt));
    }
  }
  for (const t of data.xunji.trainings) strengthDays.add(t.date);

  const out = new Map<string, Map<string, boolean>>();
  const dates = new Set<string>([
    ...data.daily.map((d) => d.date),
    ...sleepByEnd.keys(),
  ]);
  for (const date of dates) {
    const tags = new Map<string, boolean>();
    const sleep = sleepByEnd.get(date);
    if (sleep && baseBed !== null) {
      tags.set("lateBed", bedtimeMin(sleep) - baseBed >= 60);
    }
    const hours = sleep ? sleepHours(sleep) : null;
    if (hours !== null) tags.set("shortSleep", hours < data.sleepGoalHours - 1);
    // 力量训练：有手表/训记记录覆盖的日子才算得出（以 daily 存在为准）
    const day = data.daily.find((d) => d.date === date);
    if (day) {
      tags.set("strength", strengthDays.has(date));
      if (day.steps !== null) {
        tags.set("steps", day.steps >= 8000);
        tags.set("sedentary", day.steps < 3000);
      }
      if (day.flights !== null) tags.set("flights", day.flights >= 5);
      if (day.standMin !== null) tags.set("stand", day.standMin >= 600);
    }
    if (tags.size) out.set(date, tags);
  }
  return out;
}

function bootstrapMedianDiffCI(
  yes: number[],
  no: number[],
): { lo: number; hi: number } | null {
  if (yes.length < 3 || no.length < 3) return null;
  // 确定性伪随机（LCG），结果可复现，与 EnergyOS 同种子同算法
  let state = 42n;
  const nextInt = (bound: number) => {
    state = (state * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n);
    return Number((state >> 33n) % BigInt(Math.max(1, bound)));
  };
  const diffs: number[] = [];
  for (let i = 0; i < 1000; i++) {
    const y = yes.map(() => yes[nextInt(yes.length)] as number);
    const n = no.map(() => no[nextInt(no.length)] as number);
    const ym = median(y);
    const nm = median(n);
    if (ym !== null && nm !== null) diffs.push(ym - nm);
  }
  if (diffs.length < 100) return null;
  diffs.sort((a, b) => a - b);
  return {
    lo: diffs[Math.floor(diffs.length * 0.025)] as number,
    hi: diffs[Math.min(diffs.length - 1, Math.floor(diffs.length * 0.975))] as number,
  };
}

export function computeInsights(
  data: Dashboard,
  readinessHistory: { date: string; score: number }[],
): TagInsight[] {
  const readinessByDate = new Map(readinessHistory.map((h) => [h.date, h.score]));
  const auto = autoTagsByDate(data);
  const today = todayLocal();
  const cutoff = addDays(today, -89);

  const yesScores = new Map<string, number[]>();
  const noScores = new Map<string, number[]>();
  const yesDates = new Map<string, Set<string>>();
  for (const [date, tags] of auto) {
    if (date < cutoff || date >= today) continue;
    const next = readinessByDate.get(addDays(date, 1));
    if (next === undefined) continue;
    for (const [key, hit] of tags) {
      const bucket = hit ? yesScores : noScores;
      bucket.set(key, [...(bucket.get(key) ?? []), next]);
      if (hit) {
        const set = yesDates.get(key) ?? new Set<string>();
        set.add(date);
        yesDates.set(key, set);
      }
    }
  }

  const nameOf = (key: string) => AUTO_TAGS.find((t) => t.key === key)?.name ?? key;
  const insights: TagInsight[] = [];
  for (const { key, name } of AUTO_TAGS) {
    const yes = yesScores.get(key) ?? [];
    const no = noScores.get(key) ?? [];
    if (!yes.length && !no.length) continue;
    let effect: number | null = null;
    let ci: { lo: number; hi: number } | null = null;
    const ym = median(yes);
    const nm = median(no);
    if (ym !== null && nm !== null && yes.length >= 3 && no.length >= 3) {
      const shrink = Math.min(yes.length, no.length) / (Math.min(yes.length, no.length) + 5);
      effect = round((ym - nm) * shrink, 1);
      ci = bootstrapMedianDiffCI(yes, no);
    }
    const tier: InsightTier =
      yes.length >= 10 && no.length >= 10 && ci !== null && (ci.lo > 0 || ci.hi < 0)
        ? "较稳定"
        : yes.length >= 5 && no.length >= 5
          ? "初步关联"
          : "样本积累中";
    let coOccurNote: string | null = null;
    const myDates = yesDates.get(key);
    if (myDates && myDates.size >= 5) {
      for (const [otherKey, otherDates] of yesDates) {
        if (otherKey === key) continue;
        const overlap = [...myDates].filter((d) => otherDates.has(d)).length;
        if (overlap / myDates.size > 0.8) {
          coOccurNote = `常与「${nameOf(otherKey)}」一起出现，难以分开谁起作用`;
          break;
        }
      }
    }
    insights.push({
      key,
      name,
      yesCount: yes.length,
      noCount: no.length,
      effect,
      ciLow: ci?.lo ?? null,
      ciHigh: ci?.hi ?? null,
      tier,
      coOccurNote,
    });
  }
  return insights.sort((a, b) => Math.abs(b.effect ?? 0) - Math.abs(a.effect ?? 0));
}

