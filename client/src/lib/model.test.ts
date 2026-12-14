// 算法回归单测：锁住与 EnergyOS 对齐的口径，改公式先改这里并说明。
// 运行：bun test client/src/lib/model.test.ts
import { describe, expect, test } from "bun:test";
import {
  computeReadiness,
  computeSleepScore,
  dailyLoadMap,
  dailyLoadSeries,
  dateStamp,
  duplicateGroups,
  fatigueHuman,
  median,
  nutritionOf,
  type Dashboard,
  type Daily,
  type Sleep,
} from "./model";

function daily(date: string, patch: Partial<Daily> = {}): Daily {
  return {
    date,
    steps: 8000,
    activeKcal: 500,
    basalKcal: 1600,
    exerciseMin: 30,
    standMin: 600,
    distanceM: 6000,
    hrvMs: 50,
    restingHr: 60,
    avgHr: 75,
    maxHr: 150,
    spo2: 0.98,
    respiratoryRate: 14,
    wristTempC: 36.5,
    vo2Max: 40,
    flights: 5,
    walkingHr: 100,
    recordCount: 48,
    ...patch,
  };
}
function sleep(endDate: string, patch: Partial<Sleep> = {}): Sleep {
  return {
    id: `s-${endDate}`,
    startAt: `${endDate}T00:00:00`,
    endAt: `${endDate}T08:00:00`,
    timezone: "Asia/Shanghai",
    qualityScore: null,
    awakeSec: 900,
    coreSec: 4.5 * 3600,
    deepSec: 1.2 * 3600,
    remSec: 1.6 * 3600,
    unspecifiedSec: 0,
    inBedSec: 8.25 * 3600,
    efficiency: 95,
    awakenings: 1,
    ...patch,
  };
}
function dashboard(patch: Partial<Dashboard> = {}): Dashboard {
  return {
    daily: [],
    sleep: [],
    workouts: [],
    xunji: {
      status: "connected",
      message: null,
      updatedAt: null,
      trainings: [],
      food: [],
      body: [],
      templates: [],
    },
    bodyLogs: [],
    appleSync: { status: "ok", message: null, updatedAt: null },
    sleepGoalHours: 8,
    dedupeDecisions: {},
    aiAnalysis: null,
    counts: { trainings: 0, workouts: 0, foodDays: 0, bodyLogs: 0 },
    ...patch,
  };
}

describe("基础与新鲜度", () => {
  test("median 偶数取中间两数均值", () => {
    expect(median([1, 3, 2, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  test("旧数据标旧，不装今天", () => {
    expect(dateStamp("2026-12-01", 2, "数据", "2026-12-14")).toContain("已旧");
    expect(dateStamp("2026-12-14", 2, "数据", "2026-12-14")).toContain("今天");
  });
});

describe("睡眠评分（EnergyOS 五项）", () => {
  test("8h 左右分期正常应为不错以上", () => {
    const night = sleep("2026-12-14");
    const score = computeSleepScore(night, [night]);
    expect(score).not.toBeNull();
    expect(score?.score).toBeGreaterThanOrEqual(70);
    expect(score?.parts.map((p) => p.weight)).toEqual([40, 20, 15, 15, 10]);
  });
  test("无时长返回 null，不编分", () => {
    const night = sleep("2026-12-14", {
      coreSec: null,
      deepSec: null,
      remSec: null,
      unspecifiedSec: null,
      inBedSec: null,
    });
    expect(computeSleepScore(night, [night])).toBeNull();
  });
});

describe("准备指数基线", () => {
  test("正对个人基线约 68 分上下", () => {
    const days: Daily[] = [];
    const nights: Sleep[] = [];
    for (let i = 30; i >= 1; i--) {
      const d = new Date(2026, 11, 14 - i);
      const iso = d.toISOString().slice(0, 10);
      days.push(daily(iso, { hrvMs: 48 + (i % 5), restingHr: 59 + (i % 3) }));
      nights.push(sleep(iso));
    }
    days.push(daily("2026-12-14", { hrvMs: 50, restingHr: 60 }));
    const data = dashboard({ daily: days, sleep: nights });
    const r = computeReadiness(data, sleep("2026-12-14"), 8);
    expect(r).not.toBeNull();
    expect(r?.score).toBeGreaterThanOrEqual(58);
    expect(r?.score).toBeLessThanOrEqual(82);
  });
});

describe("负荷与去重口径", () => {
  const training = {
    id: "t1",
    date: "2026-12-10",
    title: "背·二头",
    muscleGroups: ["背"],
    exerciseCount: 5,
    setCount: 15,
    volumeKg: 5000,
    durationMin: 60,
    detail: {},
  };
  const workout = {
    id: "w1",
    startAt: "2026-12-10T19:00:00",
    endAt: "2026-12-10T20:00:00",
    timezone: "Asia/Shanghai",
    type: "traditionalStrengthTraining",
    distanceM: null,
    avgHr: 110,
    maxHr: 150,
    energyKcal: 300,
    activeSec: 3600,
    isIndoor: null,
  };
  test("同场高置信自动合并，负荷只计一份", () => {
    const data = dashboard({
      workouts: [workout],
      xunji: {
        status: "connected",
        message: null,
        updatedAt: null,
        trainings: [training],
        food: [],
        body: [],
        templates: [],
      },
    });
    const groups = duplicateGroups(data);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.status).toBe("merged");
    // 取较大者：手表 60*110/100=66，容量折算 5000/500=10 → 66，不是 76
    expect(dailyLoadMap(data).get("2026-12-10")).toBe(66);
  });
  test("曲线：休息日=0、没数据断点、原始值不平滑", () => {
    const data = dashboard({
      daily: [daily("2026-12-08"), daily("2026-12-10")],
      workouts: [workout],
    });
    const series = dailyLoadSeries(data, "2026-12-08", 4);
    expect(series).toEqual([
      { date: "2026-12-08", value: 0 },
      { date: "2026-12-09", value: null },
      { date: "2026-12-10", value: 66 },
      { date: "2026-12-11", value: null },
    ]);
  });
  test("疲劳人话四档边界", () => {
    expect(fatigueHuman(5).label).toBe("新鲜");
    expect(fatigueHuman(-10).label).toBe("正常");
    expect(fatigueHuman(-20).label).toBe("疲劳");
    expect(fatigueHuman(-21).label).toBe("过载");
  });
});

describe("饮食营养", () => {
  test("蛋白参考区间按体重 1.6–2.2g/kg", () => {
    const n = nutritionOf(
      {
        date: "2026-12-13",
        calories: 2200,
        proteinG: 100,
        carbsG: 250,
        fatG: 70,
        meals: [],
      },
      75,
    );
    expect(n.proteinRange).toEqual({ lo: 120, hi: 165, weightKg: 75 });
    expect(n.proteinState).toBe("below");
    expect(n.micros).toEqual([]);
  });
});
