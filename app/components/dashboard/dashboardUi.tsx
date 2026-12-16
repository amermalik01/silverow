// app/components/dashboard/dashboardUi.tsx
// Shared building blocks for the company dashboard and "My dashboard".

"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import { KPI_TONES, type KpiTone } from "@/app/components/shared/kpiTones";
import { cn } from "@/lib/utils";

export const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";

/** Shown in place of an amount while figures are hidden. */
const MASK = "*****";

/** Money formatters. With `masked`, amounts show as the currency symbol and "*****". */
export function makeMoney(currency: string, masked = false) {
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
  if (masked) {
    let symbol = "";
    try {
      symbol = whole.formatToParts(0).find((p) => p.type === "currency")?.value ?? "";
    } catch {
      symbol = "";
    }
    const hide = () => `${symbol}${MASK}`;
    return { whole: hide, exact: hide, compact: hide };
  }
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
          <h3 className="truncate text-[15px] font-bold tracking-tight text-black dark:text-white">{title}</h3>
          {subtitle && <p className="truncate text-[11px] text-black">{subtitle}</p>}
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
      <span className="inline-flex items-center rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-black dark:bg-slate-800">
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
          ? "bg-slate-100 text-black dark:bg-slate-800 dark:text-slate-300"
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

/**
 * Top KPI card used by every dashboard (company, parties, items, HR) so they
 * share one hierarchy: coloured gradient card, icon circle, label, big value,
 * and on the right either the change vs. the previous period or a small note.
 */
export function KpiCard({
  icon,
  label,
  value,
  sub,
  change,
  changeLabel = "vs. previous period",
  goodWhenUp,
  aside,
  href,
  onClick,
  title,
  loading,
  refreshing,
  tone = "emerald",
}: {
  icon: string;
  label: string;
  value: string;
  /** Small text right after the value, e.g. an amount next to a count. */
  sub?: string;
  /** Percentage change; omit to hide, null shows "New". */
  change?: number | null;
  changeLabel?: string;
  goodWhenUp?: boolean;
  /** Right-hand note when there is no change figure (e.g. "12 out of stock"). */
  aside?: { text: string; hint?: string; tone?: "neutral" | "warn" | "bad" | "good" };
  href?: string;
  onClick?: () => void;
  /** Tooltip, e.g. where the card leads. */
  title?: string;
  /** No figures yet: show a placeholder. */
  loading?: boolean;
  /** Figures shown are being refreshed. */
  refreshing?: boolean;
  /** Card colour: green, blue, purple or rose gradient. */
  tone?: KpiTone;
}) {
  const t = KPI_TONES[tone];
  const asideTone = {
    neutral: "bg-white/80 text-black ring-1 ring-slate-200 dark:bg-slate-900/60 dark:text-slate-300 dark:ring-slate-700",
    warn: "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
    bad: "bg-orange-50 text-orange-600 ring-1 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-900",
    good: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900",
  }[aside?.tone ?? "neutral"];
  const clickable = Boolean(href || onClick);

  const body = (
    <div className="flex items-center gap-3.5">
      <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-full transition-transform", t.icon, clickable && "group-hover:scale-105")}>
        <Icon icon={icon} className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-[13px] font-semibold", t.label)}>{label}</p>
        {loading ? (
          <div className="mt-1 h-7 w-28 animate-pulse rounded-md bg-white/70 dark:bg-slate-800" />
        ) : (
          <p
            className={cn(
              "truncate text-[22px] font-extrabold leading-tight tracking-tight text-black tabular-nums dark:text-white",
              refreshing && "animate-pulse opacity-60",
            )}
          >
            {value}
            {sub && <span className="ml-1.5 align-middle text-[11px] font-semibold text-black dark:text-slate-400">{sub}</span>}
          </p>
        )}
      </div>
      {!loading && change !== undefined ? (
        <div className="flex shrink-0 flex-col items-end gap-1">
          <ChangePill value={change} goodWhenUp={goodWhenUp} />
          <span className="text-[10px] text-black">{changeLabel}</span>
        </div>
      ) : !loading && aside ? (
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={cn("inline-flex items-center rounded-lg px-2 py-0.5 text-[12px] font-bold", asideTone)}>{aside.text}</span>
          {aside.hint && <span className="text-[10px] text-black">{aside.hint}</span>}
        </div>
      ) : null}
    </div>
  );

  const cls = cn(
    "group relative block w-full rounded-2xl border p-4 text-left shadow-2xs transition",
    t.card,
    clickable &&
      cn(
        "hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40",
        t.hover,
      ),
  );

  if (href) {
    return (
      <Link href={href} title={title} className={cls}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} title={title} className={cls}>
        {body}
      </button>
    );
  }
  return (
    <div title={title} className={cls}>
      {body}
    </div>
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
    rose: { box: "bg-white dark:bg-slate-900", icon: "bg-orange-50 text-orange-600 dark:bg-orange-950/40 dark:text-orange-300" },
    sky: { box: "bg-white dark:bg-slate-900", icon: "bg-sky-50 text-sky-600 dark:bg-sky-950/40 dark:text-sky-300" },
    violet: { box: "bg-white dark:bg-slate-900", icon: "bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-300" },
  }[tone];

  const body = (
    <>
      <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-full", tones.icon)}>
        <Icon icon={icon} className="size-5.5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[12px] font-semibold text-black dark:text-slate-300">{label}</p>
        <p className="text-xl font-extrabold leading-tight text-black dark:text-white">{value ?? "—"}</p>
        {hint && <p className="truncate text-[10px] text-black">{hint}</p>}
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
