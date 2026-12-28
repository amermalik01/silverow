// app/components/expenses/YearStepper.tsx

"use client";

import { Icon } from "@iconify/react";

const YEARS_BACK = 5;

export default function YearStepper({ year, onChange }: { year: number; onChange: (year: number) => void }) {
  const thisYear = new Date().getFullYear();
  const button =
    "flex h-full w-9 items-center justify-center text-slate-500 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800";

  return (
    <div className="inline-flex h-10 items-center overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
      <button type="button" aria-label="Previous year" disabled={year <= thisYear - YEARS_BACK} onClick={() => onChange(year - 1)} className={button}>
        <Icon icon="tabler:chevron-left" />
      </button>
      <span className="px-3 text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">{year}</span>
      <button type="button" aria-label="Next year" disabled={year >= thisYear} onClick={() => onChange(year + 1)} className={button}>
        <Icon icon="tabler:chevron-right" />
      </button>
    </div>
  );
}
