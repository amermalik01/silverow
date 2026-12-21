// app/components/fixed-assets/faUi.tsx
// Shared look and helpers for the Fixed Assets screens (same style as the Prospect module).

"use client";

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";

import type { FaAssetStatus } from "@/types/fixed-asset";
import { FA_STATUS_LABELS } from "@/types/fixed-asset";

export const FA_BASE = "fixed-assets";

export const inputClass =
  "h-8 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:cursor-default disabled:border-slate-200 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

export const labelClass = "mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300";

export const btnPrimary =
  "flex h-9 items-center gap-2 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-60";

export const btnSecondary =
  "flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

export const cardClass = "rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900";

/** Card with the prospect-style header strip. */
export function SectionCard({
  icon,
  title,
  right,
  children,
  className = "",
  bodyClassName = "p-5",
}: {
  icon: string;
  title: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`${cardClass} ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
          <Icon icon={icon} className="text-2xl text-emerald-600" />
          {title}
        </h2>
        {right}
      </div>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function Field({
  label,
  required,
  error,
  children,
  className = "",
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label className={labelClass}>
        {label}
        {required && <span className="ml-0.5 text-rose-600">*</span>}
      </label>
      {children}
      {error && <p className="mt-1 text-[11px] font-medium text-rose-600">{error}</p>}
    </div>
  );
}

const STATUS_STYLES: Record<FaAssetStatus, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
  FULLY_DEPRECIATED: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900",
  DISPOSED: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900",
  INACTIVE: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
};

export function AssetStatusBadge({ status }: { status: FaAssetStatus | string }) {
  const s = (status in STATUS_STYLES ? status : "INACTIVE") as FaAssetStatus;
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS_STYLES[s]}`}>
      {FA_STATUS_LABELS[s] ?? status}
    </span>
  );
}

/** Icon for a category: its own icon, or one guessed from the name. */
export function categoryIcon(name: string | null | undefined, icon?: string | null): string {
  if (icon) return icon;
  const n = (name ?? "").toLowerCase();
  if (/vehicle|car|van|truck|motor|fleet/.test(n)) return "tabler:car";
  if (/computer|it\b|laptop|hardware|server|electronic/.test(n)) return "tabler:device-laptop";
  if (/furniture|fixture|fitting|office/.test(n)) return "tabler:armchair";
  if (/machin|plant|equipment|tool/.test(n)) return "tabler:settings-cog";
  if (/building|property|premises|land|leasehold/.test(n)) return "tabler:building";
  if (/phone|mobile|telecom/.test(n)) return "tabler:device-mobile";
  if (/software|licen/.test(n)) return "tabler:apps";
  return "tabler:box";
}

export function CategoryChip({ name, icon }: { name: string | null; icon?: string | null }) {
  if (!name) return <span className="text-slate-400">—</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
        <Icon icon={categoryIcon(name, icon)} className="text-base" />
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function makeFaMoney(currency: string) {
  const fmt = (min: number, max: number) => {
    try {
      return new Intl.NumberFormat("en-GB", {
        style: "currency",
        currency: currency || "GBP",
        currencyDisplay: "narrowSymbol",
        minimumFractionDigits: min,
        maximumFractionDigits: max,
      });
    } catch {
      return new Intl.NumberFormat("en-GB", { minimumFractionDigits: min, maximumFractionDigits: max });
    }
  };
  const whole = fmt(0, 0);
  const exact = fmt(2, 2);
  return {
    full: (n: number) => whole.format(Number(n) || 0),
    precise: (n: number) => exact.format(Number(n) || 0),
    compact: (n: number) => {
      const symbol = whole.format(0).replace(/[\d.,\s]/g, "");
      const abs = Math.abs(n);
      if (abs >= 1_000_000) return `${symbol}${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
      if (abs >= 1_000) return `${symbol}${Math.round(n / 1_000)}K`;
      return `${symbol}${Math.round(n)}`;
    },
  };
}

export type FaMoney = ReturnType<typeof makeFaMoney>;

/** fetch → JSON, throwing the API's { error } message. */
export async function faFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    ...init,
    headers: init?.body ? { "Content-Type": "application/json", ...(init.headers ?? {}) } : init?.headers,
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; field?: string };
  if (!res.ok) {
    const err = new Error(body.error || "Something went wrong.") as Error & { field?: string };
    err.field = body.field;
    throw err;
  }
  return body as T;
}

/** Plain select (static options). */
export function FaSelect({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={`${inputClass} pr-8 ${className}`}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Small confirmation dialog (delete, cancel, post). */
export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  tone = "danger",
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  tone?: "danger" | "primary";
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3 p-6">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
              tone === "danger" ? "border-rose-200 bg-rose-50 text-rose-600" : "border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
          >
            <Icon icon={tone === "danger" ? "tabler:alert-triangle" : "tabler:info-circle"} className="text-2xl" />
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h3>
            <div className="mt-1 text-sm text-slate-600 dark:text-slate-300">{message}</div>
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <button type="button" onClick={onClose} disabled={busy} className={btnSecondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={
              tone === "danger"
                ? "flex h-9 items-center gap-2 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                : btnPrimary
            }
          >
            {busy && <Icon icon="tabler:loader-2" className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
