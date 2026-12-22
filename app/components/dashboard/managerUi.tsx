// app/components/dashboard/managerUi.tsx
// Pieces shared by the Sales Manager and Purchase Manager dashboards: page header with a month
// picker, panel cards, a two-series bar chart, a donut and horizontal bars (plain SVG / CSS).

"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";

import { cardClass } from "./dashboardUi";

/** Shades of the theme green, darkest first (slices, bars). */
export const GREENS = ["#15803d", "#22a046", "#4cc46a", "#8bdc9f", "#c3efce", "#e3f7e8"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** This month and the 23 before it, as "YYYY-MM". */
export function monthOptions(): { key: string; label: string }[] {
  const now = new Date();
  const list: { key: string; label: string }[] = [];
  for (let i = 0; i < 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    list.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` });
  }
  return list;
}

export function currentMonthKey(): string {
  return monthOptions()[0].key;
}

export function ManagerHeader({
  icon,
  title,
  subtitle,
  month,
  onMonth,
  loading,
}: {
  icon: string;
  title: string;
  subtitle: string;
  month: string;
  onMonth: (m: string) => void;
  loading?: boolean;
}) {
  const options = useMemo(monthOptions, []);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3.5">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900">
          <Icon icon={icon} className="size-8" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-black dark:text-white">{title}</h2>
          <p className="text-[13px] text-slate-600 dark:text-slate-400">{subtitle}</p>
        </div>
      </div>
      <label className="relative inline-flex items-center">
        <Icon icon={loading ? "tabler:loader-2" : "tabler:calendar"} className={cn("pointer-events-none absolute left-3 size-4.5 text-slate-600", loading && "animate-spin")} />
        <select
          value={month}
          onChange={(e) => onMonth(e.target.value)}
          aria-label="Month"
          className="h-11 appearance-none rounded-xl border border-slate-200 bg-white pl-10 pr-10 text-sm font-semibold text-slate-900 shadow-2xs outline-none transition hover:border-emerald-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        >
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon icon="tabler:chevron-down" className="pointer-events-none absolute right-3 size-4 text-slate-500" />
      </label>
    </div>
  );
}

export function Panel({ icon, title, right, children, className }: { icon: string; title: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn(cardClass, "p-5", className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2.5 text-[16px] font-bold tracking-tight text-black dark:text-white">
          <Icon icon={icon} className="size-6 text-emerald-700 dark:text-emerald-400" />
          {title}
        </h3>
        {right}
      </div>
      {children}
    </section>
  );
}

export function EmptyNote({ text }: { text: string }) {
  return (
    <div className="flex h-44 flex-col items-center justify-center text-center text-sm text-slate-400">
      <Icon icon="tabler:chart-bar-off" className="mb-2 size-9 text-slate-300" />
      {text}
    </div>
  );
}

function niceMax(value: number): number {
  if (value <= 0) return 100;
  const pow = Math.pow(10, Math.floor(Math.log10(value)));
  const unit = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * pow >= value) ?? 10;
  return unit * pow;
}

/** Grouped bars: this period (dark green) vs the same months last year (light green). */
export function ComparisonBars({
  data,
  format,
  formatExact,
  currentLabel = "This Year",
  previousLabel = "Last Year",
}: {
  data: { label: string; current: number; previous: number }[];
  format: (n: number) => string;
  formatExact: (n: number) => string;
  currentLabel?: string;
  previousLabel?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...data.flatMap((d) => [d.current, d.previous])));
  const W = 560;
  const H = 230;
  const left = 56;
  const bottom = 28;
  const top = 10;
  const plotH = H - top - bottom;
  const groupW = (W - left - 8) / Math.max(1, data.length);
  const barW = Math.min(30, groupW / 3);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
  const y = (v: number) => top + plotH - (Math.max(0, v) / max) * plotH;

  return (
    <div>
      <div className="mb-2 flex justify-end gap-4 text-[12px] font-medium text-slate-700 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: GREENS[0] }} />
          {currentLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: GREENS[3] }} />
          {previousLabel}
        </span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Monthly comparison chart">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={W - 4} y1={y(t)} y2={y(t)} stroke="currentColor" className="text-slate-100 dark:text-slate-800" />
              <text x={left - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-600 text-[11px] dark:fill-slate-400">
                {format(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = left + groupW * i + groupW / 2;
            return (
              <g key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={left + groupW * i} y={top} width={groupW} height={plotH} fill="transparent" />
                <rect x={cx - barW - 2} y={y(d.current)} width={barW} height={Math.max(0, top + plotH - y(d.current))} rx={3} fill={GREENS[0]} opacity={hover === null || hover === i ? 1 : 0.55} />
                <rect x={cx + 2} y={y(d.previous)} width={barW} height={Math.max(0, top + plotH - y(d.previous))} rx={3} fill={GREENS[3]} opacity={hover === null || hover === i ? 1 : 0.55} />
                <text x={cx} y={H - 8} textAnchor="middle" className="fill-slate-800 text-[12px] font-medium dark:fill-slate-200">
                  {d.label}
                </text>
              </g>
            );
          })}
        </svg>
        {hover !== null && data[hover] && (
          <div className="pointer-events-none absolute right-2 top-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12px] shadow-md dark:border-slate-700 dark:bg-slate-900">
            <p className="font-bold text-black dark:text-white">{data[hover].label}</p>
            <p className="text-slate-700 dark:text-slate-300">
              {currentLabel}: <strong>{formatExact(data[hover].current)}</strong>
            </p>
            <p className="text-slate-700 dark:text-slate-300">
              {previousLabel}: <strong>{formatExact(data[hover].previous)}</strong>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Donut with the total in the middle and a legend with percentages. */
export function Donut({
  slices,
  total,
  centerLabel,
  format,
  formatExact,
}: {
  slices: { label: string; value: number; pct: number }[];
  total: number;
  centerLabel: string;
  format: (n: number) => string;
  formatExact: (n: number) => string;
}) {
  const R = 70;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-around">
      <div className="relative size-48 shrink-0">
        <svg viewBox="0 0 180 180" className="size-full -rotate-90">
          <circle cx="90" cy="90" r={R} fill="none" stroke="#eef3ec" strokeWidth="26" />
          {slices.map((s, i) => {
            const len = (s.pct / 100) * C;
            const el = (
              <circle
                key={s.label}
                cx="90"
                cy="90"
                r={R}
                fill="none"
                stroke={GREENS[i % GREENS.length]}
                strokeWidth="26"
                strokeDasharray={`${len} ${C - len}`}
                strokeDashoffset={-offset}
              >
                <title>{`${s.label}: ${formatExact(s.value)} (${s.pct}%)`}</title>
              </circle>
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-xl font-extrabold text-black dark:text-white">{format(total)}</span>
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">{centerLabel}</span>
        </div>
      </div>
      <ul className="min-w-0 space-y-2.5">
        {slices.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2.5 text-[14px] font-semibold text-slate-800 dark:text-slate-200" title={formatExact(s.value)}>
            <span className="size-3.5 shrink-0 rounded-sm" style={{ background: GREENS[i % GREENS.length] }} />
            <span className="truncate">
              {s.label} – {s.pct}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal bars with a label and a percentage. */
export function HBars({ rows, suffix = "%", title }: { rows: { label: string; pct: number; hint?: string }[]; suffix?: string; title?: (r: { label: string; pct: number }) => string }) {
  return (
    <ul className="space-y-3.5">
      {rows.map((r, i) => (
        <li key={r.label} className="grid grid-cols-[minmax(90px,140px)_1fr_52px] items-center gap-3 text-[14px]" title={title?.(r) ?? r.hint}>
          <span className="truncate font-medium text-slate-800 dark:text-slate-200">{r.label}</span>
          <span className="h-4 overflow-hidden rounded-md bg-slate-100 dark:bg-slate-800">
            <span className="block h-full rounded-md" style={{ width: `${Math.min(100, Math.max(2, r.pct))}%`, background: GREENS[Math.min(i, GREENS.length - 1)] }} />
          </span>
          <span className="text-right font-semibold tabular-nums text-slate-800 dark:text-slate-200">
            {r.pct}
            {suffix}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "↑ +12.6%" in green (or red when down). */
export function Growth({ value, goodWhenUp = true }: { value: number | null; goodWhenUp?: boolean }) {
  if (value === null) return <span className="text-[13px] font-semibold text-slate-500">New</span>;
  const up = value > 0;
  const good = value === 0 ? null : up === goodWhenUp;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[13px] font-bold tabular-nums", good === null ? "text-slate-500" : good ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600")}>
      <Icon icon={value === 0 ? "tabler:minus" : up ? "tabler:arrow-up" : "tabler:arrow-down"} className="size-4" />
      {up ? "+" : ""}
      {value.toFixed(1)}%
    </span>
  );
}
