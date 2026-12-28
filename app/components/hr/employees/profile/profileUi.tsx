// app/components/hr/employees/profile/profileUi.tsx
//
// Shared look for the employee profile pages (Add / Edit Employee form and the profile tabs):
// titled cards, label-above-field inputs, toggles, and the option lists they use.

"use client";

import { createContext, useContext, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { DatePicker } from "@/components/ui/date-picker";
import type { Employee } from "@/types/hr/employee";

import {
  cardClass as baseCardClass,
  inputClass as baseInputClass,
  selectClass as baseSelectClass,
} from "../../leaves/leaveUi";
import {
  lookCardClass,
  lookCardHeaderClass,
  lookCardIconClass,
  lookCardTitleClass,
  lookIcon,
  lookInputClass,
  lookLabelAboveClass,
  lookSelectClass,
} from "../employeeLook";

/* The employee record uses the Prospects look (employeeLook.ts). The Employee Portal shares
   TextField / SelectField / DateField and keeps its own look: only fields inside
   <EmployeeFormLook> take the Prospects one. */
const LookContext = createContext(false);

export function EmployeeFormLook({ children }: { children: ReactNode }) {
  return <LookContext.Provider value={true}>{children}</LookContext.Provider>;
}

const useLook = () => useContext(LookContext);

/** Classes of the employee record (Prospects look). */
export const cardClass = lookCardClass;
export const inputClass = lookInputClass;
export const selectClass = lookSelectClass;
export const labelClass = lookLabelAboveClass;

/** The look the Employee Portal keeps. */
const baseLabelClass = "mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300";
export { baseCardClass };

/* ---------- Option lists ---------- */

export type Option = { value: string; label: string };

export const GENDER_OPTIONS: Option[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
];

export const EMPLOYMENT_TYPE_OPTIONS: Option[] = [
  { value: "full_time", label: "Full-time" },
  { value: "part_time", label: "Part-time" },
];

export const CONTRACT_TYPE_OPTIONS: Option[] = [
  { value: "permanent", label: "Permanent" },
  { value: "fixed_term", label: "Fixed term" },
  { value: "temporary", label: "Temporary" },
  { value: "contractor", label: "Contractor" },
];

export const PROBATION_OPTIONS: Option[] = [
  { value: "0", label: "No probation" },
  { value: "1", label: "1 Month" },
  { value: "3", label: "3 Months" },
  { value: "6", label: "6 Months" },
  { value: "12", label: "12 Months" },
];

// Same stored values as the Salary tab's frequency list, so both tabs show the same choice.
export const PAY_FREQUENCY_OPTIONS: Option[] = [
  { value: "Yearly", label: "Annually" },
  { value: "Monthly", label: "Monthly" },
  { value: "Weekly", label: "Weekly" },
  { value: "Hourly", label: "Hourly" },
];

export const EMPLOYMENT_STATUS_OPTIONS: Option[] = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "terminated", label: "Terminated" },
];

export const NATIONALITY_OPTIONS: Option[] = [
  "British",
  "Irish",
  "American",
  "Australian",
  "Bangladeshi",
  "Canadian",
  "Chinese",
  "French",
  "German",
  "Indian",
  "Italian",
  "Nigerian",
  "Pakistani",
  "Polish",
  "Portuguese",
  "Romanian",
  "Spanish",
  "Sri Lankan",
  "Turkish",
  "Other",
].map((n) => ({ value: n, label: n }));

/** Dialling codes for the phone field; the flag is shown in the picker. */
export const DIAL_CODES = [
  { code: "+44", flag: "🇬🇧", label: "United Kingdom" },
  { code: "+353", flag: "🇮🇪", label: "Ireland" },
  { code: "+1", flag: "🇺🇸", label: "United States / Canada" },
  { code: "+92", flag: "🇵🇰", label: "Pakistan" },
  { code: "+91", flag: "🇮🇳", label: "India" },
  { code: "+880", flag: "🇧🇩", label: "Bangladesh" },
  { code: "+971", flag: "🇦🇪", label: "United Arab Emirates" },
  { code: "+49", flag: "🇩🇪", label: "Germany" },
  { code: "+33", flag: "🇫🇷", label: "France" },
  { code: "+48", flag: "🇵🇱", label: "Poland" },
];

/** "+44 7700 900456" -> { code: "+44", number: "7700 900456" }. Longest code first so +353 beats +3x. */
export function splitPhone(phone: string | undefined): { code: string; number: string } {
  const value = (phone ?? "").trim();
  const match = [...DIAL_CODES]
    .sort((a, b) => b.code.length - a.code.length)
    .find((d) => value.startsWith(d.code));
  if (!match) return { code: "+44", number: value };
  return { code: match.code, number: value.slice(match.code.length).trim() };
}

export function joinPhone(code: string, number: string): string {
  const n = number.trim();
  return n ? `${code} ${n}` : "";
}

/* ---------- Labels ---------- */

const labelOf = (options: Option[], value: string | number | undefined | null) =>
  options.find((o) => o.value === String(value ?? ""))?.label ?? "";

export const employmentTypeLabel = (v: string | undefined) => labelOf(EMPLOYMENT_TYPE_OPTIONS, v);
export const contractTypeLabel = (v: string | undefined) => labelOf(CONTRACT_TYPE_OPTIONS, v);
export const probationLabel = (v: number | undefined) => labelOf(PROBATION_OPTIONS, v);
export const payFrequencyLabel = (v: string | undefined) => labelOf(PAY_FREQUENCY_OPTIONS, v);
export const genderLabel = (v: string | undefined) => labelOf(GENDER_OPTIONS, v);

export function employeeFullName(e: Partial<Employee>): string {
  return (
    e.display_name?.trim() || [e.first_name, e.last_name].filter(Boolean).join(" ").trim() || "New employee"
  );
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "–";
  try {
    return format(parseISO(value), "dd/MM/yyyy");
  } catch {
    return value;
  }
}

export function formatMoney(amount: number | null | undefined, currency = "GBP"): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return "–";
  return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: 2 }).format(amount);
}

/* ---------- Building blocks ---------- */

export const STATUS_CHIP: Record<string, { label: string; className: string; icon: string }> = {
  active: {
    label: "Active",
    className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
    icon: "tabler:circle-check-filled",
  },
  pending: {
    label: "Pending",
    className: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
    icon: "tabler:clock-filled",
  },
  inactive: {
    label: "Inactive",
    className: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    icon: "tabler:circle-minus",
  },
  ended: {
    label: "Ended",
    className: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    icon: "tabler:circle-minus",
  },
  terminated: {
    label: "Terminated",
    className: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300",
    icon: "tabler:circle-x-filled",
  },
};

export function StatusChip({ status }: { status: string | undefined }) {
  const chip = STATUS_CHIP[status ?? "active"] ?? STATUS_CHIP.inactive;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-sm font-semibold ${chip.className}`}
    >
      <Icon icon={chip.icon} className="text-base" />
      {chip.label}
    </span>
  );
}

/** White card with a green icon + bold title, like the design. */
export function ProfileCard({
  title,
  icon,
  actions,
  children,
  className = "",
}: {
  title: string;
  icon: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`${cardClass} ${className}`}>
      <div className={lookCardHeaderClass}>
        <h2 className={lookCardTitleClass}>
          <Icon icon={lookIcon(icon)} className={lookCardIconClass} />
          {title}
        </h2>
        {actions}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function FieldLabel({ label, required, htmlFor }: { label: string; required?: boolean; htmlFor?: string }) {
  const look = useLook();
  return (
    <label htmlFor={htmlFor} className={look ? labelClass : baseLabelClass}>
      {label}
      {required && <span className="ml-0.5 text-rose-500">*</span>}
    </label>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-xs font-medium text-rose-600">{message}</p>;
}

export function TextField({
  id,
  label,
  value,
  onChange,
  readonly,
  required,
  type = "text",
  placeholder,
  error,
  prefix,
}: {
  id: string;
  label: string;
  value: string | number | undefined;
  onChange: (value: string) => void;
  readonly?: boolean;
  required?: boolean;
  type?: "text" | "email" | "number";
  placeholder?: string;
  error?: string;
  prefix?: string;
}) {
  const look = useLook();
  return (
    <div className="min-w-0">
      <FieldLabel label={label} required={required} htmlFor={id} />
      <div className="relative">
        {prefix && (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-500">
            {prefix}
          </span>
        )}
        <input
          id={id}
          type={type}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          disabled={readonly}
          placeholder={readonly ? "" : placeholder}
          aria-invalid={Boolean(error)}
          className={`${look ? inputClass : baseInputClass} ${prefix ? "pl-7" : ""} ${type === "number" ? "tabular-nums" : ""} ${
            error ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500" : ""
          }`}
        />
      </div>
      <FieldError message={error} />
    </div>
  );
}

export function SelectField({
  id,
  label,
  value,
  onChange,
  options,
  readonly,
  required,
  placeholder = "Select…",
  error,
}: {
  id: string;
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  options: Option[];
  readonly?: boolean;
  required?: boolean;
  placeholder?: string;
  error?: string;
}) {
  const look = useLook();
  return (
    <div className="min-w-0">
      <FieldLabel label={label} required={required} htmlFor={id} />
      <div className="relative">
        <select
          id={id}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          disabled={readonly}
          aria-invalid={Boolean(error)}
          className={`${look ? selectClass : baseSelectClass} appearance-none truncate ${error ? "border-rose-400" : ""}`}
        >
          <option value="">{placeholder}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon
          icon="tabler:chevron-down"
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 ${look ? "right-2.5" : "right-3"}`}
        />
      </div>
      <FieldError message={error} />
    </div>
  );
}

export function DateField({
  id,
  label,
  value,
  onChange,
  readonly,
  required,
  error,
}: {
  id: string;
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  readonly?: boolean;
  required?: boolean;
  error?: string;
}) {
  const look = useLook();
  return (
    <div className="min-w-0">
      <FieldLabel label={label} required={required} htmlFor={id} />
      <DatePicker
        id={id}
        value={value ? parseISO(value) : undefined}
        onChange={(date) => onChange(date ? format(date, "yyyy-MM-dd") : "")}
        disabled={readonly}
        placeholder="dd/mm/yyyy"
        containerClassName="w-full"
        className={`${look ? "!h-8 rounded-md" : "!h-10 rounded-lg"} !px-3 !text-sm dark:!border-slate-700 dark:!bg-slate-950 dark:!text-slate-100 ${
          error ? "!border-rose-400" : ""
        }`}
      />
      <FieldError message={error} />
    </div>
  );
}

/** Green on/off switch with a label, like the "Access & Other" row. */
export function Toggle({
  label,
  checked,
  onChange,
  readonly,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  readonly?: boolean;
  hint?: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={readonly}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed ${
          checked ? "bg-emerald-700 dark:bg-emerald-600" : "bg-slate-300 dark:bg-slate-700"
        } ${readonly ? "opacity-70" : ""}`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5.5" : "translate-x-0.5"
          }`}
        />
      </button>
      <span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>
      {hint && (
        <span title={hint} className="cursor-help text-slate-400">
          <Icon icon="tabler:info-circle" className="text-base" />
        </span>
      )}
    </div>
  );
}

/** Avatar: photo if there is one, otherwise initials on a soft green circle. */
export function EmployeeAvatar({
  name,
  photoUrl,
  size = 56,
}: {
  name: string;
  photoUrl?: string | null;
  size?: number;
}) {
  const letters =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?";

  if (photoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- user-uploaded photo from storage
      <img
        src={photoUrl}
        alt={name}
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover ring-2 ring-emerald-100 dark:ring-emerald-900"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-800 ring-2 ring-emerald-50 dark:bg-emerald-900/50 dark:text-emerald-200 dark:ring-emerald-950"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
    >
      {letters}
    </span>
  );
}
