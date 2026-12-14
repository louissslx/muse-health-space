// 算法层拆分（2026-12-14 同步 EnergyOS 口径）：纯函数，不碰 UI 与网络。
import { mean, nums, type Sleep } from "./base";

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

// ---------- 睡眠评分（同步 EnergyOS SleepScore） ----------
// 五项透明拆解：时长 40 / 深睡 20 / REM 15 / 规律 15 / 清醒 10。
// 参照：NSF 成人时长推荐 7–9h；深睡/REM 典型占比量级参考 Ohayon et al.
// (2004) 分期随年龄变化的荟萃分析。空间里没存年龄，按成人段参照并标注。
export interface SleepScorePart {
  key: string;
  label: string;
  weight: number;
  score: number | null;
  detail: string;
}
export interface SleepScore {
  score: number;
  bandLabel: string;
  ageBandLabel: string;
  parts: SleepScorePart[];
}

const SLEEP_REF = { label: "成人（未填年龄）", lo: 7, hi: 9, deepPct: 15, remPct: 20 };

export function computeSleepScore(night: Sleep, recentNights: Sleep[]): SleepScore | null {
  const hours = sleepHours(night);
  if (hours === null || hours <= 0) return null;
  const ref = SLEEP_REF;
  const parts: SleepScorePart[] = [];

  const durationScore =
    hours >= ref.lo && hours <= ref.hi
      ? 100
      : hours < ref.lo
        ? Math.max(0, 100 - (ref.lo - hours) * 25)
        : Math.max(0, 100 - (hours - ref.hi) * 15);
  parts.push({
    key: "duration",
    label: "睡眠时长",
    weight: 40,
    score: durationScore,
    detail: `${fmtHours(hours)}，${ref.label}推荐 ${fmtHours(ref.lo)}–${fmtHours(ref.hi)}`,
  });

  const totalSec = hours * 3600;
  const stagePart = (
    key: string,
    label: string,
    weight: number,
    sec: number | null,
    refPct: number,
  ): SleepScorePart => {
    if (sec === null || totalSec <= 0) {
      return { key, label, weight, score: null, detail: "无分期数据，暂不计入" };
    }
    const pct = (sec / totalSec) * 100;
    return {
      key,
      label,
      weight,
      score: Math.min(100, (pct / refPct) * 100),
      detail: `${Math.round(pct)}%，${ref.label}典型约 ${refPct}%`,
    };
  };
  parts.push(stagePart("deep", "深睡比例", 20, night.deepSec, ref.deepPct));
  parts.push(stagePart("rem", "REM 比例", 15, night.remSec, ref.remPct));

  // 规律 15：近 14 晚睡眠中点波动，≤30 分钟满分，≥120 零分
  const recent = recentNights.slice(-14);
  let midSd: number | null = null;
  if (recent.length >= 5) {
    const mids = recent.map((s) => {
      const start = new Date(s.startAt).getTime();
      const end = new Date(s.endAt).getTime();
      const mid = new Date(start + (end - start) / 2);
      let mins = mid.getHours() * 60 + mid.getMinutes();
      if (mins < 720) mins += 1440;
      return mins;
    });
    const m = mean(mids) as number;
    midSd = Math.sqrt(mids.reduce((a, v) => a + (v - m) ** 2, 0) / mids.length);
  }
  parts.push({
    key: "regularity",
    label: "作息规律",
    weight: 15,
    score: midSd === null ? null : midSd <= 30 ? 100 : Math.max(0, 100 - ((midSd - 30) / 90) * 100),
    detail:
      midSd === null
        ? "晚数不够，暂不计入"
        : `近 ${recent.length} 晚睡眠中点波动 ±${Math.round(midSd)} 分钟`,
  });

  // 清醒 10：夜间清醒占比 ≤5% 满分，≥20% 零分
  if (night.awakeSec !== null) {
    const pct = (night.awakeSec / Math.max(totalSec + night.awakeSec, 1)) * 100;
    parts.push({
      key: "awake",
      label: "夜间清醒",
      weight: 10,
      score: pct <= 5 ? 100 : Math.max(0, 100 - ((pct - 5) / 15) * 100),
      detail: `清醒 ${Math.round(night.awakeSec / 60)} 分钟（${Math.round(pct)}%）`,
    });
  } else {
    parts.push({ key: "awake", label: "夜间清醒", weight: 10, score: null, detail: "无清醒数据，暂不计入" });
  }

  const scored = parts.filter((p) => p.score !== null);
  const wSum = scored.reduce((a, p) => a + p.weight, 0);
  if (!wSum) return null;
  const score = Math.round(
    scored.reduce((a, p) => a + (p.score as number) * p.weight, 0) / wSum,
  );
  return {
    score,
    bandLabel: score >= 85 ? "睡得很好" : score >= 70 ? "睡得不错" : score >= 55 ? "一般" : "睡得较差",
    ageBandLabel: ref.label,
    parts,
  };
}

