// app/components/shared/kpiTones.ts
// Colour sets for the four top KPI cards on dashboards, matching the summary
// tiles on the journal form: green → blue → purple → rose.

export type KpiTone = "emerald" | "sky" | "violet" | "rose";

export const KPI_TONE_ORDER: KpiTone[] = ["emerald", "sky", "violet", "rose"];

export const KPI_TONES: Record<
  KpiTone,
  { card: string; hover: string; icon: string; label: string; arrow: string }
> = {
  emerald: {
    card: "border-emerald-200/80 bg-gradient-to-br from-emerald-50 to-white dark:border-emerald-900/60 dark:from-emerald-950/40 dark:to-[#11161D]",
    hover: "hover:border-emerald-300 dark:hover:border-emerald-700",
    icon: "bg-emerald-100/80 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:ring-emerald-800",
    label: "text-emerald-800 dark:text-emerald-300",
    arrow: "text-emerald-700 dark:text-emerald-400",
  },
  sky: {
    card: "border-sky-200/80 bg-gradient-to-br from-sky-50 to-white dark:border-sky-900/60 dark:from-sky-950/40 dark:to-[#11161D]",
    hover: "hover:border-sky-300 dark:hover:border-sky-700",
    icon: "bg-sky-100/80 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-900/40 dark:text-sky-300 dark:ring-sky-800",
    label: "text-sky-800 dark:text-sky-300",
    arrow: "text-sky-700 dark:text-sky-400",
  },
  violet: {
    card: "border-violet-200/80 bg-gradient-to-br from-violet-50 to-white dark:border-violet-900/60 dark:from-violet-950/40 dark:to-[#11161D]",
    hover: "hover:border-violet-300 dark:hover:border-violet-700",
    icon: "bg-violet-100/80 text-violet-700 ring-1 ring-violet-200 dark:bg-violet-900/40 dark:text-violet-300 dark:ring-violet-800",
    label: "text-violet-800 dark:text-violet-300",
    arrow: "text-violet-700 dark:text-violet-400",
  },
  rose: {
    card: "border-rose-200/80 bg-gradient-to-br from-rose-50 to-white dark:border-rose-900/60 dark:from-rose-950/40 dark:to-[#11161D]",
    hover: "hover:border-rose-300 dark:hover:border-rose-700",
    icon: "bg-rose-100/80 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-900/40 dark:text-rose-300 dark:ring-rose-800",
    label: "text-rose-800 dark:text-rose-300",
    arrow: "text-rose-700 dark:text-rose-400",
  },
};
