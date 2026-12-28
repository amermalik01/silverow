// app/components/shared/MonthSwitcher.tsx
// "‹ Dec 2026 ›": steps through months.

import { Icon } from "@iconify/react";
import { addMonths, format, parseISO } from "date-fns";

import { cn } from "@/lib/utils";

export function MonthSwitcher({
  month,
  max,
  onChange,
  className,
}: {
  /** yyyy-MM */
  month: string;
  /** Latest month that can be opened; leave out for no limit. */
  max?: string;
  onChange: (month: string) => void;
  className?: string;
}) {
  const first = parseISO(`${month}-01`);
  const step = (by: number) => onChange(format(addMonths(first, by), "yyyy-MM"));
  const button =
    "flex h-full w-8 shrink-0 items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-30 dark:hover:bg-slate-800";

  return (
    <div
      className={cn(
        "inline-flex h-9 items-center overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900",
        className,
      )}
    >
      <button type="button" aria-label="Previous month" onClick={() => step(-1)} className={button}>
        <Icon icon="tabler:chevron-left" />
      </button>
      <span className="flex min-w-[84px] flex-1 items-center justify-center gap-1.5 px-1 text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">
        <Icon icon="tabler:calendar-month" className="text-emerald-700 dark:text-emerald-400" />
        {format(first, "MMM yyyy")}
      </span>
      <button
        type="button"
        aria-label="Next month"
        disabled={max !== undefined && month >= max}
        onClick={() => step(1)}
        className={button}
      >
        <Icon icon="tabler:chevron-right" />
      </button>
    </div>
  );
}
