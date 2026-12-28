// app/components/hr/payroll/payrollUi.tsx
//
// Shared look of the Payroll pages, the same as the employee record: the record header card,
// the Items-style tab headings, the Prospects-look cards and fields (employeeFormKit), status
// chips and money formatting.

"use client";

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { formatMoney } from "@/lib/hr/expense-policy";
import type { PayRunStatus } from "@/types/hr/payroll";

export { fetchData, sendJson } from "@/app/components/hr/leaves/leaveUi";
export {
  FormField,
  Section,
  SelectField,
  SwitchPill,
  cardClass,
  fieldRowClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/app/components/hr/employees/tabs/employeeFormKit";
export {
  lookCardClass,
  lookCardHeaderClass,
  lookCardIconClass,
  lookCardTitleClass,
  lookPageButtonClass,
  lookSelectClass,
} from "@/app/components/hr/employees/employeeLook";

export const PAYROLL_API = "/api/hr/payroll";

export const money = (amount: number | null | undefined, currency = "GBP") =>
  amount === null || amount === undefined ? "—" : formatMoney(amount, currency);

export const shortDate = (value: string | null | undefined) => (value ? format(parseISO(value), "dd MMM yyyy") : "—");

export const periodText = (start: string, end: string) => `${format(parseISO(start), "d MMM")} – ${format(parseISO(end), "d MMM yyyy")}`;

/* ---------------- Status ---------------- */

export const RUN_STATUS: Record<PayRunStatus, { label: string; className: string; dot: string; icon: string }> = {
  draft: {
    label: "Draft",
    className: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
    dot: "bg-amber-500",
    icon: "tabler:pencil",
  },
  approved: {
    label: "Approved",
    className: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300",
    dot: "bg-sky-500",
    icon: "tabler:circle-check",
  },
  paid: {
    label: "Paid",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
    dot: "bg-emerald-500",
    icon: "tabler:cash",
  },
};

export function RunStatusChip({ status }: { status: PayRunStatus }) {
  const s = RUN_STATUS[status] ?? RUN_STATUS.draft;
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${s.className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

export const frequencyLabel = (f: string) => (f === "weekly" ? "Weekly" : "Monthly");

export const PENSION_LABEL: Record<string, string> = {
  none: "No pension",
  relief_at_source: "Relief at source",
  net_pay: "Net pay arrangement",
  salary_sacrifice: "Salary sacrifice",
};

/* ---------------- Record header (like the employee record) ---------------- */

export function RecordHeader({
  icon,
  title,
  subtitle,
  chip,
  actions,
  tiles,
}: {
  icon: string;
  title: string;
  subtitle?: ReactNode;
  chip?: ReactNode;
  actions?: ReactNode;
  tiles?: { icon: string; label: string; value: string; sub?: string }[];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#11161D]">
      <div className="flex flex-col gap-4 px-5 py-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
            <Icon icon={icon} className="text-3xl" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold text-slate-950 dark:text-white">{title}</h1>
            {subtitle && <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">{subtitle}</div>}
          </div>
          {chip}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 xl:justify-end">{actions}</div>}
      </div>
      {tiles && tiles.length > 0 && (
        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 px-5 py-3 sm:grid-cols-2 xl:grid-cols-4 dark:border-slate-800">
          {tiles.map((t) => (
            <div
              key={t.label}
              className="flex items-center gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-2.5 dark:border-emerald-900/60 dark:bg-emerald-950/20"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600/15 dark:bg-emerald-500/20">
                <Icon icon={t.icon} className="text-xl text-emerald-800 dark:text-emerald-400" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-black dark:text-slate-400">{t.label}</p>
                <p className="truncate text-sm font-bold text-black dark:text-slate-100">{t.value}</p>
                {t.sub && <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{t.sub}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Header buttons (same as the employee record header). */
export const solidButton =
  "flex h-9 items-center gap-2 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60";
export const outlineButton =
  "flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";

/* ---------------- Tabs (same as the Items / employee form) ---------------- */

export function RecordTabs<T extends string>({
  tabs,
  active,
  onChange,
  children,
  errorTabs = [],
}: {
  tabs: { id: T; label: string; icon: string; count?: number }[];
  active: T;
  onChange: (id: T) => void;
  children: ReactNode;
  errorTabs?: T[];
}) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-px dark:border-slate-800">
        {tabs.map((tab) => {
          const on = active === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-medium transition-all ${
                on
                  ? "border-emerald-600 font-semibold text-emerald-600"
                  : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              <Icon icon={tab.icon} className={`h-4 w-4 ${on ? "text-emerald-600" : "text-slate-400"}`} />
              {tab.label}
              {tab.count !== undefined && tab.count > 0 && (
                <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{tab.count}</span>
              )}
              {errorTabs.includes(tab.id) && <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />}
            </button>
          );
        })}
      </div>
      <div className="min-h-[300px] py-2 pt-6">{children}</div>
    </div>
  );
}

/* ---------------- Small bits ---------------- */

/** Label / value row inside a Section (read-only figures). */
export function FigureRow({ label, value, strong, hint }: { label: string; value: ReactNode; strong?: boolean; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 py-1.5 last:border-0 dark:border-slate-800" title={hint}>
      <span className="text-sm text-slate-800 dark:text-slate-300">{label}</span>
      <span className={`tabular-nums text-sm ${strong ? "font-bold text-slate-950 dark:text-white" : "text-slate-800 dark:text-slate-200"}`}>
        {value}
      </span>
    </div>
  );
}

export function PageTitle({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">{title}</h1>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
      <Icon icon="tabler:alert-triangle" className="shrink-0 text-lg" />
      {message}
    </div>
  );
}

export function WarningList({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      {warnings.map((w) => (
        <li key={w} className="flex items-start gap-1.5">
          <Icon icon="tabler:alert-circle" className="mt-0.5 shrink-0" />
          {w}
        </li>
      ))}
    </ul>
  );
}

/** Text of a failed JSON request. */
export const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);
