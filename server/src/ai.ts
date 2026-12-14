// AI 分析：空间内置推理（ctx.inference），不接外部 API、不存 Key。
import { defineAction, z } from "@hatch/space-sdk";
import * as schema from "./schema";
import { loadDashboard, type Dashboard } from "./query";

/** 给 Muse 分析用的紧凑数据摘要：只放真实记录的聚合，缺失明说。 */
function buildHealthSummary(d: Dashboard): string {
  const lines: string[] = [];
  const nums = (xs: (number | null)[]) =>
    xs.filter((v): v is number => v !== null && Number.isFinite(v));
  const avg = (xs: number[]) =>
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const r1 = (v: number | null) => (v === null ? "无数据" : String(Math.round(v * 10) / 10));

  const sleepHoursOf = (s: Dashboard["sleep"][number]) => {
    const staged = nums([s.coreSec, s.deepSec, s.remSec, s.unspecifiedSec]);
    return staged.length ? staged.reduce((a, b) => a + b, 0) / 3600 : null;
  };
  const lastSleep = d.sleep[d.sleep.length - 1];
  if (lastSleep) {
    lines.push(
      `最近一晚睡眠：${lastSleep.startAt.slice(5, 16)} 入睡、${lastSleep.endAt.slice(11, 16)} 起床，时长 ${r1(sleepHoursOf(lastSleep))}h，深睡 ${r1(lastSleep.deepSec !== null ? lastSleep.deepSec / 3600 : null)}h，REM ${r1(lastSleep.remSec !== null ? lastSleep.remSec / 3600 : null)}h，清醒 ${lastSleep.awakeSec !== null ? Math.round(lastSleep.awakeSec / 60) : "--"} 分钟。睡眠目标 ${d.sleepGoalHours}h。`,
    );
  }
  lines.push(
    `近7晚平均睡眠 ${r1(avg(nums(d.sleep.slice(-7).map(sleepHoursOf))))}h，近30晚 ${r1(avg(nums(d.sleep.slice(-30).map(sleepHoursOf))))}h（共 ${d.sleep.length} 晚记录）。`,
  );

  const recentDaily = d.daily.slice(-14);
  const metricLine = (
    label: string,
    pick: (row: Dashboard["daily"][number]) => number | null,
    unit: string,
  ) => {
    const vals = recentDaily
      .map((row) => ({ date: row.date, v: pick(row) }))
      .filter((x): x is { date: string; v: number } => x.v !== null);
    const last = vals[vals.length - 1];
    lines.push(
      `${label}：最近 ${last ? `${r1(last.v)}${unit}（${last.date.slice(5)}）` : "无数据"}，近14天平均 ${r1(avg(vals.map((x) => x.v)))}${unit}。`,
    );
  };
  metricLine("HRV(SDNN)", (row) => row.hrvMs, "ms");
  metricLine("静息心率", (row) => row.restingHr, "bpm");
  metricLine("血氧", (row) => (row.spo2 !== null ? row.spo2 * 100 : null), "%");
  metricLine("呼吸频率", (row) => row.respiratoryRate, "次/分");
  metricLine("步数", (row) => row.steps, "步");
  metricLine("活动能量", (row) => row.activeKcal, "千卡");

  if (d.xunji.trainings.length) {
    lines.push(
      `训记最近训练：${d.xunji.trainings
        .slice(0, 6)
        .map(
          (t) =>
            `${t.date.slice(5)} ${t.title}${t.muscleGroups.length ? `(${t.muscleGroups.join("/")})` : ""}${t.volumeKg ? ` 容量${Math.round(t.volumeKg)}kg` : ""}`,
        )
        .join("；")}。`,
    );
  } else {
    lines.push(`训记训练：暂无记录（状态 ${d.xunji.status}）。`);
  }
  if (d.workouts.length) {
    lines.push(
      `手表最近运动：${d.workouts
        .slice(0, 5)
        .map(
          (w) =>
            `${w.startAt.slice(5, 10)} ${w.type}${w.activeSec ? ` ${Math.round(w.activeSec / 60)}分钟` : ""}`,
        )
        .join("；")}。`,
    );
  }
  const lastFood = d.xunji.food[0];
  lines.push(
    lastFood
      ? `最近饮食记录 ${lastFood.date}：摄入 ${r1(lastFood.calories)} 千卡，蛋白 ${r1(lastFood.proteinG)}g，碳水 ${r1(lastFood.carbsG)}g，脂肪 ${r1(lastFood.fatG)}g。`
      : "饮食：训记暂无记录。",
  );
  const lastBody = d.xunji.body.find((b) => b.weightKg !== null);
  const lastLog = d.bodyLogs.find((b) => b.weightKg !== null);
  lines.push(
    `体重：${lastLog ? `手动 ${lastLog.weightKg}kg（${lastLog.date}）` : lastBody ? `训记 ${lastBody.weightKg}kg（${lastBody.date}）` : "暂无记录"}。`,
  );
  return lines.join("\n");
}

export const judgeDuplicates = defineAction({
  description:
    "Asks Muse (built-in inference, isolated prompt) to judge suspected duplicate training pairs (same session or not) from structured fields only; returns suggestions the user still confirms manually — nothing is merged automatically.",
  request: z.object({
    groups: z
      .array(
        z.object({
          key: z.string().min(1).max(300),
          xunjiText: z.string().min(1).max(300),
          watchText: z.string().min(1).max(300),
          reason: z.string().max(300),
        }),
      )
      .min(1)
      .max(10),
  }),
  response: z.object({
    suggestions: z.array(
      z.object({
        key: z.string(),
        verdict: z.enum(["same", "different", "unsure"]),
        reason: z.string(),
      }),
    ),
  }),
  async handler(ctx, args) {
    const listing = args.groups
      .map(
        (g, i) =>
          `第 ${i + 1} 组（key=${g.key}）\n- 训记：${g.xunjiText}\n- 苹果健康手表：${g.watchText}\n- 本地规则提示：${g.reason}`,
      )
      .join("\n\n");
    const result = await ctx.inference.complete(
      [
        "下面是几组疑似重复的训练记录，每组一条来自训记、一条来自苹果健康手表。逐组判断是不是同一场训练。",
        "",
        listing,
        "",
        "判断口径：日期相同、类型一致（力量对力量、骑行对骑行等）、时长接近，是同一场的主要依据；时长差很多或类型对不上，倾向不同场；训记记录有时是手表记录同步过去的，时长几乎完全一致时基本是同一场。拿不准必须答 unsure，不要猜。",
        "每组返回：key 原样照抄、verdict（same=同一场 / different=不同场 / unsure=不确定）、reason 一句人话理由，带上具体数字（如时长差几分钟）。",
      ].join("\n"),
      {
        system:
          "你是记录去重判断助手，只做对比判断，不执行任何合并。用简体中文，理由简短说人话。",
        schema: z.object({
          suggestions: z
            .array(
              z.object({
                key: z.string().max(300),
                verdict: z.enum(["same", "different", "unsure"]),
                reason: z.string().max(200),
              }),
            )
            .max(10),
        }),
      },
    );
    const validKeys = new Set(args.groups.map((g) => g.key));
    return {
      suggestions: result.suggestions.filter((s) => validKeys.has(s.key)),
    };
  },
})

export const analyzeHealth = defineAction({
  description:
    "Asks Muse (built-in inference, no external API or key) to analyze the stored Apple Health + 训记 data and answer the user's question; the latest analysis is saved and returned with the dashboard.",
  request: z.object({
    question: z.string().trim().min(1).max(300),
    // 客户端按同一份数据算出的派生指标（准备指数/睡眠评分/疲劳状态），
    // 服务端只转述，不另算一套。
    contextText: z.string().trim().max(600).default(""),
  }),
  response: z.object({
    ok: z.boolean(),
    headline: z.string(),
    points: z.array(z.string()),
    caution: z.string().nullable(),
    createdAt: z.string(),
  }),
  async handler(ctx, args) {
    const dashboard = await loadDashboard(ctx);
    if (!dashboard.daily.length && !dashboard.sleep.length) {
      throw new Error("还没有健康数据，先点右上角刷新同步一次再分析");
    }
    const summary = buildHealthSummary(dashboard);
    const result = await ctx.inference.complete(
      [
        `用户的问题：${args.question}`,
        "",
        "以下是他空间里存的真实健康数据摘要（Apple Watch + 训记）：",
        summary,
        ...(args.contextText ? ["", `空间已算出的派生指标：${args.contextText}`] : []),
        "",
        "请基于这些数据回答。要求：",
        "- headline 一句话结论，说人话，先给判断再给理由；",
        "- points 3–5 条，每条一句，尽量带上具体数字和日期；",
        "- 数据缺失或太旧的地方明说缺什么，不要编造记录、不要猜训练内容；空间页面上另有准备指数、睡眠评分、训练疲劳状态等派生指标，若上面没给到具体数值，不要断言它们不存在，只说本次没拿到数值、改用原始指标判断；",
        "- 涉及训练安排时结合准备指数与疲劳状态给今天的具体建议（练什么、强度、容量量级）；",
        "- caution 只在有值得提醒的风险或数据问题时填写（如指标连续异常、记录太旧），没有就填 null；不要做医疗诊断，异常持续建议就医。",
      ].join("\n"),
      {
        system:
          "你是用户自己的 Muse 健康分析助手。用简体中文回答，口吻直接、像教练兼朋友，不堆术语，专业缩写出现时顺带解释。只依据给到的数据，不编造。",
        schema: z.object({
          headline: z.string().max(200),
          points: z.array(z.string().max(300)).min(1).max(6),
          caution: z.string().max(300).nullable(),
        }),
      },
    );
    const createdAt = new Date().toISOString();
    const db = ctx.db<typeof schema>();
    const payload = JSON.stringify({
      question: args.question,
      headline: result.headline,
      points: result.points,
      caution: result.caution,
      createdAt,
    });
    await db
      .insert(schema.preferences)
      .values({ key: "ai_analysis_json", value: payload })
      .onConflictDoUpdate({
        target: schema.preferences.key,
        set: { value: payload },
      });
    ctx.invalidateQueries();
    return {
      ok: true,
      headline: result.headline,
      points: result.points,
      caution: result.caution,
      createdAt,
    };
  },
})
