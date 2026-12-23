// app/components/shared/modals/AllocationKpiTile.tsx
//
// Summary tile for the stock allocation / de-allocation modals. Same colour sets as the
// dashboard KPI cards (Items dashboard): green → blue → purple → orange gradients with a
// round icon, in a size that fits a modal.

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";

import { KPI_TONES, type KpiTone } from "@/app/components/shared/kpiTones";

type Status = "good" | "warn" | "bad";

const STATUS_TEXT: Record<Status, string> = {
  good: "text-emerald-700 dark:text-emerald-300",
  warn: "text-amber-700 dark:text-amber-300",
  bad: "text-rose-600 dark:text-rose-400",
};

export default function AllocationKpiTile({
  tone,
  icon,
  label,
  value,
  unit,
  hint,
  title,
  status,
  compactValue = false,
}: {
  tone: KpiTone;
  icon: string;
  label: string;
  value: ReactNode;
  /** Small text after the value (unit of measure). */
  unit?: string;
  /** Small line under the value. */
  hint?: ReactNode;
  title?: string;
  /** Colours the value (fully allocated, still open, over). */
  status?: Status;
  /** Text values (item, warehouse): smaller, truncated. */
  compactValue?: boolean;
}) {
  const t = KPI_TONES[tone];

  return (
    <div title={title} className={`flex items-center gap-3 rounded-xl border p-3 shadow-2xs ${t.card}`}>
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${t.icon}`}>
        <Icon icon={icon} className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-xs font-semibold ${t.label}`}>{label}</p>
        <p
          className={`truncate font-extrabold leading-tight tracking-tight tabular-nums ${
            compactValue ? "text-sm" : "text-lg"
          } ${status ? STATUS_TEXT[status] : "text-black dark:text-white"}`}
        >
          {value}
          {unit && <span className="ml-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">{unit}</span>}
        </p>
        {hint && <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
    </div>
  );
}
