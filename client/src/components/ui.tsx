import type { ReactNode } from "react";
import { clamp } from "../lib/model";

export function Card({
  title,
  right,
  children,
  className = "",
}: {
  title?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-[var(--radius)] bg-[var(--surface)] p-4 ${className}`}
    >
      {title ? (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[var(--text)]">{title}</h2>
          {right}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className="py-3 text-sm leading-6 text-[var(--dim)]">{text}</p>;
}

export function PendingXunji({
  message,
  title = "待接入训记",
}: {
  message: string | null;
  title?: string;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-4">
      <p className="text-sm font-medium text-[var(--text)]">{title}</p>
      <p className="mt-1 text-sm leading-6 text-[var(--dim)]">
        {message ?? "Key 录入后点右上角刷新，训练、饮食和身体数据会自动进来。"}
      </p>
    </div>
  );
}

/** 准备指数大圆环 */
export function Ring({
  score,
  color,
  label,
  sub,
}: {
  score: number | null;
  color: string;
  label: string;
  sub: string;
}) {
  const r = 84;
  const c = 2 * Math.PI * r;
  const pct = score === null ? 0 : clamp(score, 0, 100) / 100;
  return (
    <div className="relative mx-auto h-52 w-52">
      <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
        <circle cx="100" cy="100" r={r} fill="none" stroke="#26272c" strokeWidth="14" />
        <circle
          cx="100"
          cy="100"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset .8s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-5xl font-bold tabular-nums text-[var(--text)]">
          {score ?? "--"}
        </span>
        <span className="mt-1 text-sm font-medium" style={{ color }}>
          {label}
        </span>
        <span className="mt-0.5 max-w-[9rem] text-center text-[11px] leading-4 text-[var(--dim)]">{sub}</span>
      </div>
    </div>
  );
}

export function Bar({
  pct,
  color,
  height = 8,
}: {
  pct: number;
  color: string;
  height?: number;
}) {
  return (
    <div
      className="w-full overflow-hidden rounded-full bg-[#26272c]"
      style={{ height }}
      role="presentation"
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${clamp(pct, 0, 100)}%`,
          background: color,
          transition: "width .6s ease",
        }}
      />
    </div>
  );
}

/** 分段刻度条（压力/疲劳度用） */
export function SegmentBar({
  pct,
  colors,
}: {
  pct: number;
  colors: string[];
}) {
  return (
    <div className="relative">
      <div className="flex gap-1">
        {colors.map((c, i) => (
          <div
            key={i}
            className="h-2.5 flex-1 rounded-full"
            style={{ background: c, opacity: 0.85 }}
          />
        ))}
      </div>
      <div
        className="absolute -top-1 h-4.5 w-1 rounded bg-white shadow"
        style={{ left: `calc(${clamp(pct, 0, 100)}% - 2px)`, height: 18 }}
      />
    </div>
  );
}

export function Stat({
  label,
  value,
  unit,
  sub,
  color,
}: {
  label: string;
  value: string;
  unit?: string;
  sub?: string;
  color?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="truncate text-xs text-[var(--dim)]">{label}</p>
      <p className="mt-0.5 truncate text-xl font-semibold tabular-nums text-[var(--text)]">
        <span style={color ? { color } : undefined}>{value}</span>
        {unit ? <span className="ml-0.5 text-xs font-normal text-[var(--dim)]">{unit}</span> : null}
      </p>
      {sub ? <p className="truncate text-xs text-[var(--dim)]">{sub}</p> : null}
    </div>
  );
}

const PATHS: Record<string, string> = {
  today: "M4 5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5zm4 11h5v-5H8v5z",
  heart:
    "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z",
  log: "M12 3a9 9 0 1 0 9 9h-2a7 7 0 1 1-7-7V3zm1 0v8h8a9 9 0 0 0-8-8z",
  sport: "M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z",
  trend: "M3 17l6-6 4 4 8-8v5h2V3h-9v2h5l-6 6-4-4-8 8 2 2z",
  refresh:
    "M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z",
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z",
  flame:
    "M12 2s5 4.6 5 9a5 5 0 0 1-10 0c0-1.8.8-3.4 2-4.8.3 1.2 1 2.1 2 2.8C10.7 6.6 11 4 12 2z",
  drop: "M12 2s6 7 6 11a6 6 0 1 1-12 0c0-4 6-11 6-11z",
  temp: "M10 4a2 2 0 1 1 4 0v9.3a4.5 4.5 0 1 1-4 0V4zm2 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  lungs:
    "M11 3v8.2C9.8 9.6 8.6 8 7 8c-2.2 0-3 2.4-3 6v3a3 3 0 0 0 3 3c1.6 0 3-1 4-2.6V3zm2 0v14.4c1 1.6 2.4 2.6 4 2.6a3 3 0 0 0 3-3v-3c0-3.6-.8-6-3-6-1.6 0-2.8 1.6-4 3.2V3z",
  dumbbell:
    "M2 10v4h2v-4H2zm3-3v10h2V7H5zm12 0v10h2V7h-2zm3 3v4h2v-4h-2zM8 11h8v2H8v-2z",
  food: "M7 2v8H5V2H3v8a3 3 0 0 0 3 3v9h2v-9a3 3 0 0 0 3-3V2H9v8H7V2zm12 0c-1.7 0-3 2.7-3 6 0 2.8 1 5 2 5v9h2V2h-1z",
  scale:
    "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm7 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  bolt: "M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z",
  chevron: "M9 6l6 6-6 6-1.4-1.4L12.2 12 7.6 7.4 9 6z",
};

export function Icon({
  name,
  size = 22,
  color = "currentColor",
}: {
  name: keyof typeof PATHS;
  size?: number;
  color?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={color}
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
