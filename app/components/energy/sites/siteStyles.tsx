// app/components/energy/sites/siteStyles.tsx
// Shared look for the energy site record: same theme as the inventory item form
// (white cards with an emerald icon heading, 14px labels and inputs, light table heads).

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";
import { format, isValid, parseISO } from "date-fns";

export const siteCardClass =
  "rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#11161D] p-4 shadow-2xs transition-colors";

export const siteLabelClass = "text-sm font-medium text-black dark:text-slate-400";

/** Form input / select / textarea, with the item form's read-only look when disabled. */
export const siteInputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-black outline-none transition-colors duration-150 " +
  "focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 " +
  "disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100/80 disabled:text-black " +
  "dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:ring-emerald-500 " +
  "dark:disabled:border-slate-800 dark:disabled:bg-slate-900/70 dark:disabled:text-slate-300";

/** Same input, a little tighter for table cells. */
export const siteCellInputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[13px] text-black outline-none transition-colors duration-150 " +
  "focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 " +
  "disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100/80 disabled:text-black " +
  "dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:ring-emerald-500 " +
  "dark:disabled:border-slate-800 dark:disabled:bg-slate-900/70 dark:disabled:text-slate-300";

/** Read-only figure box (totals). */
export const siteReadonlyBoxClass =
  "w-full rounded-lg border border-slate-200 bg-slate-100/80 px-2.5 py-1.5 text-right text-sm font-semibold tabular-nums text-black dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-100";

export const siteTableWrapClass = "overflow-x-auto rounded-lg border border-slate-200/90 dark:border-slate-800";

export const siteTheadClass =
  "border-b border-slate-200/80 bg-slate-50/60 text-[12px] font-semibold text-black dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400";

export const siteAddButtonClass =
  "inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500";

const SECTION_ICONS: Record<string, string> = {
  "site information": "tabler:building-factory-2",
  "grid connection": "tabler:plug-connected",
  "battery energy storage system": "tabler:battery-charging",
  "meter information": "tabler:gauge",
  "bess allocation": "tabler:battery-2",
  "bess unit allocation": "tabler:battery-2",
  "service configuration": "tabler:settings",
  "service summary": "tabler:chart-bar",
  "maintenance history": "tabler:tool",
  "service history": "tabler:tool",
  "payment terms": "tabler:file-invoice",
  "payment configuration": "tabler:file-invoice",
  "payment summary": "tabler:chart-bar",
  "payment schedule": "tabler:calendar-dollar",
  "contract schedule": "tabler:file-certificate",
};

export const sectionIcon = (title: string) => {
  const key = title.trim().toLowerCase();
  const hit = Object.keys(SECTION_ICONS).find((k) => key.startsWith(k));
  return hit ? SECTION_ICONS[hit] : "tabler:circle-dot";
};

/** Card heading: emerald icon + bold title, like the item form sections. */
export function SiteSectionTitle({
  children,
  icon,
  className = "mb-3.5",
}: {
  children: ReactNode;
  icon?: string;
  className?: string;
}) {
  return (
    <h3 className={`flex items-center gap-2 text-sm font-semibold text-black dark:text-slate-100 ${className}`}>
      <Icon icon={icon ?? sectionIcon(typeof children === "string" ? children : "")} className="text-3xl text-emerald-800 dark:text-emerald-400" />
      {children}
    </h3>
  );
}

/** "yyyy-MM-dd" (or an ISO timestamp) from the form, as a Date for the DatePicker. */
export function toPickerDate(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const d = parseISO(String(value).slice(0, 10));
  return isValid(d) ? d : undefined;
}

/** DatePicker's Date back to the form's "yyyy-MM-dd" (empty when cleared). */
export function fromPickerDate(date: Date | undefined): string {
  return date ? format(date, "yyyy-MM-dd") : "";
}

/** On / off switch with a label, same as the parties form (Anonymous Customer / Supplier). */
export function SiteSwitchPill({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`inline-flex items-center gap-2 text-sm font-medium transition-colors ${
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
      }`}
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? "border-emerald-600 bg-emerald-600"
            : "border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-2xs transition-transform ${
            checked ? "translate-x-4.5" : "translate-x-0.5"
          }`}
        />
      </span>
      <span className="text-slate-700 dark:text-slate-200">{label}</span>
    </button>
  );
}
