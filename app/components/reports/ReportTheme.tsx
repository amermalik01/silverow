// app/components/reports/ReportTheme.tsx
//
// Shared look for report pages (based on the Stock Availability report):
// gradient hero header, light filter card, KPI tiles and empty / loading
// states.

"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";

export const reportCardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";
export const reportInputClass =
  "h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-black outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
export const reportLabelClass =
  "mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300";
export const reportPrimaryButton =
  "flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:opacity-60";
export const reportOutlineButton =
  "flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
export const reportHeroButton =
  "flex h-10 items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-3.5 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/20 disabled:opacity-60";
export const reportHeroSolidButton =
  "flex h-10 items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-semibold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-50 disabled:opacity-60";

/** Light filter card wrapper (title bar is <ReportFilterTitle/>). */
export const reportFilterCardClass =
  "space-y-4 rounded-2xl border border-slate-200/90 bg-gradient-to-b from-emerald-50/50 to-white p-5 text-slate-800 shadow-2xs dark:border-slate-800 dark:from-emerald-950/15 dark:to-[#11161D] dark:text-slate-200 print:hidden";

/* ------------------------------------------------------------------ */

type HeroProps = {
  title: string;
  subtitle?: string;
  icon?: string;
  /** Extra buttons on the right (export etc.). */
  actions?: ReactNode;
  /** Hide the "All Reports" button. */
  hideAllReports?: boolean;
};

export function ReportHero({
  title,
  subtitle,
  icon = "tabler:report-analytics",
  actions,
  hideAllReports = false,
}: HeroProps) {
  const params = useParams<{ slug?: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";

  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-700 px-6 py-5 text-white shadow-md print:hidden">
      <span className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/10" />
      <span className="pointer-events-none absolute -bottom-20 right-40 h-40 w-40 rounded-full bg-emerald-400/20" />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
            <Icon icon={icon} className="h-8 w-8 text-white" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl text-emerald-100">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-emerald-100">{subtitle}</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!hideAllReports && slug && (
            <Link href={`/${slug}/reports`} className={reportHeroButton}>
              <Icon icon="tabler:layout-grid" className="h-4.5 w-4.5" />
              All Reports
            </Link>
          )}
          {actions}
        </div>
      </div>
    </div>
  );
}

/** Title row at the top of a filter card. */
export function ReportFilterTitle({
  title = "Report Filters",
  right,
}: {
  title?: string;
  right?: ReactNode;
}) {
  return (
    <div className="-mx-5 -mt-5 mb-1 flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-emerald-100 bg-gradient-to-r from-emerald-50 to-teal-50/60 px-5 py-3 dark:border-emerald-900/50 dark:from-emerald-950/40 dark:to-teal-950/20">
      <h2 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white shadow-sm">
          <Icon icon="tabler:adjustments-horizontal" className="h-5 w-5" />
        </span>
        {title}
      </h2>
      {right}
    </div>
  );
}

export function ReportEmptyState({
  title = "Set your filters and generate the report.",
  hint,
}: {
  title?: string;
  hint?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-emerald-300 bg-[radial-gradient(circle_at_1px_1px,rgb(16_185_129/0.12)_1px,transparent_0)] bg-[length:18px_18px] px-4 py-14 text-center dark:border-emerald-800 print:hidden">
      <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-md">
        <Icon icon="tabler:report-analytics" className="h-7 w-7" />
      </span>
      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function ReportLoading({ label = "Generating report..." }: { label?: string }) {
  return (
    <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/50 text-sm text-emerald-700 dark:border-emerald-900/60 dark:from-emerald-950/30 dark:to-transparent">
      <Icon icon="svg-spinners:180-ring-with-bg" className="mb-2 h-7 w-7 text-emerald-600" />
      {label}
    </div>
  );
}
