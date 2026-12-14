// 算法层拆分（2026-12-14 同步 EnergyOS 口径）：纯函数，不碰 UI 与网络。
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
export const nums = (xs: (number | null | undefined)[]): number[] =>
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


// ---------- 数据新鲜度（EnergyOS 铁律：每卡标日期，旧数据标旧） ----------
/** date 距今天数（Asia/Shanghai 日历日）；未来日期为负。 */
export function daysAgo(date: string, today: string = todayLocal()): number {
  const ms = new Date(`${today}T12:00:00`).getTime() - new Date(`${date}T12:00:00`).getTime();
  return Math.round(ms / 86400000);
}
/**
 * 卡片数据日期标注：超过 staleAfterDays 天明确标「已旧」，
 * 旧数据不许装成今天的。staleAfterDays 按指标节奏传（手表日指标 2、
 * 饮食 7、体重 30）。
 */
export function dateStamp(
  date: string | null | undefined,
  staleAfterDays = 2,
  label = "数据",
  today: string = todayLocal(),
): string {
  if (!date) return `${label} 无记录`;
  const age = daysAgo(date, today);
  if (age <= 0) return `${label} ${fmtDate(date)}（今天）`;
  if (age === 1) return `${label} ${fmtDate(date)}（昨天）`;
  return age > staleAfterDays
    ? `${label} ${fmtDate(date)} · 已旧（${age} 天前）`
    : `${label} ${fmtDate(date)}（${age} 天前）`;
}
/** 拉取时间标注（同步时刻，Asia/Shanghai）；超 36 小时标旧。 */
export function pulledStamp(iso: string | null | undefined, label = "拉取"): string {
  if (!iso) return `${label} 未同步`;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return `${label} 时间未知`;
  const fmt = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const stale = Date.now() - t.getTime() > 36 * 3600000;
  return `${label} ${fmt.format(t)}${stale ? " · 已旧" : ""}`;
}
