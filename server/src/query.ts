// 读与小写入：dashboard 查询（近 90 天聚合瘦身，明细按条拉）、
// 睡眠目标/手动体重/去重决定。拉取在 refresh.ts，AI 在 ai.ts。
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { asc, count, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const num = z.number().nullable();

const dailyRow = z.object({
  date: z.string(),
  steps: num,
  activeKcal: num,
  basalKcal: num,
  exerciseMin: num,
  standMin: num,
  distanceM: num,
  hrvMs: num,
  restingHr: num,
  avgHr: num,
  maxHr: num,
  spo2: num,
  respiratoryRate: num,
  wristTempC: num,
  vo2Max: num,
  flights: num,
  walkingHr: num,
  recordCount: z.number().int().nullable(),
});

const sleepRow = z.object({
  id: z.string(),
  startAt: z.string(),
  endAt: z.string(),
  timezone: z.string(),
  qualityScore: num,
  awakeSec: num,
  coreSec: num,
  deepSec: num,
  remSec: num,
  unspecifiedSec: num,
  inBedSec: num,
  efficiency: num,
  awakenings: num,
});

const workoutRow = z.object({
  id: z.string(),
  startAt: z.string(),
  endAt: z.string(),
  timezone: z.string(),
  type: z.string(),
  distanceM: num,
  avgHr: num,
  maxHr: num,
  energyKcal: num,
  activeSec: num,
  isIndoor: z.string().nullable(),
});

const detail = z.record(z.string(), z.unknown());

const dashboardResponse = z.object({
  daily: z.array(dailyRow),
  sleep: z.array(sleepRow),
  workouts: z.array(workoutRow),
  xunji: z.object({
    status: z.string(),
    message: z.string().nullable(),
    updatedAt: z.string().nullable(),
    trainings: z.array(
      z.object({
        id: z.string(),
        date: z.string(),
        title: z.string(),
        muscleGroups: z.array(z.string()),
        exerciseCount: z.number().int().nullable(),
        setCount: z.number().int().nullable(),
        volumeKg: num,
        durationMin: num,
        detail,
      }),
    ),
    food: z.array(
      z.object({
        date: z.string(),
        calories: num,
        proteinG: num,
        carbsG: num,
        fatG: num,
        meals: z.array(detail),
      }),
    ),
    body: z.array(
      z.object({
        date: z.string(),
        weightKg: num,
        bodyFatPct: num,
        muscleKg: num,
        detail,
      }),
    ),
    templates: z.array(z.object({ id: z.string(), name: z.string(), detail })),
  }),
  bodyLogs: z.array(
    z.object({
      id: z.number(),
      date: z.string(),
      weightKg: num,
      bodyFatPct: num,
      note: z.string().nullable(),
    }),
  ),
  appleSync: z.object({
    status: z.string(),
    message: z.string().nullable(),
    updatedAt: z.string().nullable(),
  }),
  sleepGoalHours: z.number(),
  // 记录去重的人工决定（同步 EnergyOS 0.4）：pairKey -> merged/kept。
  // 原始记录永不删除，决定只影响展示与负荷计算，可随时撤销。
  dedupeDecisions: z.record(z.string(), z.enum(["merged", "kept"])),
  // 各表总条数：列表默认只显汇总，展开时知道一共多少条
  counts: z.object({
    trainings: z.number().int(),
    workouts: z.number().int(),
    foodDays: z.number().int(),
    bodyLogs: z.number().int(),
  }),
  aiAnalysis: z
    .object({
      question: z.string(),
      headline: z.string(),
      points: z.array(z.string()),
      caution: z.string().nullable(),
      createdAt: z.string(),
    })
    .nullable(),
});

export type Dashboard = z.infer<typeof dashboardResponse>;
export { dailyRow, sleepRow, workoutRow, detail, num };

function parseJsonObject(text: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
function parseJsonArray(text: string): unknown[] {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}


function pickTimes(detailObj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof detailObj.startAt === "string") out.startAt = detailObj.startAt;
  if (typeof detailObj.endAt === "string") out.endAt = detailObj.endAt;
  return out;
}

export async function loadDashboard(ctx: Ctx): Promise<Dashboard> {
  const db = ctx.db<typeof schema>();
  const [dailyDesc, sleepDesc, workoutsDesc, trainings, food, body, templates, logs, sync, prefs, trainCount, workoutCount, foodCount, logCount] =
    await Promise.all([
      db.select().from(schema.dailyMetrics).orderBy(desc(schema.dailyMetrics.date)).limit(110),
      db.select().from(schema.sleepSessions).orderBy(desc(schema.sleepSessions.endAt)).limit(110),
      db.select().from(schema.workouts).orderBy(desc(schema.workouts.startAt)).limit(90),
      db.select().from(schema.xunjiTrainings).orderBy(desc(schema.xunjiTrainings.date)).limit(90),
      db.select().from(schema.xunjiFoodDays).orderBy(desc(schema.xunjiFoodDays.date)).limit(90),
      db.select().from(schema.xunjiBodyDays).orderBy(desc(schema.xunjiBodyDays.date)).limit(90),
      db.select().from(schema.xunjiTemplates).orderBy(asc(schema.xunjiTemplates.name)).limit(100),
      db.select().from(schema.bodyLogs).orderBy(desc(schema.bodyLogs.date), desc(schema.bodyLogs.id)).limit(60),
      db.select().from(schema.syncState),
      db.select().from(schema.preferences),
      db.select({ value: count() }).from(schema.xunjiTrainings),
      db.select({ value: count() }).from(schema.workouts),
      db.select({ value: count() }).from(schema.xunjiFoodDays),
      db.select({ value: count() }).from(schema.bodyLogs),
    ]);
  const syncOf = (key: string) => sync.find((r) => r.key === key);
  const apple = syncOf("apple");
  const xunji = syncOf("xunji");
  const goalRaw = prefs.find((p) => p.key === "sleep_goal_hours")?.value;
  const goal = goalRaw ? Number(goalRaw) : NaN;
  const strip = <T extends { updatedAt: Date }>(row: T) => {
    const { updatedAt: _u, ...rest } = row;
    return rest;
  };
  return {
    daily: dailyDesc.reverse().map(strip),
    sleep: sleepDesc.reverse().map(strip),
    workouts: workoutsDesc.map(strip),
    xunji: {
      status: xunji?.status ?? "pending",
      message: xunji?.message ?? "待接入训记：Key 尚未录入",
      updatedAt: xunji?.updatedAt.toISOString() ?? null,
      trainings: trainings.map((t) => ({
        id: t.id,
        date: t.date,
        title: t.title,
        muscleGroups: z.array(z.string()).catch([]).parse(parseJsonArray(t.muscleGroups)),
        exerciseCount: t.exerciseCount,
        setCount: t.setCount,
        volumeKg: t.volumeKg,
        durationMin: t.durationMin,
        // 明细瘦身：动作组数据不随 dashboard 下发，展开时 getTrainingDetail 按条拉；
        // 只留 startAt/endAt 供去重比对。
        detail: pickTimes(parseJsonObject(t.detailJson)),
      })),
      food: food.map((f) => ({
        date: f.date,
        calories: f.calories,
        proteinG: f.proteinG,
        carbsG: f.carbsG,
        fatG: f.fatG,
        // 分餐明细展开时 getFoodDetail 按天拉，dashboard 只带汇总
        meals: [],
      })),
      body: body.map((b) => ({
        date: b.date,
        weightKg: b.weightKg,
        bodyFatPct: b.bodyFatPct,
        muscleKg: b.muscleKg,
        detail: {},
      })),
      templates: templates.map((t) => ({
        id: t.id,
        name: t.name,
        // 明细瘦身：动作组数据不随 dashboard 下发，展开时 getTrainingDetail 按条拉；
        // 只留 startAt/endAt 供去重比对。
        detail: pickTimes(parseJsonObject(t.detailJson)),
      })),
    },
    bodyLogs: logs.map((l) => ({
      id: l.id,
      date: l.date,
      weightKg: l.weightKg,
      bodyFatPct: l.bodyFatPct,
      note: l.note,
    })),
    appleSync: {
      status: apple?.status ?? "never",
      message: apple?.message ?? null,
      updatedAt: apple?.updatedAt.toISOString() ?? null,
    },
    sleepGoalHours: Number.isFinite(goal) && goal >= 6 && goal <= 10 ? goal : 8,
    dedupeDecisions: parseDedupeDecisions(
      prefs.find((p) => p.key === "dedupe_decisions_json")?.value,
    ),
    aiAnalysis: parseAiAnalysis(prefs.find((p) => p.key === "ai_analysis_json")?.value),
    counts: {
      trainings: trainCount[0]?.value ?? trainings.length,
      workouts: workoutCount[0]?.value ?? workoutsDesc.length,
      foodDays: foodCount[0]?.value ?? food.length,
      bodyLogs: logCount[0]?.value ?? logs.length,
    },
  };
}


// 存量 JSON 一律过 schema 校验，坏数据降级为空，不让整页崩。
const dedupeSchema = z.record(z.string(), z.enum(["merged", "kept"])).catch({});
export function parseDedupeDecisions(raw: string | undefined): Dashboard["dedupeDecisions"] {
  if (!raw) return {};
  try {
    return dedupeSchema.parse(JSON.parse(raw) as unknown);
  } catch {
    return {};
  }
}

const aiAnalysisSchema = z
  .object({
    question: z.string(),
    headline: z.string(),
    points: z.array(z.string()),
    caution: z.string().nullable().catch(null),
    createdAt: z.string(),
  })
  .nullable()
  .catch(null);
function parseAiAnalysis(raw: string | undefined): Dashboard["aiAnalysis"] {
  if (!raw) return null;
  try {
    return aiAnalysisSchema.parse(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export const getDashboard = defineAction({
  description:
    "Returns the health dashboard data: Apple Health daily metrics, sleep sessions and workouts, 训记 trainings/food/body/templates with connection status, manual body logs, sync state and the sleep goal.",
  request: z.object({}),
  response: dashboardResponse,
  async handler(ctx) {
    return loadDashboard(ctx);
  },
})

export const setSleepGoal = defineAction({
  description: "Sets the nightly sleep goal in hours (6–10, half-hour steps) used by readiness and sleep debt.",
  request: z.object({ hours: z.number().min(6).max(10).multipleOf(0.5) }),
  response: z.object({ ok: z.boolean(), hours: z.number() }),
  async handler(ctx, args) {
    const db = ctx.db<typeof schema>();
    await db
      .insert(schema.preferences)
      .values({ key: "sleep_goal_hours", value: String(args.hours) })
      .onConflictDoUpdate({
        target: schema.preferences.key,
        set: { value: String(args.hours) },
      });
    ctx.invalidateQueries();
    return { ok: true, hours: args.hours };
  },
})

export const addBodyLog = defineAction({
  description: "Adds a manual body log entry (weight and/or body fat) typed in the space.",
  request: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    weightKg: z.number().min(30).max(250).nullable().default(null),
    bodyFatPct: z.number().min(3).max(60).nullable().default(null),
    note: z.string().trim().max(100).nullable().default(null),
  }),
  response: z.object({ ok: z.boolean(), id: z.number() }),
  async handler(ctx, args) {
    if (args.weightKg === null && args.bodyFatPct === null) {
      throw new Error("体重和体脂至少填一个");
    }
    const db = ctx.db<typeof schema>();
    const [inserted] = await db
      .insert(schema.bodyLogs)
      .values({
        date: args.date,
        weightKg: args.weightKg,
        bodyFatPct: args.bodyFatPct,
        note: args.note,
      })
      .returning();
    if (!inserted) throw new Error("保存失败，请重试");
    ctx.invalidateQueries();
    return { ok: true, id: inserted.id };
  },
})

export const deleteBodyLog = defineAction({
  description: "Deletes one manual body log entry by id.",
  request: z.object({ id: z.number().int().positive() }),
  response: z.object({ ok: z.boolean() }),
  async handler(ctx, args) {
    const db = ctx.db<typeof schema>();
    await db.delete(schema.bodyLogs).where(eq(schema.bodyLogs.id, args.id));
    ctx.invalidateQueries();
    return { ok: true };
  },
})

export const setDedupeDecision = defineAction({
  description:
    "Records the user's duplicate-record decision for one 训记+手表 pair (merged = same session, count load once; kept = two sessions, count both; clear = undo). Original records are never deleted.",
  request: z.object({
    pairKey: z.string().min(1).max(300),
    decision: z.enum(["merged", "kept", "clear"]),
  }),
  response: z.object({ ok: z.boolean() }),
  async handler(ctx, args) {
    const db = ctx.db<typeof schema>();
    const [row] = await db
      .select()
      .from(schema.preferences)
      .where(eq(schema.preferences.key, "dedupe_decisions_json"))
      .limit(1);
    const decisions = parseDedupeDecisions(row?.value);
    if (args.decision === "clear") delete decisions[args.pairKey];
    else decisions[args.pairKey] = args.decision;
    const value = JSON.stringify(decisions);
    await db
      .insert(schema.preferences)
      .values({ key: "dedupe_decisions_json", value })
      .onConflictDoUpdate({
        target: schema.preferences.key,
        set: { value },
      });
    ctx.invalidateQueries();
    return { ok: true };
  },
})

export const getTrainingDetail = defineAction({
  description:
    "Returns the exercise/set detail of one 训记 training by id (fetched on expand; the dashboard only carries summaries).",
  request: z.object({ id: z.string().min(1).max(200) }),
  response: z.object({ detail }),
  async handler(ctx, args) {
    const db = ctx.db<typeof schema>();
    const [row] = await db
      .select()
      .from(schema.xunjiTrainings)
      .where(eq(schema.xunjiTrainings.id, args.id))
      .limit(1);
    if (!row) throw new Error("这条训练记录没找到，可能刚被同步覆盖，刷新再看");
    return { detail: parseJsonObject(row.detailJson) };
  },
});

export const getFoodDetail = defineAction({
  description:
    "Returns the per-meal food items of one 训记 food day by date (fetched on expand; the dashboard only carries daily totals).",
  request: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  response: z.object({ meals: z.array(detail) }),
  async handler(ctx, args) {
    const db = ctx.db<typeof schema>();
    const [row] = await db
      .select()
      .from(schema.xunjiFoodDays)
      .where(eq(schema.xunjiFoodDays.date, args.date))
      .limit(1);
    if (!row) throw new Error("这天的饮食记录没找到，刷新再看");
    return {
      meals: parseJsonArray(row.mealsJson).filter(
        (v): v is Record<string, unknown> =>
          !!v && typeof v === "object" && !Array.isArray(v),
      ),
    };
  },
});
