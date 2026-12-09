// app/components/dashboard/dashboardUi.tsx
// Shared building blocks for the company dashboard and "My dashboard".

"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";

export const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";

export function makeMoney(currency: string) {
  const whole = new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0 });
  const exact = new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: 2 });
  const compact = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const safe = (fmt: Intl.NumberFormat) => (n: number) => {
    try {
      return fmt.format(n);
    } catch {
      return n.toLocaleString();
    }
  };
  return { whole: safe(whole), exact: safe(exact), compact: safe(compact) };
}

export type Money = ReturnType<typeof makeMoney>;

export function CardTitle({
  icon,
  title,
  subtitle,
  right,
}: {
  icon: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <Icon icon={icon} className="size-6 shrink-0 text-emerald-700 dark:text-emerald-400" />
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">{title}</h3>
          {subtitle && <p className="truncate text-[11px] text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

/** "+12.6%" pill. `goodWhenUp=false` for costs (a rise is shown in red). */
export function ChangePill({ value, goodWhenUp = true }: { value: number | null | undefined; goodWhenUp?: boolean }) {
  if (value === null || value === undefined) {
    return (
      <span className="inline-flex items-center rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800">
        New
      </span>
    );
  }

  const up = value > 0;
  const flat = value === 0;
  const good = flat ? null : up === goodWhenUp;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg px-2 py-0.5 text-[12px] font-bold",
        good === null
          ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
          : good
            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
            : "bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-300",
      )}
    >
      <Icon icon={flat ? "tabler:minus" : up ? "tabler:arrow-up" : "tabler:arrow-down"} className="size-3.5" />
      {up ? "+" : ""}
      {value.toFixed(1)}%
    </span>
  );
}

export function KpiCard({
  icon,
  label,
  value,
  change,
  goodWhenUp,
  href,
  loading,
}: {
  icon: string;
  label: string;
  value: string;
  change?: number | null;
  goodWhenUp?: boolean;
  href?: string;
  loading?: boolean;
}) {
  const body = (
    <div className="flex items-center gap-3.5">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900">
        <Icon icon={icon} className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold text-slate-700 dark:text-slate-300">{label}</p>
        {loading ? (
          <div className="mt-1 h-7 w-28 animate-pulse rounded-md bg-slate-100 dark:bg-slate-800" />
        ) : (
          <p className="truncate text-[22px] font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white">
            {value}
          </p>
        )}
      </div>
      {change !== undefined && !loading && (
        <div className="flex shrink-0 flex-col items-end gap-1">
          <ChangePill value={change} goodWhenUp={goodWhenUp} />
          <span className="text-[10px] text-slate-400">vs. previous period</span>
        </div>
      )}
    </div>
  );

  const cls = cn(cardClass, "block p-4 transition", href && "hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-sm");

  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Small tile with an icon and a number (Operations overview, My dashboard). */
export function StatTile({
  icon,
  label,
  value,
  tone = "emerald",
  href,
  hint,
}: {
  icon: string;
  label: string;
  value: number | string | null;
  tone?: "emerald" | "amber" | "rose" | "sky" | "violet";
  href?: string;
  hint?: string;
}) {
  const tones = {
    emerald: { box: "bg-white dark:bg-slate-900", icon: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" },
    amber: { box: "bg-amber-50/70 dark:bg-amber-950/20", icon: "bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-300" },
    rose: { box: "bg-white dark:bg-slate-900", icon: "bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-300" },
    sky: { box: "bg-white dark:bg-slate-900", icon: "bg-sky-50 text-sky-600 dark:bg-sky-950/40 dark:text-sky-300" },
    violet: { box: "bg-white dark:bg-slate-900", icon: "bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-300" },
  }[tone];

  const body = (
    <>
      <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-full", tones.icon)}>
        <Icon icon={icon} className="size-5.5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[12px] font-semibold text-slate-700 dark:text-slate-300">{label}</p>
        <p className="text-xl font-extrabold leading-tight text-slate-900 dark:text-white">{value ?? "—"}</p>
        {hint && <p className="truncate text-[10px] text-slate-400">{hint}</p>}
      </div>
    </>
  );

  const cls = cn(
    "flex items-center gap-3 rounded-xl border border-slate-200/90 p-3.5 transition dark:border-slate-800",
    tones.box,
    href && "hover:border-emerald-300 hover:shadow-sm",
  );

  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
