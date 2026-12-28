// app/components/hr/employees/tabs/employeeFormKit.tsx

"use client";

import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { DatePicker } from "@/components/ui/date-picker";

import {
  lookCardClass,
  lookCardDescriptionClass,
  lookCardHeaderClass,
  lookCardIconClass,
  lookCardTitleClass,
  lookFieldIconClass,
  lookIcon,
  lookIconInputClass,
  lookInputClass,
  lookLabelClass,
  lookPrimaryButtonClass,
  lookSecondaryButtonClass,
} from "../employeeLook";

/* Shared look for the employee record tabs: the Prospects look (employeeLook.ts) —
   cards with a title bar, h-8 fields, labels beside the fields, lucide icons. */

export const cardClass = `${lookCardClass} p-5`;

export const inputClass = lookInputClass;

export const labelClass = lookLabelClass;

/**
 * Label + field row: a fixed label column (like Prospects) and the field across the other two
 * columns (fields use `sm:col-span-2`), capped at a medium width.
 */
export const fieldRowClass =
  "grid grid-cols-1 items-start gap-1 sm:grid-cols-[140px_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-x-3 max-w-[560px]";

export const checkboxClass =
  "h-4 w-4 rounded border-slate-300 accent-emerald-700 disabled:cursor-not-allowed";

export const primaryButtonClass = lookPrimaryButtonClass;

export const secondaryButtonClass = lookSecondaryButtonClass;

/** Icon for each section title used across the employee tabs. */
const SECTION_ICONS: Record<string, string> = {
  "Employee Information": "tabler:id-badge-2",
  "Organisation & Reporting": "tabler:sitemap",
  "Employment Details": "tabler:briefcase",
  "Login & Access": "tabler:lock-access",
  "Address Details": "tabler:map-pin",
  "Direct Telephones": "tabler:phone",
  "Communication Channels": "tabler:messages",
  "Personal Details": "tabler:user",
  "Bank Account Details": "tabler:building-bank",
  "Identity & Identification": "tabler:id",
  "Next Of Kin / Emergency Contact Details": "tabler:heart-handshake",
  "Compensation & Remuneration": "tabler:cash",
  "Employee Pension Contribution": "tabler:building-bank",
  "Employer Pension Contribution": "tabler:building-community",
  "Company Car": "tabler:car",
  "Fuel Card": "tabler:gas-station",
  "Company Laptop": "tabler:device-laptop",
  "Company Tablet / Ipad": "tabler:device-tablet",
  "Company Mobile": "tabler:device-mobile",
  "Other Benefits": "tabler:gift",
};

export const sectionIcon = (title: string) =>
  lookIcon(SECTION_ICONS[title] || "tabler:forms");

export function Section({
  title,
  description,
  icon,
  actions,
  children,
}: {
  title: string;
  description?: string;
  icon?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className={lookCardClass}>
      <div className={lookCardHeaderClass}>
        <div className="flex min-w-0 items-center gap-2">
          <Icon icon={icon ? lookIcon(icon) : sectionIcon(title)} className={lookCardIconClass} />
          <div className="min-w-0">
            <h3 className={lookCardTitleClass}>{title}</h3>
            {description && <p className={lookCardDescriptionClass}>{description}</p>}
          </div>
        </div>
        {actions}
      </div>
      <div className="grid grid-cols-1 items-start gap-y-2.5 p-5">{children}</div>
    </section>
  );
}

export type FieldProps = {
  label: string;
  value: string | number | undefined;
  onChange: (value: string) => void;
  disabled: boolean;
  type?: "text" | "email" | "tel" | "date" | "number";
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  /** Icon inside the field, on the left (like the Prospects email and phone fields). */
  icon?: string;
};

export function FormField({
  label,
  value,
  onChange,
  disabled,
  type = "text",
  placeholder,
  required = false,
  min,
  max,
  step,
  icon,
}: FieldProps) {
  return (
    <div className={fieldRowClass}>
      <label className={labelClass}>
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </label>

      <div className="sm:col-span-2 min-w-0">
        {type === "date" ? (
          <DatePicker
            value={value ? parseISO(String(value)) : undefined}
            onChange={(date) => onChange(date ? format(date, "yyyy-MM-dd") : "")}
            disabled={disabled}
            containerClassName="w-full"
            className={inputClass}
          />
        ) : (
          <div className="relative">
            {icon && <Icon icon={icon} className={lookFieldIconClass} />}
            <input
              type={type}
              value={value ?? ""}
              onChange={(event) => onChange(event.target.value)}
              disabled={disabled}
              required={required}
              placeholder={disabled ? "" : placeholder}
              min={min}
              max={max}
              step={step}
              className={`${icon ? lookIconInputClass : inputClass} ${type === "number" ? "tabular-nums" : ""}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export type SelectOption = {
  value: string;
  label: string;
};

export function SelectField({
  label,
  value,
  onChange,
  disabled,
  options,
  placeholder = "Select...",
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  disabled: boolean;
  options: SelectOption[];
  placeholder?: string;
}) {
  return (
    <div className={fieldRowClass}>
      <label className={labelClass}>{label}</label>
      <div className="sm:col-span-2 min-w-0">
        <select
          value={value ?? ""}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          className={inputClass}
        >
          <option value="">{placeholder}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** On/off switch, same as the Finance tab. */
export function SwitchPill({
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
