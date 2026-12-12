import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { Contracts } from "@space/privileged";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

// 健康空间后端：
// - Apple Health 经 privileged handler 直连 health-cli 拉取（失败时由用户
//   自己的 agent 跑同一命令回写 saveAppleSnapshot）。
// - 训记凭据只存在于安全连接代理，空间里永远不出现 Key；刷新时 spawnTask
//   让 agent 经代理拉取并回写 saveXunjiSnapshot，未接入时如实标记 pending。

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
});

type Dashboard = z.infer<typeof dashboardResponse>;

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

async function setSync(ctx: Ctx, key: string, status: string, message: string | null) {
  const db = ctx.db<typeof schema>();
  await db
    .insert(schema.syncState)
    .values({ key, status, message, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: schema.syncState.key,
      set: { status, message, updatedAt: new Date() },
    });
}

async function saveApple(
  ctx: Ctx,
  args: {
    daily: z.infer<typeof dailyRow>[];
    sleep: z.infer<typeof sleepRow>[];
    workouts: z.infer<typeof workoutRow>[];
    coverageWarning: string | null;
  },
) {
  const db = ctx.db<typeof schema>();
  for (const row of args.daily) {
    await db
      .insert(schema.dailyMetrics)
      .values({ ...row, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: schema.dailyMetrics.date,
        set: { ...row, updatedAt: new Date() },
      });
  }
  for (const row of args.sleep) {
    await db
      .insert(schema.sleepSessions)
      .values({ ...row, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: schema.sleepSessions.id,
        set: { ...row, updatedAt: new Date() },
      });
  }
  for (const row of args.workouts) {
    await db
      .insert(schema.workouts)
      .values({ ...row, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: schema.workouts.id,
        set: { ...row, updatedAt: new Date() },
      });
  }
  // 只在近 14 天有未同步日期时才提示，避免历史缺口常驻横幅。
  let warning: string | null = null;
  if (args.coverageWarning) {
    const cutoff = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    const dates = args.coverageWarning.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
    if (dates.some((d) => d >= cutoff)) warning = args.coverageWarning;
  }
  await setSync(
    ctx,
    "apple",
    args.daily.length || args.sleep.length ? "ok" : "empty",
    warning,
  );
}

const XUNJI_TASK = [
  "你是「健康」空间的后台刷新执行者。只做训记数据刷新这一件事，不要把任何结果发到聊天里，完成后按要求调用回写 action。写回功能不做，只读。",
  "训记四个 Key 已安全接入（custom.xunji-train/food/body/template）。只用只读助手调用，凭据经安全连接代理注入，绝不读取或回传 Key 原文：python3 ~/workspace/custom-connectors/custom.xunji-train/bin/xunji.py {train|food|body|template} '<json payload>'。若助手目录不存在，调用 saveXunjiSnapshot status=pending message=「待接入训记」后结束。",
  "限频：任意两次助手调用间隔至少 16 秒（429 就等 30 秒重试一次）。先调 getDashboard 看已有 xunji.trainings 的日期：训练按 datestr 逐日读，只补最近 90 天里还没缓存的日期，外加最近 3 天（可能有更新）；没有缓存时就是逐日扫 90 天，每扫完约 15 天先调一次 saveXunjiSnapshot（status=partial，message=「训记训练回填中」）分批入库，最后一次 status=connected。",
  "训练 payload {\"datestr\":\"YYYY-MM-DD\"}，读 res.trains[]：id=String(localid)，date=datestr，title，muscleGroups=movements[].type 去重，exerciseCount=movements 数量，setCount=所有 sets 中 done 的数量，volumeKg=Σ(done 组 weight 转 kg（unit=lbs 时×0.4536）×reps)，weight 为空的组不计，durationMin=(end-start)/60000，detail={exercises:[{name,type,sets:[{weightKg,reps,done}]}]}。",
  "饮食 payload {\"start_date\":\"90天前\",\"end_date\":\"今天\"}，读 res.days[]：date=datestr，calories=totals.totalCal，proteinG=totals.totalProtein，carbsG=totals.totalCarb，fatG=totals.totalFat，meals=foods.records 映射 {name,mealType:meal_type,amount,unit,calories:amount/100*ntr.cal,proteinG:amount/100*ntr.protein,carbsG:amount/100*ntr.carb,fatG:amount/100*ntr.fat}。",
  "身体 payload {\"start_date\":\"365天前\",\"end_date\":\"今天\"}，读 res.records[] 按 datestr 合并：type=weight→weightKg=value，type=bodyfat→bodyFatPct=value，其余围度放 detail{type:value}；muscleKg 没有就 null。模板 payload {}，读 templates[]：id=String(id 或 unique_id)，name，detail 原样保留 movements 概要。",
  "缺失字段一律 null，不要编造；某部分失败时其余照常保存，status=partial 并在 message 说明。全部完成 status=connected，message 写清拉到的范围与条数（如「训记已同步：训练N次/饮食N天/身体N天」）。",
].join("\n");

const APPLE_FALLBACK_TASK = [
  "你是「健康」空间的后台刷新执行者。只做数据刷新，不要把结果发到聊天里。",
  "第一步 Apple Health：运行 /opt/hatch/bin/health-cli --provider healthkit 拉最近 120 天：query metrics（--interval daily，字段 step_count,active_energy_burned_kcal,basal_energy_burned_kcal,apple_exercise_time_sum,apple_stand_time_sum,distance_walking_running_meters,heart_rate_variability_ms,resting_hr_average_bpm,hr_average_bpm,hr_max_bpm,oxygen_saturation_average,respiratory_rate_average,apple_sleeping_wrist_temperature_average,vo2_max,flights_climbed,walking_heart_rate_average_average）、query sessions --category sleep、query sessions --category workout。归一化字段名后调用 saveAppleSnapshot（daily/sleep/workouts/coverageWarning，缺失值 null，不要编造）。",
  "第二步训记：",
  XUNJI_TASK,
].join("\n");

async function loadDashboard(ctx: Ctx): Promise<Dashboard> {
  const db = ctx.db<typeof schema>();
  const [dailyDesc, sleepDesc, workoutsDesc, trainings, food, body, templates, logs, sync, prefs] =
    await Promise.all([
      db.select().from(schema.dailyMetrics).orderBy(desc(schema.dailyMetrics.date)).limit(150),
      db.select().from(schema.sleepSessions).orderBy(desc(schema.sleepSessions.endAt)).limit(180),
      db.select().from(schema.workouts).orderBy(desc(schema.workouts.startAt)).limit(80),
      db.select().from(schema.xunjiTrainings).orderBy(desc(schema.xunjiTrainings.date)).limit(60),
      db.select().from(schema.xunjiFoodDays).orderBy(desc(schema.xunjiFoodDays.date)).limit(90),
      db.select().from(schema.xunjiBodyDays).orderBy(desc(schema.xunjiBodyDays.date)).limit(90),
      db.select().from(schema.xunjiTemplates).orderBy(asc(schema.xunjiTemplates.name)).limit(100),
      db.select().from(schema.bodyLogs).orderBy(desc(schema.bodyLogs.date), desc(schema.bodyLogs.id)).limit(60),
      db.select().from(schema.syncState),
      db.select().from(schema.preferences),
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
        muscleGroups: parseJsonArray(t.muscleGroups).filter(
          (v): v is string => typeof v === "string",
        ),
        exerciseCount: t.exerciseCount,
        setCount: t.setCount,
        volumeKg: t.volumeKg,
        durationMin: t.durationMin,
        detail: parseJsonObject(t.detailJson),
      })),
      food: food.map((f) => ({
        date: f.date,
        calories: f.calories,
        proteinG: f.proteinG,
        carbsG: f.carbsG,
        fatG: f.fatG,
        meals: parseJsonArray(f.mealsJson).filter(
          (v): v is Record<string, unknown> =>
            !!v && typeof v === "object" && !Array.isArray(v),
        ),
      })),
      body: body.map((b) => ({
        date: b.date,
        weightKg: b.weightKg,
        bodyFatPct: b.bodyFatPct,
        muscleKg: b.muscleKg,
        detail: parseJsonObject(b.detailJson),
      })),
      templates: templates.map((t) => ({
        id: t.id,
        name: t.name,
        detail: parseJsonObject(t.detailJson),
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
  };
}

export const Actions = {
  getDashboard: defineAction({
    description:
      "Returns the health dashboard data: Apple Health daily metrics, sleep sessions and workouts, 训记 trainings/food/body/templates with connection status, manual body logs, sync state and the sleep goal.",
    request: z.object({}),
    response: dashboardResponse,
    async handler(ctx) {
      return loadDashboard(ctx);
    },
  }),

  refreshAll: defineAction({
    description:
      "Refreshes health data: pulls Apple Health via health-cli directly, and starts a background task that pulls 训记 through its secure connectors (or marks it pending when keys are not registered yet).",
    request: z.object({ includeXunji: z.boolean().default(true) }),
    response: z.object({
      appleStatus: z.string(),
      xunjiStatus: z.string(),
      message: z.string(),
    }),
    privileged: [Contracts.fetchAppleHealth],
    async handler(ctx, args) {
      let appleStatus = "ok";
      let message = "手表数据已更新";
      try {
        const snap = await ctx.executePrivileged(Contracts.fetchAppleHealth, { days: 120 });
        await saveApple(ctx, snap);
      } catch {
        appleStatus = "agent";
        message = "手表数据改由后台任务拉取，稍等片刻再看";
        await setSync(ctx, "apple", "refreshing", null);
        await ctx.agent.spawnTask(
          `${APPLE_FALLBACK_TASK}\n（刷新请求时间 ${new Date().toISOString()}）`,
          { expectsAction: "saveXunjiSnapshot" },
        );
        ctx.invalidateQueries();
        return { appleStatus, xunjiStatus: "agent", message };
      }

      let xunjiStatus = "skipped";
      if (args.includeXunji) {
        const db = ctx.db<typeof schema>();
        const [row] = await db
          .select()
          .from(schema.syncState)
          .where(eq(schema.syncState.key, "xunji"))
          .limit(1);
        const recentlySpawned =
          row?.status === "refreshing" &&
          Date.now() - row.updatedAt.getTime() < 10 * 60 * 1000;
        if (recentlySpawned) {
          xunjiStatus = "refreshing";
        } else {
          await setSync(ctx, "xunji", "refreshing", row?.message ?? null);
          const spawned = await ctx.agent.spawnTask(
            `${XUNJI_TASK}\n（刷新请求时间 ${new Date().toISOString()}）`,
            { expectsAction: "saveXunjiSnapshot" },
          );
          xunjiStatus = spawned.ok ? "refreshing" : "spawn_failed";
          if (!spawned.ok) {
            await setSync(ctx, "xunji", row?.status ?? "pending", row?.message ?? null);
          }
        }
      }
      ctx.invalidateQueries();
      return { appleStatus, xunjiStatus, message };
    },
  }),

  saveAppleSnapshot: defineAction({
    description:
      "Saves a normalized Apple Health snapshot (daily metrics, sleep, workouts) fetched by the background refresh task; upserts by date/session id.",
    request: z.object({
      daily: z.array(dailyRow).max(400),
      sleep: z.array(sleepRow).max(400),
      workouts: z.array(workoutRow).max(400),
      coverageWarning: z.string().nullable().default(null),
    }),
    response: z.object({ ok: z.boolean(), daily: z.number(), sleep: z.number(), workouts: z.number() }),
    async handler(ctx, args) {
      await saveApple(ctx, args);
      ctx.invalidateQueries();
      return {
        ok: true,
        daily: args.daily.length,
        sleep: args.sleep.length,
        workouts: args.workouts.length,
      };
    },
  }),

  saveXunjiSnapshot: defineAction({
    description:
      "Saves normalized 训记 data fetched through the secure connectors (trainings, food days, body days, templates) or records the pending/partial connection status. Never carries credentials.",
    request: z.object({
      status: z.enum(["connected", "partial", "pending", "error"]),
      message: z.string().max(500).nullable().default(null),
      trainings: z
        .array(
          z.object({
            id: z.string().min(1).max(200),
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            title: z.string().min(1).max(200),
            muscleGroups: z.array(z.string().max(50)).max(20).default([]),
            exerciseCount: z.number().int().nullable().default(null),
            setCount: z.number().int().nullable().default(null),
            volumeKg: num.default(null),
            durationMin: num.default(null),
            detail: detail.default({}),
          }),
        )
        .max(200)
        .default([]),
      food: z
        .array(
          z.object({
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            calories: num.default(null),
            proteinG: num.default(null),
            carbsG: num.default(null),
            fatG: num.default(null),
            meals: z.array(detail).max(30).default([]),
          }),
        )
        .max(200)
        .default([]),
      body: z
        .array(
          z.object({
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            weightKg: num.default(null),
            bodyFatPct: num.default(null),
            muscleKg: num.default(null),
            detail: detail.default({}),
          }),
        )
        .max(200)
        .default([]),
      templates: z
        .array(
          z.object({
            id: z.string().min(1).max(200),
            name: z.string().min(1).max(200),
            detail: detail.default({}),
          }),
        )
        .max(200)
        .default([]),
    }),
    response: z.object({ ok: z.boolean(), status: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      for (const t of args.trainings) {
        const row = {
          id: t.id,
          date: t.date,
          title: t.title,
          muscleGroups: JSON.stringify(t.muscleGroups),
          exerciseCount: t.exerciseCount,
          setCount: t.setCount,
          volumeKg: t.volumeKg,
          durationMin: t.durationMin,
          detailJson: JSON.stringify(t.detail),
          updatedAt: new Date(),
        };
        await db
          .insert(schema.xunjiTrainings)
          .values(row)
          .onConflictDoUpdate({ target: schema.xunjiTrainings.id, set: row });
      }
      for (const f of args.food) {
        const row = {
          date: f.date,
          calories: f.calories,
          proteinG: f.proteinG,
          carbsG: f.carbsG,
          fatG: f.fatG,
          mealsJson: JSON.stringify(f.meals),
          updatedAt: new Date(),
        };
        await db
          .insert(schema.xunjiFoodDays)
          .values(row)
          .onConflictDoUpdate({ target: schema.xunjiFoodDays.date, set: row });
      }
      for (const b of args.body) {
        const row = {
          date: b.date,
          weightKg: b.weightKg,
          bodyFatPct: b.bodyFatPct,
          muscleKg: b.muscleKg,
          detailJson: JSON.stringify(b.detail),
          updatedAt: new Date(),
        };
        await db
          .insert(schema.xunjiBodyDays)
          .values(row)
          .onConflictDoUpdate({ target: schema.xunjiBodyDays.date, set: row });
      }
      for (const t of args.templates) {
        const row = {
          id: t.id,
          name: t.name,
          detailJson: JSON.stringify(t.detail),
          updatedAt: new Date(),
        };
        await db
          .insert(schema.xunjiTemplates)
          .values(row)
          .onConflictDoUpdate({ target: schema.xunjiTemplates.id, set: row });
      }
      await setSync(ctx, "xunji", args.status, args.message);
      ctx.invalidateQueries();
      return { ok: true, status: args.status };
    },
  }),

  setSleepGoal: defineAction({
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
  }),

  addBodyLog: defineAction({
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
  }),

  deleteBodyLog: defineAction({
    description: "Deletes one manual body log entry by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.bodyLogs).where(eq(schema.bodyLogs.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
