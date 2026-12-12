import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One row per local calendar day of Apple Health daily rollups.
export const dailyMetrics = sqliteTable("daily_metrics", {
  date: text("date").primaryKey(),
  steps: real("steps"),
  activeKcal: real("active_kcal"),
  basalKcal: real("basal_kcal"),
  exerciseMin: real("exercise_min"),
  standMin: real("stand_min"),
  distanceM: real("distance_m"),
  hrvMs: real("hrv_ms"),
  restingHr: real("resting_hr"),
  avgHr: real("avg_hr"),
  maxHr: real("max_hr"),
  spo2: real("spo2"),
  respiratoryRate: real("respiratory_rate"),
  wristTempC: real("wrist_temp_c"),
  vo2Max: real("vo2_max"),
  flights: real("flights"),
  walkingHr: real("walking_hr"),
  recordCount: integer("record_count"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const sleepSessions = sqliteTable("sleep_sessions", {
  id: text("id").primaryKey(),
  startAt: text("start_at").notNull(),
  endAt: text("end_at").notNull(),
  timezone: text("timezone").notNull().default("Asia/Shanghai"),
  qualityScore: real("quality_score"),
  awakeSec: real("awake_sec"),
  coreSec: real("core_sec"),
  deepSec: real("deep_sec"),
  remSec: real("rem_sec"),
  unspecifiedSec: real("unspecified_sec"),
  inBedSec: real("in_bed_sec"),
  efficiency: real("efficiency"),
  awakenings: real("awakenings"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const workouts = sqliteTable("workouts", {
  id: text("id").primaryKey(),
  startAt: text("start_at").notNull(),
  endAt: text("end_at").notNull(),
  timezone: text("timezone").notNull().default("Asia/Shanghai"),
  type: text("type").notNull(),
  distanceM: real("distance_m"),
  avgHr: real("avg_hr"),
  maxHr: real("max_hr"),
  energyKcal: real("energy_kcal"),
  activeSec: real("active_sec"),
  isIndoor: text("is_indoor"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 训记 (Xunji) normalized rows. Credentials never land here — only the
// training / food / body facts fetched through the secure connector proxy.
export const xunjiTrainings = sqliteTable("xunji_trainings", {
  id: text("id").primaryKey(),
  date: text("date").notNull(),
  title: text("title").notNull(),
  muscleGroups: text("muscle_groups").notNull().default("[]"),
  exerciseCount: integer("exercise_count"),
  setCount: integer("set_count"),
  volumeKg: real("volume_kg"),
  durationMin: real("duration_min"),
  detailJson: text("detail_json").notNull().default("{}"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const xunjiFoodDays = sqliteTable("xunji_food_days", {
  date: text("date").primaryKey(),
  calories: real("calories"),
  proteinG: real("protein_g"),
  carbsG: real("carbs_g"),
  fatG: real("fat_g"),
  mealsJson: text("meals_json").notNull().default("[]"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const xunjiBodyDays = sqliteTable("xunji_body_days", {
  date: text("date").primaryKey(),
  weightKg: real("weight_kg"),
  bodyFatPct: real("body_fat_pct"),
  muscleKg: real("muscle_kg"),
  detailJson: text("detail_json").notNull().default("{}"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const xunjiTemplates = sqliteTable("xunji_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  detailJson: text("detail_json").notNull().default("{}"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Manual body entries the user types in the space (kept apart from 训记 rows).
export const bodyLogs = sqliteTable("body_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  weightKg: real("weight_kg"),
  bodyFatPct: real("body_fat_pct"),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const syncState = sqliteTable("sync_state", {
  key: text("key").primaryKey(),
  status: text("status").notNull(),
  message: text("message"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const preferences = sqliteTable("preferences", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
