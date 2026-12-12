// Host-capable Apple Health fetch for 健康. Contracts are extracted at build
// time into @space/privileged; the spec below must stay self-contained
// (only `z` is available in the generated contract module).
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";
import { execFile } from "node:child_process";

export const Contracts = definePrivilegedContracts({
  fetchAppleHealth: {
    request: z.object({ days: z.number().int().min(7).max(400) }),
    response: z.object({
      fetchedAtMs: z.number(),
      coverageWarning: z.string().nullable(),
      daily: z.array(
        z.object({
          date: z.string(),
          steps: z.number().nullable(),
          activeKcal: z.number().nullable(),
          basalKcal: z.number().nullable(),
          exerciseMin: z.number().nullable(),
          standMin: z.number().nullable(),
          distanceM: z.number().nullable(),
          hrvMs: z.number().nullable(),
          restingHr: z.number().nullable(),
          avgHr: z.number().nullable(),
          maxHr: z.number().nullable(),
          spo2: z.number().nullable(),
          respiratoryRate: z.number().nullable(),
          wristTempC: z.number().nullable(),
          vo2Max: z.number().nullable(),
          flights: z.number().nullable(),
          walkingHr: z.number().nullable(),
          recordCount: z.number().int().nullable(),
        }),
      ),
      sleep: z.array(
        z.object({
          id: z.string(),
          startAt: z.string(),
          endAt: z.string(),
          timezone: z.string(),
          qualityScore: z.number().nullable(),
          awakeSec: z.number().nullable(),
          coreSec: z.number().nullable(),
          deepSec: z.number().nullable(),
          remSec: z.number().nullable(),
          unspecifiedSec: z.number().nullable(),
          inBedSec: z.number().nullable(),
          efficiency: z.number().nullable(),
          awakenings: z.number().nullable(),
        }),
      ),
      workouts: z.array(
        z.object({
          id: z.string(),
          startAt: z.string(),
          endAt: z.string(),
          timezone: z.string(),
          type: z.string(),
          distanceM: z.number().nullable(),
          avgHr: z.number().nullable(),
          maxHr: z.number().nullable(),
          energyKcal: z.number().nullable(),
          activeSec: z.number().nullable(),
          isIndoor: z.string().nullable(),
        }),
      ),
    }),
    timeoutMs: 120000,
  },
});

const HEALTH_CLI = "/opt/hatch/bin/health-cli";
const FIELDS = [
  "step_count",
  "active_energy_burned_kcal",
  "basal_energy_burned_kcal",
  "apple_exercise_time_sum",
  "apple_stand_time_sum",
  "distance_walking_running_meters",
  "heart_rate_variability_ms",
  "resting_hr_average_bpm",
  "hr_average_bpm",
  "hr_max_bpm",
  "oxygen_saturation_average",
  "respiratory_rate_average",
  "apple_sleeping_wrist_temperature_average",
  "vo2_max",
  "flights_climbed",
  "walking_heart_rate_average_average",
].join(",");

type Json = Record<string, unknown>;

function runCli(args: string[]): Promise<Json> {
  return new Promise((resolve, reject) => {
    execFile(HEALTH_CLI, args, { timeout: 90000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      if (err) {
        reject(new Error(`health-cli 失败：${err.message}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout) as Json);
      } catch {
        reject(new Error("health-cli 输出不是 JSON"));
      }
    });
  });
}

function n(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function s(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

// Local date (Asia/Shanghai) as YYYY-MM-DD, offset by whole days.
function localDate(offsetDays: number): string {
  const now = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function recordsOf(payload: Json): Json[] {
  if (Array.isArray(payload.records)) return payload.records as Json[];
  // Multi-device windows group metrics per node; take the richest group
  // rather than adding values across devices.
  const groups = payload.node_groups;
  if (Array.isArray(groups)) {
    let best: Json[] = [];
    for (const g of groups as Json[]) {
      const recs = Array.isArray(g.records) ? (g.records as Json[]) : [];
      if (recs.length > best.length) best = recs;
    }
    return best;
  }
  return [];
}

function coverageWarningOf(payload: Json): string | null {
  const cov = payload.coverage as Json | undefined;
  if (!cov || cov.complete === true) return null;
  return s(cov.warning);
}

async function fetchAppleHealth(days: number) {
  const end = localDate(0);
  const start = localDate(-(days - 1));
  const sleepStart = localDate(-days);
  const [metrics, sleep, workouts] = await Promise.all([
    runCli([
      "query", "metrics", "--provider", "healthkit",
      "--start-date", start, "--end-date", end,
      "--interval", "daily", "--fields", FIELDS,
    ]),
    runCli([
      "query", "sessions", "--provider", "healthkit", "--category", "sleep",
      "--start-date", sleepStart, "--end-date", end,
    ]),
    runCli([
      "query", "sessions", "--provider", "healthkit", "--category", "workout",
      "--start-date", start, "--end-date", end,
    ]),
  ]);

  const daily = recordsOf(metrics)
    .filter((r) => s(r.date))
    .map((r) => ({
      date: String(r.date),
      steps: n(r.step_count),
      activeKcal: n(r.active_energy_burned_kcal),
      basalKcal: n(r.basal_energy_burned_kcal),
      exerciseMin: n(r.apple_exercise_time_sum),
      standMin: n(r.apple_stand_time_sum),
      distanceM: n(r.distance_walking_running_meters),
      hrvMs: n(r.heart_rate_variability_ms),
      restingHr: n(r.resting_hr_average_bpm),
      avgHr: n(r.hr_average_bpm),
      maxHr: n(r.hr_max_bpm),
      spo2: n(r.oxygen_saturation_average),
      respiratoryRate: n(r.respiratory_rate_average),
      wristTempC: n(r.apple_sleeping_wrist_temperature_average),
      vo2Max: n(r.vo2_max),
      flights: n(r.flights_climbed),
      walkingHr: n(r.walking_heart_rate_average_average),
      recordCount: n(r.record_count) === null ? null : Math.round(n(r.record_count) as number),
    }));

  const sleepRows = recordsOf(sleep)
    .filter((r) => s(r.id) && s(r.start_datetime) && s(r.end_datetime))
    .map((r) => ({
      id: String(r.id),
      startAt: String(r.start_datetime),
      endAt: String(r.end_datetime),
      timezone: s(r.timezone) ?? "Asia/Shanghai",
      qualityScore: n(r.quality_score),
      awakeSec: n(r.sleep_awake_duration_sec),
      coreSec: n(r.sleep_core_duration_sec),
      deepSec: n(r.sleep_deep_duration_sec),
      remSec: n(r.sleep_rem_duration_sec),
      unspecifiedSec: n(r.sleep_asleep_unspecified_duration_sec),
      inBedSec: n(r.sleep_in_bed_duration_sec),
      efficiency: n(r.sleep_efficiency),
      awakenings: n(r.number_of_awakenings),
    }));

  const workoutRows = recordsOf(workouts)
    .filter((r) => s(r.id) && s(r.start_datetime) && s(r.end_datetime))
    .map((r) => ({
      id: String(r.id),
      startAt: String(r.start_datetime),
      endAt: String(r.end_datetime),
      timezone: s(r.timezone) ?? "Asia/Shanghai",
      type: s(r.workout_type) ?? "other",
      distanceM: n(r.distance_meters),
      avgHr: n(r.hr_average_bpm),
      maxHr: n(r.hr_max_bpm),
      energyKcal: n(r.energy_burned_kcal),
      activeSec: n(r.active_duration_sec),
      isIndoor: s(r.is_indoor),
    }));

  return {
    fetchedAtMs: Date.now(),
    coverageWarning:
      coverageWarningOf(metrics) ?? coverageWarningOf(sleep) ?? coverageWarningOf(workouts),
    daily,
    sleep: sleepRows,
    workouts: workoutRows,
  };
}

export const handlers = definePrivilegedHandlers(Contracts, {
  fetchAppleHealth: async (args) => fetchAppleHealth(args.days),
});
