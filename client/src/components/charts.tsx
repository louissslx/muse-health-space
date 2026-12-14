import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmtDate } from "../lib/model";

export interface Point {
  date: string;
  value: number | null;
}

const axisProps = {
  tick: { fill: "#9b9ea6", fontSize: 11 },
  axisLine: false,
  tickLine: false,
} as const;

function ChartTooltip({
  active,
  payload,
  label,
  unit,
  digits,
}: {
  active?: boolean;
  payload?: { value?: number }[];
  label?: string;
  unit: string;
  digits: number;
}) {
  if (!active || !payload?.length || payload[0]?.value == null) return null;
  return (
    <div className="rounded-xl bg-[#26272c] px-3 py-2 text-sm text-[var(--text)] shadow-lg">
      <span className="text-[var(--dim)]">{label ? fmtDate(label) : ""} </span>
      <span className="font-semibold tabular-nums">
        {payload[0].value.toFixed(digits)}
        {unit}
      </span>
    </div>
  );
}

/**
 * 趋势折线 —— 曲线口径（同步 EnergyOS，防复发）：原始日值直连
 * （linear 直线，禁止平滑曲线）、缺失日期断开不插值、
 * 休息日由数据层给 0（见 dailyLoadSeries）。右边距收紧拉宽绘图区。
 */
export function TrendLine({
  points,
  color,
  unit = "",
  digits = 0,
  refValue,
  refLabel,
  height = 190,
}: {
  points: Point[];
  color: string;
  unit?: string;
  digits?: number;
  refValue?: number;
  refLabel?: string;
  height?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={points} margin={{ top: 8, right: 2, bottom: 0, left: -16 }}>
        <defs>
          <linearGradient id={`g-${color}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.35} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#26272c" vertical={false} />
        <XAxis
          dataKey="date"
          {...axisProps}
          tickFormatter={(d: string) => fmtDate(d)}
          minTickGap={36}
        />
        <YAxis {...axisProps} domain={["auto", "auto"]} width={40} />
        <Tooltip content={<ChartTooltip unit={unit} digits={digits} />} />
        {refValue !== undefined ? (
          <ReferenceLine
            y={refValue}
            stroke="#9b9ea6"
            strokeDasharray="4 4"
            label={
              refLabel
                ? { value: refLabel, fill: "#9b9ea6", fontSize: 11, position: "insideTopRight" }
                : undefined
            }
          />
        ) : null}
        <Area
          type="linear"
          dataKey="value"
          stroke={color}
          strokeWidth={2.5}
          fill={`url(#g-${color})`}
          connectNulls={false}
          dot={false}
          activeDot={{ r: 4, fill: color, stroke: "#060708" }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** 睡眠时长柱状：从 0 起，目标线标注。 */
export function SleepBars({
  points,
  goal,
  height = 170,
}: {
  points: Point[];
  goal: number;
  height?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={points} margin={{ top: 8, right: 2, bottom: 0, left: -16 }}>
        <CartesianGrid stroke="#26272c" vertical={false} />
        <XAxis
          dataKey="date"
          {...axisProps}
          tickFormatter={(d: string) => fmtDate(d)}
          minTickGap={36}
        />
        <YAxis {...axisProps} domain={[0, "auto"]} width={40} unit="h" />
        <Tooltip content={<ChartTooltip unit="h" digits={1} />} />
        <ReferenceLine
          y={goal}
          stroke="#f5a623"
          strokeDasharray="4 4"
          label={{ value: `目标 ${goal}h`, fill: "#f5a623", fontSize: 11, position: "insideTopRight" }}
        />
        <Bar dataKey="value" fill="#4da3ff" radius={[4, 4, 0, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** 指标卡小趋势线 */
export function MiniLine({
  points,
  color,
  height = 44,
}: {
  points: Point[];
  color: string;
  height?: number;
}) {
  if (points.filter((p) => p.value !== null).length < 2) {
    return <div style={{ height }} className="flex items-center text-xs text-[var(--faint)]">数据不足</div>;
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={points} margin={{ top: 4, right: 2, bottom: 2, left: 2 }}>
        <YAxis hide domain={["auto", "auto"]} />
        <Line
          type="linear"
          dataKey="value"
          stroke={color}
          strokeWidth={2}
          dot={false}
          connectNulls={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
