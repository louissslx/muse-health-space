import { useState } from "react";
import { Bar, Card, Empty, Icon, PendingXunji, Ring, SegmentBar, Stat } from "../components/ui";
import {
  dateOf,
  fmtDate,
  fmtHours,
  metricStat,
  round,
  sleepHours,
  timeOf,
  workoutLabel,
  type Dashboard,
  type Derived,
} from "../lib/model";

const BAND_COLOR = { green: "#2fd68f", yellow: "#f5a623", red: "#ff6b6b" } as const;

export function TodayPage({ data, derived }: { data: Dashboard; derived: Derived }) {
  const [showParts, setShowParts] = useState(false);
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

  return (
    <div className="space-y-3">
      {/* 智能建议 */}
      <section className="rounded-[var(--radius)] border border-[#2c2a3d] bg-[#191826] p-4">
        <div className="flex items-center gap-2">
          <Icon name="bolt" size={18} color="#a78bfa" />
          <h2 className="text-base font-semibold text-[#c4b5fd]">智能建议</h2>
        </div>
        <div className="mt-2 space-y-1.5">
          {derived.advice.map((a, i) => (
            <p key={i} className="text-[15px] leading-6 text-[var(--text)]">
              {a}
            </p>
          ))}
        </div>
      </section>

      {/* 准备指数 */}
      <Card
        title="训练准备度"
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
        <Card title="身体电能">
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
        <Card title="压力估算">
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
        <Card title="体能输出">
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
        <Card title="训练疲劳度">
          {derived.fatigue ? (
            <>
              <div className="pt-2">
                <SegmentBar
                  pct={((20 - derived.fatigue.tsb) / 40) * 100}
                  colors={["#4da3ff", "#2fd68f", "#f5a623", "#ff6b6b"]}
                />
              </div>
              <p className="mt-3 text-3xl font-bold tabular-nums text-[var(--blue)]">
                {derived.fatigue.tsb}
              </p>
              <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
                TSB {derived.fatigue.tsb >= 0 ? "已就绪" : "疲劳累积中"} · ATL {derived.fatigue.atl} / CTL {derived.fatigue.ctl}
              </p>
            </>
          ) : (
            <Empty text="无训练负荷数据" />
          )}
        </Card>
      </div>

      {/* 睡眠 */}
      <Card
        title="睡眠"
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
                label="睡眠质量"
                value={sleep.qualityScore != null ? String(Math.round(sleep.qualityScore)) : "--"}
                sub={sleep.efficiency != null ? `效率 ${round(sleep.efficiency, 1)}%` : undefined}
              />
              <Stat label="目标时长" value={`${data.sleepGoalHours}h`} sub="健康页可改" />
            </div>
          </>
        ) : (
          <Empty text="暂无睡眠记录" />
        )}
      </Card>

      {/* 身体指标 */}
      <Card title="身体指标">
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
      <Card title="能量平衡">
        {data.xunji.status === "pending" || (data.xunji.status === "refreshing" && !data.xunji.food.length) ? (
          <>
            <p className="text-sm leading-6 text-[var(--dim)]">
              {expenditure !== null
                ? `${anchor ? fmtDate(anchor.date) : ""}总消耗约 ${Math.round(expenditure)} 千卡（活动+基础）。`
                : ""}
              摄入要等训记饮食接入后才能算平衡。
            </p>
            <div className="mt-3">
              <PendingXunji title={data.xunji.status === "refreshing" ? "训记同步中" : "待接入训记"} message={data.xunji.status === "refreshing" ? "正在逐日拉取训练与饮食，第一次同步要几分钟，好了自动更新。" : data.xunji.message} />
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
          </>
        ) : (
          <Empty
            text={
              latestFood
                ? `${fmtDate(latestFood.date)}摄入 ${Math.round(latestFood.calories ?? 0)} 千卡，当天手表消耗数据不全，算不了平衡。`
                : "训记近 90 天没有饮食记录，去日志页看看。"
            }
          />
        )}
      </Card>

      {/* 最近训练 */}
      <Card title="最近训练">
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
