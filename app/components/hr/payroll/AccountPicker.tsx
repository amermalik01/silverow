// app/components/hr/payroll/AccountPicker.tsx
// A G/L account field: shows the chosen account and opens the chart of accounts look-up.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";

import GLAccountLookupModal, { type GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";
import type { PayrollAccountRef } from "@/types/hr/payroll";

import { fieldRowClass, inputClass, labelClass } from "./payrollUi";

export default function AccountPicker({
  label,
  value,
  onChange,
  disabled,
  required,
  hint,
}: {
  label: string;
  value: PayrollAccountRef | null;
  onChange: (account: PayrollAccountRef | null) => void;
  disabled?: boolean;
  required?: boolean;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={fieldRowClass} title={hint}>
      <label className={labelClass}>
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </label>
      <div className="flex min-w-0 gap-1.5 sm:col-span-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
          className={`${inputClass} flex items-center gap-2 text-left ${value ? "" : "text-slate-400"} ${required && !value && !disabled ? "border-amber-400" : ""}`}
        >
          <Icon icon="lucide:book-open" className="shrink-0 text-base text-emerald-600" />
          <span className="truncate">{value ? `${value.code} · ${value.name}` : disabled ? "—" : "Choose an account"}</span>
        </button>
        {value && !disabled && (
          <button
            type="button"
            aria-label={`Clear ${label}`}
            onClick={() => onChange(null)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-slate-500 hover:text-rose-600 dark:border-slate-700"
          >
            <Icon icon="tabler:x" />
          </button>
        )}
      </div>
      {open && (
        <GLAccountLookupModal
          open={open}
          onClose={() => setOpen(false)}
          onSelect={(a: GLAccountLookupRecord) => {
            onChange({ id: a.id, code: a.code, name: a.name });
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
