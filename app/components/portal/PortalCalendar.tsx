// app/components/portal/PortalCalendar.tsx
// The month calendar of the Employee Portal: a title with arrows, and soft tiles with today filled in.

"use client";

import { Icon } from "@iconify/react";
import { addMonths, format, getDaysInMonth, parseISO } from "date-fns";

import { WEEKDAYS, isoWeekday } from "@/lib/hr/leave-days";
import { cn } from "@/lib/utils";

export type CalendarTone = "green" | "amber" | "orange" | "teal" | "rose" | "violet" | "grey" | "faint";

/* Static class names so Tailwind keeps them in the build. */
const TONES: Record<CalendarTone, string> = {
  green: "bg-emerald-100/80 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200",
  amber: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
  orange: "bg-orange-100 text-orange-900 dark:bg-orange-900/40 dark:text-orange-200",
  teal: "bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-200",
  rose: "bg-rose-100 text-rose-900 dark:bg-rose-900/40 dark:text-rose-200",
  violet: "bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-200",
  grey: "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-200",
  faint: "bg-slate-50 text-slate-500 dark:bg-slate-900 dark:text-slate-500",
};

export interface CalendarDay {
  tone: CalendarTone;
  icon?: string;
  /** Tooltip. */
  title?: string;
  /** Small dot in the corner, with what it means. */
  dot?: string;
  onClick?: () => void;
}

export function CalendarHeader({ month, max, onChange }: { month: string; max?: string; onChange: (month: string) => void }) {
  const first = parseISO(`${month}-01`);
  const step = (by: number) => onChange(format(addMonths(first, by), "yyyy-MM"));
  const arrow =
    "flex h-9 w-9 items-center justify-center rounded-lg text-xl text-slate-900 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-100 dark:hover:bg-slate-800";

  return (
    <div className="mb-3 flex items-center justify-center gap-3">
      <button type="button" aria-label="Previous month" onClick={() => step(-1)} className={arrow}>
        <Icon icon="tabler:chevron-left" />
      </button>
      <span className="min-w-[96px] text-center text-base font-bold text-slate-900 dark:text-slate-100">{format(first, "MMM yyyy")}</span>
      <button
        type="button"
        aria-label="Next month"
        disabled={max !== undefined && month >= max}
        onClick={() => step(1)}
        className={arrow}
      >
        <Icon icon="tabler:chevron-right" />
      </button>
    </div>
  );
}

export function CalendarDays({
  month,
  today,
  describe,
}: {
  /** yyyy-MM */
  month: string;
  today: string;
  describe: (date: string) => CalendarDay;
}) {
  return (
    <div className="grid grid-cols-7 gap-1.5 text-center">
      {WEEKDAYS.map((d) => (
        <div key={d.value} className="pb-1 text-xs font-medium text-slate-700 dark:text-slate-300">
          {d.short}
        </div>
      ))}
      {Array.from({ length: isoWeekday(`${month}-01`) - 1 }, (_, i) => (
        <div key={`gap-${i}`} />
      ))}
      {Array.from({ length: getDaysInMonth(parseISO(`${month}-01`)) }, (_, i) => {
        const date = `${month}-${String(i + 1).padStart(2, "0")}`;
        const day = describe(date);
        const isToday = date === today;
        const className = cn(
          "relative flex h-9 w-full items-center justify-center gap-0.5 rounded-lg text-sm font-semibold tabular-nums",
          isToday ? "bg-emerald-800 text-white dark:bg-emerald-600" : TONES[day.tone],
        );
        const content = (
          <>
            {i + 1}
            {day.icon && <Icon icon={day.icon} className={cn("shrink-0 text-[13px]", !isToday && "opacity-80")} />}
            {day.dot && <span title={day.dot} className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900" />}
          </>
        );

        return day.onClick ? (
          <button
            key={date}
            type="button"
            title={day.title}
            aria-current={isToday ? "date" : undefined}
            onClick={day.onClick}
            className={cn(className, "transition hover:ring-2 hover:ring-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600")}
          >
            {content}
          </button>
        ) : (
          <div key={date} title={day.title} aria-current={isToday ? "date" : undefined} className={className}>
            {content}
          </div>
        );
      })}
    </div>
  );
}

/** What the coloured tiles mean. */
export function CalendarLegend({ items }: { items: { label: string; tone: CalendarTone; icon?: string }[] }) {
  if (items.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1">
          <span className={cn("flex h-4 w-4 items-center justify-center rounded text-[10px]", TONES[item.tone])}>
            {item.icon && <Icon icon={item.icon} />}
          </span>
          {item.label}
        </span>
      ))}
    </div>
  );
}
