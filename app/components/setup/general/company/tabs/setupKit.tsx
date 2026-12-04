// app/components/setup/general/company/tabs/setupKit.tsx

"use client";

import React from "react";
import { Icon } from "@iconify/react";

/* Shared look for the company setup tabs — same theme as the parties /
   items / HR records (emerald cards, medium-width label + field rows). */

export const cardClass =
  "rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#11161D] p-4 shadow-2xs";

export const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-black outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100/80 disabled:text-slate-600 read-only:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:border-slate-800 dark:disabled:bg-slate-900/70 dark:read-only:bg-slate-900/60";

export const errorInputClass =
  "!border-red-500 focus:!border-red-500 focus:!ring-red-500";

export const rowClass =
  "grid grid-cols-12 items-center gap-x-3 gap-y-1 max-w-[560px]";
export const labelClass =
  "col-span-4 text-sm font-medium text-black dark:text-slate-400";
export const fieldClass = "col-span-8 min-w-0";
export const errorTextClass = "mt-0.5 text-[11px] text-red-500";

export const primaryButtonClass =
  "inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-900 disabled:opacity-60";
export const outlineButtonClass =
  "inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
export const iconButtonClass =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/40";
export const iconDangerButtonClass =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40";

export const tableWrapClass =
  "overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-[#11161D]";
export const tableHeadRowClass =
  "border-b border-slate-200/80 bg-slate-50/60 text-[11px] font-semibold text-black dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400";
export const tableRowClass =
  "border-b border-slate-100 transition-colors last:border-b-0 hover:bg-slate-50/80 dark:border-slate-800/70 dark:hover:bg-slate-800/40";

export function SectionTitle({
  icon,
  title,
  description,
  extra,
}: {
  icon: string;
  title: string;
  description?: string;
  extra?: React.ReactNode;
}) {
  return (
    <div className="mb-3.5 flex items-start justify-between gap-2">
      <div className="flex items-center gap-2">
        <Icon icon={icon} className="shrink-0 text-2xl text-emerald-800 dark:text-emerald-400" />
        <div>
          <h3 className="text-sm font-semibold text-black dark:text-slate-100">{title}</h3>
          {description && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{description}</p>
          )}
        </div>
      </div>
      {extra}
    </div>
  );
}

export function FieldRow({
  label,
  required,
  error,
  alignTop,
  children,
}: {
  label: React.ReactNode;
  required?: boolean;
  error?: string;
  alignTop?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`${rowClass} ${alignTop ? "items-start" : ""}`}>
      <label className={`${labelClass} ${alignTop ? "pt-1.5" : ""}`}>
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      <div className={fieldClass}>
        {children}
        {error && <p className={errorTextClass}>{error}</p>}
      </div>
    </div>
  );
}

/** Search box + count + primary "Add" button above a list. */
export function ListToolbar({
  search,
  onSearch,
  placeholder,
  count,
  addLabel,
  onAdd,
}: {
  search: string;
  onSearch: (value: string) => void;
  placeholder: string;
  count?: number;
  addLabel?: string;
  onAdd?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <div className="relative w-72 max-w-full">
          <Icon
            icon="tabler:search"
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={placeholder}
            className={`${inputClass} pl-8`}
          />
        </div>
        {count !== undefined && (
          <span className="rounded-full border border-emerald-200/70 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-400">
            {count}
          </span>
        )}
      </div>
      {onAdd && (
        <button type="button" onClick={onAdd} className={primaryButtonClass}>
          <Icon icon="tabler:plus" className="text-base" />
          {addLabel || "Add"}
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white/50 px-4 py-10 text-center dark:border-slate-800 dark:bg-[#11161D]/50">
      <Icon icon={icon} className="mx-auto mb-2 h-9 w-9 text-slate-300 dark:text-slate-600" />
      <p className="text-sm text-slate-500">{text}</p>
    </div>
  );
}

/** Form header: back arrow + title on the left, Save / Cancel on the right. */
export function FormHeader({
  title,
  subtitle,
  onBack,
  saving,
  saveLabel = "Save",
  extra,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  saving?: boolean;
  saveLabel?: string;
  extra?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className={iconButtonClass} title="Back to list">
          <Icon icon="tabler:arrow-left" className="h-4.5 w-4.5" />
        </button>
        <div>
          <h3 className="text-base font-bold text-slate-950 dark:text-white">{title}</h3>
          {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {extra}
        <button type="submit" disabled={saving} className={primaryButtonClass}>
          <Icon icon={saving ? "svg-spinners:180-ring-with-bg" : "lucide:save"} className="h-4 w-4" />
          {saving ? "Saving..." : saveLabel}
        </button>
        <button type="button" onClick={onBack} disabled={saving} className={outlineButtonClass}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Delete confirmation modal (replaces window.confirm). */
export function ConfirmDeleteModal({
  open,
  title,
  message,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/40">
            <Icon icon="tabler:trash" className="h-5 w-5" />
          </span>
          <div>
            <h4 className="text-sm font-bold text-slate-950 dark:text-white">{title}</h4>
            <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-400">{message}</p>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={outlineButtonClass}>
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
          >
            {busy && <Icon icon="svg-spinners:180-ring-with-bg" className="h-4 w-4" />}
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
