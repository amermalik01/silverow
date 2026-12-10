// app/components/reports/ReportKit.tsx
//
// Building blocks for report pages in the "Stock Availability" style:
// hero banner with Export menu, filter card (More / Fewer filters), lookup
// fields, segmented toggles, switches, KPI tiles, collapsible group cards,
// loading / empty states and the green Grand Total panel.

"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import { format } from "date-fns";

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

export const rkCard =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";
export const rkInput =
  "h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-black outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
export const rkLabel = "mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300";
export const rkTh = "whitespace-nowrap px-3 py-2.5";
export const rkHeadRow = "bg-emerald-800 text-[11px] font-semibold text-emerald-50 dark:bg-emerald-900";
export const rkHeadStrong = "bg-emerald-950/40 text-white";
export const rkBody =
  "divide-y divide-emerald-100/70 text-slate-700 dark:divide-emerald-900/30 dark:text-slate-300";
export const rkRow =
  "even:bg-emerald-50/30 hover:bg-emerald-50/70 dark:even:bg-emerald-950/10 dark:hover:bg-emerald-950/30";
export const rkStrongCell =
  "bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400";
export const rkFootRow =
  "border-t-2 border-emerald-300 bg-emerald-50 text-xs font-bold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100";
export const rkFootStrong = "bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white";

const outlineButton =
  "flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
const heroButton =
  "flex h-10 items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-3.5 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/20";
const primaryButton =
  "flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:opacity-60";

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

export const fmtDate = (date: Date | string | null | undefined) => {
  if (!date) return "—";
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? "—" : format(d, "dd/MM/yyyy");
};

/** 1,234.56 — negatives in brackets; `dash` shows "–" for zero. */
export const fmtMoney = (val: number | string | null | undefined, opts: { dash?: boolean } = {}) => {
  const num = Number(val || 0);
  if (num === 0 && opts.dash) return "–";
  const s = Math.abs(num).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return num < 0 ? `(${s})` : s;
};

export const fmtQty = (val: number | string | null | undefined, decimals = 0) =>
  Number(val || 0).toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

export const docLabel = (value?: string | null) =>
  value
    ? value
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, (s) => s.toUpperCase())
    : "—";

/** Company name for report headers. */
export function useCompanyName(): string {
  const [name, setName] = useState("");
  useEffect(() => {
    fetch("/api/setup/general/company/branding", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { name?: string } | null) => {
        if (data?.name) setName(data.name);
      })
      .catch(() => {});
  }, []);
  return name;
}

/* ------------------------------------------------------------------ */
/* Hero                                                                */
/* ------------------------------------------------------------------ */

export function ReportHeroBar({
  slug,
  icon,
  title,
  subtitle,
  canExport,
  onExcel,
  onCsv,
}: {
  slug: string;
  icon: string;
  title: string;
  subtitle: string;
  canExport: boolean;
  onExcel: () => void;
  onCsv?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const item =
    "flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-700 px-6 py-5 text-white shadow-md print:hidden">
      <span className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/10" />
      <span className="pointer-events-none absolute right-40 -bottom-20 h-40 w-40 rounded-full bg-emerald-400/20" />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
            <Icon icon={icon} className="h-8 w-8 text-white" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl text-emerald-100">{title}</h1>
            <p className="mt-0.5 text-sm text-emerald-100">{subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link href={`/${slug}/reports`} className={heroButton}>
            <Icon icon="tabler:layout-grid" className="h-4.5 w-4.5" />
            All Reports
          </Link>
          <div className="relative">
            <button
              type="button"
              disabled={!canExport}
              onClick={() => setOpen((v) => !v)}
              className="flex h-10 items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-semibold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-50 disabled:opacity-50"
            >
              <Icon icon="tabler:download" className="h-4.5 w-4.5" />
              Export
              <Icon icon="tabler:chevron-down" className="h-4 w-4" />
            </button>
            {open && (
              <>
                <button
                  type="button"
                  aria-label="Close menu"
                  className="fixed inset-0 z-10 cursor-default"
                  onClick={() => setOpen(false)}
                />
                <div className="absolute right-0 z-20 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <button
                    type="button"
                    className={item}
                    onClick={() => {
                      setOpen(false);
                      onExcel();
                    }}
                  >
                    <Icon icon="tabler:file-spreadsheet" className="h-4.5 w-4.5 text-emerald-600" />
                    Excel (.xlsx)
                  </button>
                  {onCsv && (
                    <button
                      type="button"
                      className={item}
                      onClick={() => {
                        setOpen(false);
                        onCsv();
                      }}
                    >
                      <Icon icon="tabler:file-type-csv" className="h-4.5 w-4.5 text-emerald-600" />
                      CSV (.csv)
                    </button>
                  )}
                  <button
                    type="button"
                    className={item}
                    onClick={() => {
                      setOpen(false);
                      window.setTimeout(() => window.print(), 50);
                    }}
                  >
                    <Icon icon="tabler:printer" className="h-4.5 w-4.5 text-emerald-600" />
                    Print / PDF
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

export function FilterCard({
  children,
  more,
  showMore,
  onToggleMore,
  validationError,
  loading,
  onClear,
  onGenerate,
}: {
  /** Always-visible fields. */
  children: ReactNode;
  /** Fields under "More filters". */
  more?: ReactNode;
  showMore: boolean;
  onToggleMore: () => void;
  validationError?: string | null;
  loading: boolean;
  onClear: () => void;
  onGenerate: () => void;
}) {
  return (
    <section className={`${rkCard} overflow-hidden print:hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 to-teal-50/60 px-5 py-3 dark:border-emerald-900/40 dark:from-emerald-950/30 dark:to-teal-950/20">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white shadow-sm">
            <Icon icon="tabler:adjustments-horizontal" className="h-5 w-5" />
          </span>
          Report Filters
        </h2>
        {more && (
          <button
            type="button"
            onClick={onToggleMore}
            className="flex items-center gap-1 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
          >
            {showMore ? "Fewer filters" : "More filters"}
            <Icon icon={showMore ? "tabler:chevron-up" : "tabler:chevron-down"} className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="bg-gradient-to-b from-emerald-50/40 to-white p-5 dark:from-emerald-950/10 dark:to-transparent">
        {validationError && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400">
            <Icon icon="tabler:alert-circle" className="h-4 w-4 shrink-0" />
            {validationError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
          {children}
          {showMore && more}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-emerald-100 pt-4 dark:border-emerald-900/40">
          <button type="button" onClick={onClear} className={outlineButton}>
            <Icon icon="tabler:rotate" className="h-4.5 w-4.5" />
            Clear Filters
          </button>
          <button type="button" onClick={onGenerate} disabled={loading} className={primaryButton}>
            <Icon icon={loading ? "svg-spinners:180-ring-with-bg" : "tabler:report-search"} className="h-4.5 w-4.5" />
            {loading ? "Generating..." : "Generate Report"}
          </button>
        </div>
      </div>
    </section>
  );
}

export function Field({ label, required, children, wide }: { label: string; required?: boolean; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <label className={rkLabel}>
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
    </div>
  );
}

/** Picker field that opens a lookup modal. */
export function LookupField({
  value,
  placeholder,
  count,
  onOpen,
  onClear,
}: {
  value: string;
  placeholder: string;
  count: number;
  onOpen: () => void;
  onClear: () => void;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onOpen}
        className={`${rkInput} flex items-center gap-2 pr-16 text-left`}
        title={value || placeholder}
      >
        <span className={`truncate ${value ? "" : "text-slate-400"}`}>{value || placeholder}</span>
      </button>
      <div className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {count > 0 && (
          <span className="rounded-full bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">{count}</span>
        )}
        <Icon icon="tabler:external-link" className="h-4 w-4 text-slate-400" />
      </div>
      {count > 0 && (
        <button
          type="button"
          onClick={onClear}
          className="absolute right-12 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-red-600"
          title="Clear selection"
        >
          <Icon icon="tabler:x" className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** Two or three options in one pill (e.g. Summary / Detailed). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      className="grid h-9 rounded-lg border border-emerald-200 bg-emerald-50/70 p-0.5 dark:border-emerald-900 dark:bg-emerald-950/30"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`truncate rounded-md px-1 text-sm font-semibold transition-colors ${
            value === o.value
              ? "bg-emerald-700 text-white shadow-sm"
              : "text-emerald-800 hover:bg-white dark:text-emerald-300 dark:hover:bg-emerald-950/50"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Results                                                              */
/* ------------------------------------------------------------------ */

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400 print:hidden">
      <Icon icon="tabler:alert-circle" className="h-5 w-5 shrink-0" />
      {message}
    </div>
  );
}

const KPI_TONES = {
  emerald: {
    tile: "from-emerald-50 to-white border-emerald-200 dark:from-emerald-950/40 dark:border-emerald-900/60",
    icon: "bg-emerald-700 text-white",
    value: "text-emerald-900 dark:text-emerald-200",
  },
  teal: {
    tile: "from-teal-50 to-white border-teal-200 dark:from-teal-950/30 dark:border-teal-900/60",
    icon: "bg-teal-600 text-white",
    value: "text-teal-800 dark:text-teal-300",
  },
  amber: {
    tile: "from-amber-50 to-white border-amber-200 dark:from-amber-950/30 dark:border-amber-900/60",
    icon: "bg-amber-500 text-white",
    value: "text-amber-800 dark:text-amber-300",
  },
  lime: {
    tile: "from-lime-50 to-white border-lime-200 dark:from-lime-950/30 dark:border-lime-900/60",
    icon: "bg-lime-600 text-white",
    value: "text-lime-800 dark:text-lime-300",
  },
  rose: {
    tile: "from-rose-50 to-white border-rose-200 dark:from-rose-950/30 dark:border-rose-900/60",
    icon: "bg-rose-500 text-white",
    value: "text-rose-700 dark:text-rose-300",
  },
} as const;

export type KpiTone = keyof typeof KPI_TONES;

export function KpiTiles({ items }: { items: { label: string; value: string; icon: string; tone: KpiTone }[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((k) => {
        const t = KPI_TONES[k.tone];
        return (
          <div
            key={k.label}
            className={`relative flex items-center gap-4 overflow-hidden rounded-2xl border bg-gradient-to-br p-5 shadow-2xs dark:to-[#11161D] ${t.tile}`}
          >
            <span className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-white/60 dark:bg-white/5" />
            <div className={`relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-sm ${t.icon}`}>
              <Icon icon={k.icon} className="h-7 w-7" />
            </div>
            <div className="relative min-w-0">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{k.label}</p>
              <p className={`truncate text-2xl font-bold tabular-nums ${t.value}`}>{k.value}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ReportLoading({ text }: { text: string }) {
  return (
    <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/50 text-sm text-emerald-700 dark:border-emerald-900/50 dark:from-emerald-950/20 dark:to-transparent dark:text-emerald-400">
      <Icon icon="svg-spinners:180-ring-with-bg" className="mb-2 h-7 w-7 text-emerald-600" />
      {text}
    </div>
  );
}

export function ReportEmpty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-emerald-300 bg-[radial-gradient(circle_at_1px_1px,rgb(16_185_129/0.12)_1px,transparent_0)] bg-[length:18px_18px] px-4 py-14 text-center dark:border-emerald-800 print:hidden">
      <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-md">
        <Icon icon="tabler:report-analytics" className="h-7 w-7" />
      </span>
      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

export type Chip = { text: string; tone?: "solid" | "teal" | "amber" | "rose" | "plain" };

const CHIP_TONES: Record<NonNullable<Chip["tone"]>, string> = {
  solid: "bg-emerald-700 text-white shadow-sm",
  teal: "border border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-300",
  amber: "border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400",
  rose: "border border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300",
  plain: "border border-emerald-200 bg-white text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
};

/** Card with a gradient header; collapsible when `onToggle` is given. */
export function GroupCard({
  icon,
  title,
  subtitle,
  chips = [],
  collapsed,
  onToggle,
  children,
}: {
  icon: string;
  title: ReactNode;
  subtitle?: ReactNode;
  chips?: Chip[];
  collapsed?: boolean;
  onToggle?: () => void;
  children: ReactNode;
}) {
  const head = (
    <>
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
          <Icon icon={icon} className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold text-slate-950 dark:text-white">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {chips.map((c) => (
          <span key={c.text} className={`rounded-lg px-2.5 py-1 font-semibold ${CHIP_TONES[c.tone ?? "plain"]}`}>
            {c.text}
          </span>
        ))}
        {onToggle && (
          <Icon
            icon="tabler:chevron-down"
            className={`h-4 w-4 text-slate-400 transition-transform print:hidden ${collapsed ? "-rotate-90" : ""}`}
          />
        )}
      </div>
    </>
  );
  const headClass =
    "flex w-full flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 via-emerald-50/50 to-teal-50/40 px-5 py-3.5 text-left dark:border-emerald-900/40 dark:from-emerald-950/30 dark:via-emerald-950/10 dark:to-teal-950/20";

  return (
    <section className={`${rkCard} overflow-hidden break-inside-avoid`}>
      {onToggle ? (
        <button type="button" onClick={onToggle} className={headClass}>
          {head}
        </button>
      ) : (
        <div className={headClass}>{head}</div>
      )}
      {!collapsed && <div className="overflow-x-auto">{children}</div>}
    </section>
  );
}

export function GrandTotalPanel({
  title,
  items,
  note,
}: {
  title: string;
  items: { label: string; value: string; tone?: string }[];
  note?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-700 p-5 text-white shadow-md">
      <span className="pointer-events-none absolute -right-12 -bottom-16 h-48 w-48 rounded-full bg-white/10" />
      <h3 className="relative mb-3 flex items-center gap-2 text-base font-bold text-white">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25">
          <Icon icon="tabler:sum" className="h-5 w-5" />
        </span>
        {title}
      </h3>
      <div
        className={`relative grid grid-cols-1 gap-3 sm:grid-cols-2 ${
          items.length === 3 || items.length === 6 ? "lg:grid-cols-3" : items.length >= 4 ? "lg:grid-cols-4" : ""
        }`}
      >
        {items.map((t) => (
          <div key={t.label} className="rounded-xl bg-white/10 px-4 py-3 ring-1 ring-white/20 backdrop-blur-sm">
            <p className="text-xs font-medium text-emerald-100">{t.label}</p>
            <p className={`text-xl font-bold tabular-nums ${t.tone ?? "text-white"}`}>{t.value}</p>
          </div>
        ))}
      </div>
      {note && <div className="relative mt-3 text-sm text-emerald-100">{note}</div>}
    </section>
  );
}
