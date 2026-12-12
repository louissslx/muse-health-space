DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE daily_metrics (
  date TEXT PRIMARY KEY,
  steps REAL,
  active_kcal REAL,
  basal_kcal REAL,
  exercise_min REAL,
  stand_min REAL,
  distance_m REAL,
  hrv_ms REAL,
  resting_hr REAL,
  avg_hr REAL,
  max_hr REAL,
  spo2 REAL,
  respiratory_rate REAL,
  wrist_temp_c REAL,
  vo2_max REAL,
  flights REAL,
  walking_hr REAL,
  record_count INTEGER,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE sleep_sessions (
  id TEXT PRIMARY KEY,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  quality_score REAL,
  awake_sec REAL,
  core_sec REAL,
  deep_sec REAL,
  rem_sec REAL,
  unspecified_sec REAL,
  in_bed_sec REAL,
  efficiency REAL,
  awakenings REAL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE workouts (
  id TEXT PRIMARY KEY,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  type TEXT NOT NULL,
  distance_m REAL,
  avg_hr REAL,
  max_hr REAL,
  energy_kcal REAL,
  active_sec REAL,
  is_indoor TEXT,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE xunji_trainings (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  title TEXT NOT NULL,
  muscle_groups TEXT NOT NULL DEFAULT '[]',
  exercise_count INTEGER,
  set_count INTEGER,
  volume_kg REAL,
  duration_min REAL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE xunji_food_days (
  date TEXT PRIMARY KEY,
  calories REAL,
  protein_g REAL,
  carbs_g REAL,
  fat_g REAL,
  meals_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE xunji_body_days (
  date TEXT PRIMARY KEY,
  weight_kg REAL,
  body_fat_pct REAL,
  muscle_kg REAL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE xunji_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE body_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  weight_kg REAL,
  body_fat_pct REAL,
  note TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE sync_state (
  key TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  message TEXT,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE preferences (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
