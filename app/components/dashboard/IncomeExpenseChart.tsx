// app/components/dashboard/IncomeExpenseChart.tsx
// Grouped bar chart (plain SVG): income vs expenses per month.

"use client";

import { useState } from "react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type TrendMonth = { month: number; income: number; expenses: number };

function niceMax(value: number): number {
  if (value <= 0) return 100;
  const pow = Math.pow(10, Math.floor(Math.log10(value)));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const unit = steps.find((s) => s * pow >= value) ?? 10;
  return unit * pow;
}

export default function IncomeExpenseChart({
  months,
  format,
  formatExact,
}: {
  months: TrendMonth[];
  format: (n: number) => string;
  formatExact: (n: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);

  const W = 760;
  const H = 260;
  const left = 58;
  const right = 8;
  const top = 10;
  const bottom = 28;
  const plotW = W - left - right;
  const plotH = H - top - bottom;

  const maxValue = niceMax(Math.max(0, ...months.flatMap((m) => [m.income, m.expenses])));
  const ticks = 6;
  const slot = plotW / 12;
  const barW = Math.min(16, slot * 0.3);
  const y = (v: number) => top + plotH - (Math.max(0, v) / maxValue) * plotH;

  const hovered = hover !== null ? months[hover] : null;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[260px] w-full" role="img" aria-label="Income and expenses by month">
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const v = (maxValue / ticks) * i;
          const yy = y(v);
          return (
            <g key={i}>
              <line x1={left} x2={W - right} y1={yy} y2={yy} className="stroke-slate-100 dark:stroke-slate-800" />
              <text x={left - 8} y={yy + 4} textAnchor="end" className="fill-slate-500 text-[11px] font-medium">
                {format(v)}
              </text>
            </g>
          );
        })}

        {months.map((m, i) => {
          const cx = left + slot * i + slot / 2;
          const active = hover === i;
          return (
            <g key={m.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={left + slot * i} y={top} width={slot} height={plotH} className={active ? "fill-emerald-50/70 dark:fill-emerald-950/30" : "fill-transparent"} />
              <rect
                x={cx - barW - 2}
                y={y(m.income)}
                width={barW}
                height={Math.max(0, top + plotH - y(m.income))}
                rx={3}
                className="fill-[#1b7a34] dark:fill-emerald-500"
              />
              <rect
                x={cx + 2}
                y={y(m.expenses)}
                width={barW}
                height={Math.max(0, top + plotH - y(m.expenses))}
                rx={3}
                className="fill-[#a3e27a] dark:fill-lime-300/80"
              />
              <text x={cx} y={H - 8} textAnchor="middle" className="fill-slate-700 text-[12px] font-medium dark:fill-slate-300">
                {MONTHS[m.month - 1]}
              </text>
            </g>
          );
        })}
      </svg>

      {hovered && hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-[170px] -translate-x-1/2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95"
          style={{ left: `${((left + (W - left - right) / 12 * (hover + 0.5)) / W) * 100}%` }}
        >
          <p className="mb-1 font-bold text-slate-900 dark:text-white">{MONTHS[hovered.month - 1]}</p>
          <p className="flex justify-between gap-3">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="size-2 rounded-sm bg-[#1b7a34]" />Income
            </span>
            <span className="font-semibold">{formatExact(hovered.income)}</span>
          </p>
          <p className="flex justify-between gap-3">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="size-2 rounded-sm bg-[#a3e27a]" />Expenses
            </span>
            <span className="font-semibold">{formatExact(hovered.expenses)}</span>
          </p>
          <p className="mt-1 flex justify-between gap-3 border-t border-slate-100 pt-1 dark:border-slate-800">
            <span className="text-slate-500">Net</span>
            <span className={hovered.income - hovered.expenses >= 0 ? "font-bold text-emerald-700" : "font-bold text-rose-600"}>
              {formatExact(hovered.income - hovered.expenses)}
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
