// 算法层入口：按 EnergyOS 同步口径拆为 base/sleep/load/nutrition/readiness
// 五个纯函数文件，本文件只做派生汇总与统一转出，页面 import 不变。
// 准备指数采用个人基线 z-score 法（思路参考 Plews/Laursen 的
// HRV-guided training 研究与公开透明公式，如 miband-pulse 权重结构；
// 公式为本空间原创，未复制代码）。Apple Health 的 HRV 是 SDNN 口径，
// 与研究中常用的 rMSSD 不同，因此只和自己的基线比。
import {
  addDays,
  clamp,
  dateOf,
  mean,
  median,
  nums,
  round,
  sd,
  todayLocal,
  type Daily,
  type Dashboard,
  type Sleep,
} from "./base";
import { dailyLoadMap, fatigueHuman } from "./load";
import { computeInsights, computeReadiness, type Readiness, type TagInsight } from "./readiness";
import { bedtimeMin, computeSleepScore, sleepHours, type SleepScore } from "./sleep";

export * from "./base";
export * from "./sleep";
export * from "./load";
export * from "./nutrition";
export * from "./readiness";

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
  fatigue: { atl: number; ctl: number; tsb: number; acwr: number | null } | null;
  sleepScore: SleepScore | null;
  insights: TagInsight[];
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
    fatigue = {
      atl: round(atl, 1),
      ctl: round(ctl, 1),
      tsb: round(ctl - atl, 1),
      acwr: ctl >= 1 ? round(atl / ctl, 2) : null,
    };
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
    sleepScore: latestSleep ? computeSleepScore(latestSleep, data.sleep) : null,
    insights: computeInsights(data, readinessHistory),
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
  } else if (fatigue && fatigue.tsb < -10) {
    const fh = fatigueHuman(fatigue.tsb);
    out.push(`训练状态「${fh.label}」：${fh.conclusion}（状态余额 ${fatigue.tsb}）。`);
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

