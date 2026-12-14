import { useEffect, useState, type FormEvent } from "react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import {
  Bar,
  Card,
  Empty,
  FatigueHuman,
  Icon,
  MacroBar,
  PendingXunjiCard,
  Ring,
  SegmentBar,
  Stat,
  xunjiPending,
} from "../components/ui";
import {
  dateOf,
  dateStamp,
  duplicateGroups,
  fatigueHuman,
  fmtDate,
  fmtHours,
  latestWeight,
  metricStat,
  nutritionOf,
  pulledStamp,
  round,
  sleepHours,
  timeOf,
  workoutLabel,
  type Dashboard,
  type Derived,
} from "../lib/model";

const BAND_COLOR = { green: "#2fd68f", yellow: "#f5a623", red: "#ff6b6b" } as const;

const QUICK_QUESTIONS = [
  "综合分析我最近的恢复、睡眠和训练状态，今天该怎么安排？",
  "结合准备指数和疲劳状态，今天适合练什么？强度和容量怎么安排？",
  "我最近恢复得怎么样？睡眠有什么要改的？",
  "结合训练和最近摄入，给我今天的饮食建议，蛋白大概吃多少？",
];

export function TodayPage({
  data,
  derived,
  onAnalyze,
  analyzing,
  analyzeError,
  onGoSport,
  onGoLog,
}: {
  data: Dashboard;
  derived: Derived;
  onAnalyze: (v: { question: string; contextText: string }) => void;
  analyzing: boolean;
  analyzeError: string;
  onGoSport: () => void;
  onGoLog: () => void;
}) {
  const [showParts, setShowParts] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(true);
  const [question, setQuestion] = useState("");
  const [questionError, setQuestionError] = useState("");

  const contextText = () => {
    const parts: string[] = [];
    if (derived.readiness) {
      parts.push(
        `准备指数 ${derived.readiness.score}（${derived.readiness.bandLabel}，${fmtDate(derived.readiness.date)}起床）`,
      );
    }
    if (derived.sleepScore) {
      parts.push(`昨夜睡眠评分 ${derived.sleepScore.score}（${derived.sleepScore.bandLabel}）`);
    }
    if (derived.fatigue) {
      const fh = fatigueHuman(derived.fatigue.tsb);
      parts.push(
        `训练疲劳「${fh.label}」：${fh.conclusion}（状态余额 TSB ${derived.fatigue.tsb}，近7天负荷 ATL ${derived.fatigue.atl}，体能底子 CTL ${derived.fatigue.ctl}${derived.fatigue.acwr !== null ? `，负荷比 ${derived.fatigue.acwr}` : ""}）`,
      );
    }
    if (derived.sleepDebt7) {
      parts.push(`近${derived.sleepDebt7.nights}晚睡眠债务约 ${derived.sleepDebt7.hours}h`);
    }
    const pendingDedupe = duplicateGroups(data).filter(
      (g) => g.status === "pending",
    ).length;
    const mergedDedupe = duplicateGroups(data).filter(
      (g) => g.status === "merged",
    ).length;
    if (mergedDedupe || pendingDedupe) {
      parts.push(
        `记录去重：训记与手表同场已合并 ${mergedDedupe} 组、待确认 ${pendingDedupe} 组，训练负荷已按一份计算，不要重复计`,
      );
    }
    const food = data.xunji.food[0];
    const weight = latestWeight(data);
    if (food) {
      const n = nutritionOf(food, weight?.kg ?? null);
      parts.push(
        `最近饮食 ${fmtDate(food.date)}：${food.calories !== null ? `${Math.round(food.calories)} 千卡` : "热量无数据"}，蛋白 ${food.proteinG !== null ? `${round(food.proteinG)}g` : "--"}${n.proteinRange ? `（按体重 ${n.proteinRange.weightKg}kg 参考 ${n.proteinRange.lo}–${n.proteinRange.hi}g）` : ""}，碳水 ${food.carbsG !== null ? `${round(food.carbsG)}g` : "--"}，脂肪 ${food.fatG !== null ? `${round(food.fatG)}g` : "--"}`,
      );
    }
    return parts.join("；");
  };
  const ask = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setQuestionError("先写一句想问的，或者点上面的快捷问题");
      return;
    }
    setQuestionError("");
    onAnalyze({ question: trimmed, contextText: contextText() });
  };
  const submitQuestion = (e: FormEvent) => {
    e.preventDefault();
    ask(question);
  };
  const analysis = data.aiAnalysis;
  // 新分析出来自动展开；看完可手动收起，只留结论一行。
  const analysisAt = analysis?.createdAt;
  useEffect(() => {
    if (analysisAt) setAnalysisOpen(true);
  }, [analysisAt]);
  const r = derived.readiness;
  const sleep = derived.latestSleep;
  const anchor = derived.anchorDaily;
  const hrv = metricStat(data, (d) => d.hrvMs);
  const rhr = metricStat(data, (d) => d.restingHr);
  const resp = metricStat(data, (d) => d.respiratoryRate);
  const spo2 = metricStat(data, (d) => d.spo2);
  const temp = metricStat(data, (d) => d.wristTempC);

  const latestFood = data.xunji.food[0];
  const foodDayDaily = latestFood
    ? data.daily.find((d) => d.date === latestFood.date)
    : undefined;
  const expenditure =
    foodDayDaily?.activeKcal != null && foodDayDaily?.basalKcal != null
      ? foodDayDaily.activeKcal + foodDayDaily.basalKcal
      : anchor?.activeKcal != null && anchor?.basalKcal != null
        ? anchor.activeKcal + anchor.basalKcal
        : null;
  const balance =
    latestFood?.calories != null && expenditure !== null && foodDayDaily
      ? latestFood.calories - expenditure
      : null;

  const yesterday = r ? data.workouts.filter((w) => dateOf(w.startAt) < r.date).slice(0, 1) : [];
  const lastXunji = data.xunji.trainings[0];

  const stageTotal = sleep
    ? (sleep.deepSec ?? 0) + (sleep.remSec ?? 0) + (sleep.coreSec ?? 0) + (sleep.awakeSec ?? 0)
    : 0;
  const stage = (sec: number | null | undefined) =>
    stageTotal > 0 ? ((sec ?? 0) / stageTotal) * 100 : 0;

  const macroSummary = (() => {
            if (!latestFood) return null;
    const weight = latestWeight(data);
            const n = nutritionOf(latestFood, weight?.kg ?? null);
            return (
              <div className="mt-3 border-t border-[var(--border)] pt-3">
                <MacroBar nutrition={n} />
                {n.proteinRange && latestFood.proteinG !== null ? (
                  <p className="mt-1.5 text-xs leading-5 text-[var(--dim)]">
                    蛋白参考 {n.proteinRange.lo}–{n.proteinRange.hi}g（按体重{" "}
                    {n.proteinRange.weightKg}kg × 1.6–2.2g/kg）
                    {n.proteinState === "below"
                      ? "，这天没吃够"
                      : n.proteinState === "in"
                        ? "，这天在区间内"
                        : "，这天偏高"}
                    。
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={onGoLog}
                  aria-label="去日志页看饮食营养详情"
                  className="mt-2 text-sm text-[var(--blue)]"
                >
                  看分餐与营养详情 ›
                </button>
              </div>
            );
  })();

  const pendingDedupeCount = duplicateGroups(data).filter(
    (g) => g.status === "pending",
  ).length;

  return (
    <div className="space-y-3">
      {pendingDedupeCount ? (
        <button
          type="button"
          onClick={onGoSport}
          aria-label={`去运动页确认${pendingDedupeCount}组疑似重复训练`}
          className="flex w-full items-center justify-between gap-3 rounded-[var(--radius)] border border-[#3d3423] bg-[#211c11] px-4 py-3 text-left"
        >
          <span className="text-sm leading-6 text-[#e8c87a]">
            有 {pendingDedupeCount} 组训记与手表记录疑似同一场训练，负荷已先按一份算，去确认一下。
          </span>
          <span className="shrink-0 text-sm font-semibold text-[#e8c87a]">去确认 ›</span>
        </button>
      ) : null}
      {/* 智能建议 + Muse 分析（空间内置推理，不接外部 AI API） */}
      <section className="rounded-[var(--radius)] border border-[#2c2a3d] bg-[#191826] p-4">
        <div className="flex items-center gap-2">
          <Icon name="bolt" size={18} color="#a78bfa" />
          <h2 className="text-base font-semibold text-[#c4b5fd]">智能建议</h2>
        </div>
        <p className="mt-0.5 text-[11px] leading-4 text-[var(--faint)]">
          {dateStamp(r?.date, 2, "数据")} · {pulledStamp(data.appleSync.updatedAt, "手表拉取")} ·{" "}
          {pulledStamp(data.xunji.updatedAt, "训记拉取")}
        </p>
        <div className="mt-2 space-y-1.5">
          {derived.advice.map((a, i) => (
            <p key={i} className="text-[15px] leading-6 text-[var(--text)]">
              {a}
            </p>
          ))}
        </div>

        <div className="mt-4 border-t border-[#2c2a3d] pt-3">
          <p className="text-sm font-medium text-[var(--text)]">让 Muse 分析</p>
          <p className="mt-0.5 text-xs leading-5 text-[var(--dim)]">
            直接用你空间里的手表与训记数据分析，不用填任何 AI Key。
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {QUICK_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={analyzing}
                onClick={() => ask(q)}
                className="rounded-full bg-[#232136] px-3 py-1.5 text-left text-[13px] leading-5 text-[#c4b5fd] disabled:opacity-50"
              >
                {q.replace("综合分析我最近的恢复、睡眠和训练状态，", "综合分析：")}
              </button>
            ))}
          </div>
          <form onSubmit={submitQuestion} className="mt-2.5 flex gap-2">
            <input
              {...FIELDS.analyzeHealth.question}
              aria-label="向 Muse 提问"
              placeholder="问点什么，比如：这周练得够吗？"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="min-w-0 flex-1 rounded-full bg-[#100f1a] px-4 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--faint)]"
            />
            <button
              type="submit"
              disabled={analyzing}
              className="shrink-0 rounded-full bg-[#a78bfa] px-4 py-2.5 text-sm font-semibold text-[#1a1206] disabled:opacity-50"
            >
              {analyzing ? "分析中…" : "分析"}
            </button>
          </form>
          {questionError || analyzeError ? (
            <p role="alert" className="mt-2 text-sm text-[#ff6b6b]">
              {questionError || analyzeError}
            </p>
          ) : null}
          {analyzing ? (
            <p className="mt-3 text-sm text-[var(--dim)]" role="status">
              Muse 正在看你的睡眠、恢复和训练数据…
            </p>
          ) : analysis ? (
            <div className="mt-3 rounded-2xl bg-[#100f1a] p-3.5">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 text-xs leading-5 text-[var(--faint)]">
                  {new Intl.DateTimeFormat("zh-CN", {
                    timeZone: "Asia/Shanghai",
                    month: "numeric",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                  }).format(new Date(analysis.createdAt))}{" "}
                  · {analysis.question}
                </p>
                <button
                  type="button"
                  onClick={() => setAnalysisOpen((v) => !v)}
                  aria-expanded={analysisOpen}
                  aria-label={analysisOpen ? "收起分析" : "展开分析"}
                  className="flex shrink-0 items-center gap-1 rounded-full bg-[#232136] px-2.5 py-1 text-xs text-[#c4b5fd]"
                >
                  {analysisOpen ? "收起" : "展开"}
                  <span aria-hidden="true">{analysisOpen ? "▴" : "▾"}</span>
                </button>
              </div>
              <p className="mt-1.5 text-[15px] font-medium leading-6 text-[var(--text)]">
                {analysis.headline}
              </p>
              {analysisOpen ? (
              <>
              <ul className="mt-2 space-y-1.5">
                {analysis.points.map((p, i) => (
                  <li key={i} className="flex gap-2 text-sm leading-6 text-[var(--text)]">
                    <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#a78bfa]" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
              {analysis.caution ? (
                <p className="mt-2.5 rounded-xl bg-[#211c11] px-3 py-2 text-xs leading-5 text-[#e8c87a]">
                  {analysis.caution}
                </p>
              ) : null}
              </>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* 准备指数 */}
      <Card
        title="训练准备度"
        stamp={`${dateStamp(r?.date, 2, "数据")} · ${pulledStamp(data.appleSync.updatedAt, "手表拉取")}`}
        right={
          r ? (
            <span className="text-xs text-[var(--dim)]">
              {fmtDate(r.date)}起床 · 近30天个人基线
            </span>
          ) : null
        }
      >
        {r ? (
          <>
            <Ring
              score={r.score}
              color={BAND_COLOR[r.band]}
              label={r.bandLabel}
              sub="绿≥70 黄40–69 红<40"
            />
            <button
              type="button"
              onClick={() => setShowParts((v) => !v)}
              aria-expanded={showParts}
              className="mt-2 w-full rounded-full bg-[var(--surface-2)] py-2.5 text-sm font-medium text-[var(--text)]"
            >
              {showParts ? "收起算法拆解" : "为什么是这个分？看拆解"}
            </button>
            {showParts ? (
              <div className="mt-3 space-y-3">
                {r.parts.map((p) => (
                  <div key={p.key}>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium text-[var(--text)]">
                        {p.label}
                        <span className="ml-1.5 text-xs text-[var(--faint)]">权重 {p.weight}%</span>
                      </span>
                      <span className="tabular-nums text-[var(--dim)]">
                        {p.score === null ? "缺失，不计" : `${Math.round(p.score)} 分`}
                      </span>
                    </div>
                    <div className="mt-1">
                      <Bar
                        pct={p.score ?? 0}
                        color={
                          p.score === null
                            ? "#3a3b40"
                            : p.score >= 70
                              ? "#2fd68f"
                              : p.score >= 45
                                ? "#f5a623"
                                : "#ff6b6b"
                        }
                        height={6}
                      />
                    </div>
                    <p className="mt-1 text-xs leading-5 text-[var(--dim)]">{p.detail}</p>
                  </div>
                ))}
                <p className="rounded-2xl bg-[var(--surface-2)] p-3 text-xs leading-5 text-[var(--dim)]">
                  算法：个人基线 z-score 法。HRV 取 ln 后与近 30 天基线比（权重 35%），
                  静息心率反向计分（20%），睡眠时长对你的 {data.sleepGoalHours}h 目标（20%）
                  加规律性（5%），腕温（10%）、呼吸与血氧（5%）、昨日训练负荷（10%）。
                  正对基线约 68 分。思路参考 HRV-guided training 公开研究与透明公式实现，
                  公式为本空间原创。Apple Health 的 HRV 是 SDNN 口径（研究多用 rMSSD），
                  所以只和自己的基线比。这是恢复参考，不是医疗诊断。
                </p>
              </div>
            ) : null}
          </>
        ) : (
          <Empty text="还没有完整睡眠记录。戴着手表睡一晚，明早这里就有准备指数。" />
        )}
      </Card>

      {/* 电能 / 压力 */}
      <div className="grid grid-cols-2 gap-3">
        <Card title="身体电能" stamp={dateStamp(derived.latestDaily?.date, 2, "数据")}>
          <p className="text-4xl font-bold tabular-nums text-[var(--text)]">
            {derived.battery ?? "--"}
            <span className="ml-1 text-sm font-normal text-[var(--dim)]">%</span>
          </p>
          <div className="mt-3">
            <Bar pct={derived.battery ?? 0} color="#2fd68f" />
          </div>
          <p className="mt-2 text-xs leading-5 text-[var(--dim)]">
            起床 {r?.score ?? "--"}，扣掉{anchor ? fmtDate(anchor.date) : ""}活动消耗后估算
          </p>
        </Card>
        <Card title="压力估算" stamp={dateStamp(derived.latestDaily?.date, 2, "数据")}>
          <div className="pt-2">
            <SegmentBar
              pct={derived.stress ?? 0}
              colors={["#4da3ff", "#2fd68f", "#f5a623", "#ff6b6b"]}
            />
          </div>
          <p className="mt-3 text-4xl font-bold tabular-nums text-[var(--text)]">
            {derived.stress ?? "--"}
            <span className="ml-1 text-sm font-normal text-[var(--dim)]">%</span>
          </p>
          <p className="mt-1 text-sm text-[var(--blue)]">{derived.stressLabel}</p>
          <p className="mt-1 text-xs leading-5 text-[var(--dim)]">由 HRV 与静息心率偏移估算</p>
        </Card>
      </div>

      {/* 输出 / 疲劳度 */}
      <div className="grid grid-cols-2 gap-3">
        <Card title="体能输出" stamp={dateStamp(derived.latestDaily?.date, 2, "数据")}>
          <p className="text-4xl font-bold tabular-nums text-[var(--text)]">
            {derived.outputPct ?? "--"}
            <span className="ml-1 text-sm font-normal text-[var(--dim)]">%</span>
          </p>
          <div className="mt-3">
            <Bar pct={derived.outputPct ?? 0} color="#f5a623" />
          </div>
          <p className="mt-2 text-xs leading-5 text-[var(--dim)]">
            {anchor
              ? `${fmtDate(anchor.date)}活动 ${anchor.activeKcal != null ? Math.round(anchor.activeKcal) : "--"} 千卡 · ${anchor.steps != null ? Math.round(anchor.steps).toLocaleString() : "--"} 步`
              : "无活动数据"}
          </p>
        </Card>
        <Card title="训练疲劳度" stamp={dateStamp(derived.latestDaily?.date, 2, "数据")}>
          {derived.fatigue ? (
            <FatigueHuman fatigue={derived.fatigue} compact />
          ) : (
            <Empty text="无训练负荷数据" />
          )}
        </Card>
      </div>

      {/* 睡眠 */}
      <Card
        title="睡眠"
        stamp={`${dateStamp(sleep ? dateOf(sleep.endAt) : null, 2, "数据")} · ${pulledStamp(data.appleSync.updatedAt, "手表拉取")}`}
        right={
          sleep ? (
            <span className="text-xs text-[var(--dim)]">
              {timeOf(sleep.startAt)} – {timeOf(sleep.endAt)}
            </span>
          ) : null
        }
      >
        {sleep ? (
          <>
            <div className="flex h-3 overflow-hidden rounded-full">
              <div style={{ width: `${stage(sleep.deepSec)}%`, background: "#4da3ff" }} />
              <div style={{ width: `${stage(sleep.remSec)}%`, background: "#a78bfa" }} />
              <div style={{ width: `${stage(sleep.coreSec)}%`, background: "#2fd68f" }} />
              <div style={{ width: `${stage(sleep.awakeSec)}%`, background: "#f5a623" }} />
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--dim)]">
              <span>深睡 {fmtHours((sleep.deepSec ?? 0) / 3600)}</span>
              <span>REM {fmtHours((sleep.remSec ?? 0) / 3600)}</span>
              <span>核心 {fmtHours((sleep.coreSec ?? 0) / 3600)}</span>
              <span>清醒 {Math.round((sleep.awakeSec ?? 0) / 60)} 分钟</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3">
              <Stat label="睡眠时长" value={fmtHours(sleepHours(sleep))} />
              <Stat
                label="睡眠评分"
                value={derived.sleepScore ? String(derived.sleepScore.score) : "--"}
                sub={
                  derived.sleepScore
                    ? derived.sleepScore.bandLabel
                    : sleep.efficiency != null
                      ? `效率 ${round(sleep.efficiency, 1)}%`
                      : undefined
                }
                color={
                  derived.sleepScore
                    ? derived.sleepScore.score >= 70
                      ? "#2fd68f"
                      : derived.sleepScore.score >= 55
                        ? "#f5a623"
                        : "#ff6b6b"
                    : undefined
                }
              />
              <Stat label="目标时长" value={`${data.sleepGoalHours}h`} sub="健康页可改" />
            </div>
          </>
        ) : (
          <Empty text="暂无睡眠记录" />
        )}
      </Card>

      {/* 身体指标 */}
      <Card
        title="身体指标"
        stamp={`${dateStamp([hrv.latestDate, rhr.latestDate, resp.latestDate, spo2.latestDate, temp.latestDate].filter((d): d is string => d !== null).sort().at(-1), 2, "最近数据")} · ${pulledStamp(data.appleSync.updatedAt, "手表拉取")}`}
      >
        <div className="grid grid-cols-5 gap-2 text-center">
          {[
            { icon: "heart" as const, color: "#ff6b6b", label: "HRV", value: hrv.latest != null ? `${round(hrv.latest)}` : "--", unit: "ms" },
            { icon: "heart" as const, color: "#f472b6", label: "静息心率", value: rhr.latest != null ? `${round(rhr.latest)}` : "--", unit: "bpm" },
            { icon: "lungs" as const, color: "#4da3ff", label: "呼吸", value: resp.latest != null ? `${round(resp.latest, 1)}` : "--", unit: "次/分" },
            { icon: "drop" as const, color: "#f472b6", label: "血氧", value: spo2.latest != null ? `${round(spo2.latest * 100, 1)}` : "--", unit: "%" },
            { icon: "temp" as const, color: "#f5a623", label: "腕温", value: temp.latest != null ? `${round(temp.latest, 1)}` : "--", unit: "°C" },
          ].map((m) => (
            <div key={m.label} className="min-w-0">
              <div className="flex justify-center">
                <Icon name={m.icon} size={20} color={m.color} />
              </div>
              <p className="mt-1.5 truncate text-base font-semibold tabular-nums text-[var(--text)]">
                {m.value}
                <span className="ml-0.5 text-[10px] font-normal text-[var(--dim)]">{m.unit}</span>
              </p>
              <p className="truncate text-[11px] text-[var(--dim)]">{m.label}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* 能量平衡 */}
      <Card
        title="能量平衡"
        stamp={`${dateStamp(latestFood?.date, 7, "饮食数据")} · ${pulledStamp(data.xunji.updatedAt, "训记拉取")}`}
      >
        {xunjiPending(data, data.xunji.food.length > 0) ? (
          <>
            <p className="text-sm leading-6 text-[var(--dim)]">
              {expenditure !== null
                ? `${anchor ? fmtDate(anchor.date) : ""}总消耗约 ${Math.round(expenditure)} 千卡（活动+基础）。`
                : ""}
              摄入要等训记饮食接入后才能算平衡。
            </p>
            <div className="mt-3">
              <PendingXunjiCard data={data} refreshingText="正在逐日拉取训练与饮食，第一次同步要几分钟，好了自动更新。" />
            </div>
          </>
        ) : balance !== null && latestFood ? (
          <>
            <div className="flex items-baseline justify-between">
              <p className="text-4xl font-bold tabular-nums text-[var(--text)]">
                {balance >= 0 ? "+" : ""}
                {Math.round(balance)}
                <span className="ml-1 text-sm font-normal text-[var(--dim)]">千卡</span>
              </p>
              <p className="text-sm tabular-nums text-[var(--dim)]">
                摄入 {Math.round(latestFood.calories ?? 0)} / 消耗 {Math.round(expenditure ?? 0)}
              </p>
            </div>
            <p className="mt-2 text-xs text-[var(--dim)]">
              {fmtDate(latestFood.date)}训记饮食记录日{balance < 0 ? "，热量缺口" : "，热量盈余"}
            </p>
            {macroSummary}
          </>
        ) : (
          <>
            <Empty
              text={
                latestFood
                  ? `${fmtDate(latestFood.date)}摄入 ${Math.round(latestFood.calories ?? 0)} 千卡，当天手表消耗数据不全，算不了平衡；营养结构看下面。`
                  : "训记近 90 天没有饮食记录，去日志页看看。"
              }
            />
            {macroSummary}
          </>
        )}
      </Card>

      {/* 最近训练 */}
      <Card
        title="最近训练"
        stamp={`${dateStamp(lastXunji?.date ?? (yesterday[0] ? dateOf(yesterday[0].startAt) : null), 14, "最近一次")} · ${pulledStamp(data.xunji.updatedAt, "训记拉取")}`}
      >
        {lastXunji ? (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-base font-medium text-[var(--text)]">
                {lastXunji.title}
                <span className="ml-2 text-xs text-[var(--dim)]">训记</span>
              </p>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {fmtDate(lastXunji.date)}
                {lastXunji.muscleGroups.length ? ` · ${lastXunji.muscleGroups.join("/")}` : ""}
                {lastXunji.volumeKg ? ` · 容量 ${Math.round(lastXunji.volumeKg).toLocaleString()}kg` : ""}
              </p>
            </div>
            <Icon name="dumbbell" size={26} color="#a78bfa" />
          </div>
        ) : yesterday[0] ? (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-base font-medium text-[var(--text)]">
                {workoutLabel(yesterday[0].type)}
                <span className="ml-2 text-xs text-[var(--dim)]">手表</span>
              </p>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {fmtDate(dateOf(yesterday[0].startAt))} {timeOf(yesterday[0].startAt)}
                {yesterday[0].activeSec ? ` · ${Math.round(yesterday[0].activeSec / 60)} 分钟` : ""}
                {yesterday[0].energyKcal ? ` · ${Math.round(yesterday[0].energyKcal)} 千卡` : ""}
              </p>
            </div>
            <Icon name="dumbbell" size={26} color="#a78bfa" />
          </div>
        ) : (
          <Empty text="暂无训练记录" />
        )}
      </Card>
    </div>
  );
}
