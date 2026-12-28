// app/components/expenses/form/ClaimDetailsCard.tsx

"use client";

import type { ReactNode } from "react";

import { cardClass, inputClass, selectClass } from "@/app/components/hr/leaves/leaveUi";
import { PAY_BY, type ExpenseOptions } from "@/types/hr/expense";

import { PAY_BY_LABEL, claimDates } from "../expenseUi";
import type { DraftClaim } from "./claimDraft";

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`block min-w-0 space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 ${wide ? "sm:col-span-2" : ""}`}>
      <span className="block">{label}</span>
      {children}
    </label>
  );
}

export default function ClaimDetailsCard({
  draft,
  onChange,
  options,
  chooseEmployee,
}: {
  draft: DraftClaim;
  onChange: (patch: Partial<DraftClaim>) => void;
  options: ExpenseOptions;
  /** HR can claim for someone else; in the portal it is always me. */
  chooseEmployee: boolean;
}) {
  const employee = options.employees.find((e) => e.id === draft.employee_id);
  const dates = draft.lines.map((l) => l.expense_date).filter(Boolean).sort();

  return (
    <section id="claim-details" className={`${cardClass} min-w-0 scroll-mt-24 p-4`}>
      <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Claim details</h2>
      <p className="text-xs text-slate-500">Who is claiming and what the spending was for.</p>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={chooseEmployee ? "Employee *" : "Employee"}>
          {chooseEmployee ? (
            <select value={draft.employee_id} onChange={(e) => onChange({ employee_id: e.target.value })} className={selectClass}>
              <option value="">Choose an employee</option>
              {options.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {[e.name, e.employee_code].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          ) : (
            <input readOnly disabled value={[employee?.name, employee?.employee_code].filter(Boolean).join(" · ")} className={inputClass} />
          )}
        </Field>
        <Field label="Department">
          <input readOnly disabled value={employee?.department_name ?? "Not set"} className={inputClass} />
        </Field>
        <Field label="Claim title *" wide>
          <input
            value={draft.title}
            maxLength={150}
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder="e.g. Client visit, Leeds"
            className={inputClass}
          />
        </Field>
        <Field label="Project / cost centre">
          <input
            value={draft.reference}
            maxLength={100}
            onChange={(e) => onChange({ reference: e.target.value })}
            placeholder="Optional"
            className={inputClass}
          />
        </Field>
        <Field label={`Expense period · ${options.currency}`}>
          <input readOnly disabled value={claimDates(dates[0] ?? null, dates.at(-1) ?? null)} className={inputClass} />
        </Field>

        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">Pay back by</legend>
          <div className="grid grid-cols-2 gap-3">
            {PAY_BY.map((way) => (
              <label
                key={way}
                className={`flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium ${
                  draft.pay_by === way
                    ? "border-emerald-700 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200"
                    : "border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300"
                }`}
              >
                <input
                  type="radio"
                  name="pay_by"
                  checked={draft.pay_by === way}
                  onChange={() => onChange({ pay_by: way })}
                  className="h-4 w-4 accent-emerald-700"
                />
                {PAY_BY_LABEL[way]}
              </label>
            ))}
          </div>
        </fieldset>

        <Field label="Business purpose" wide>
          <textarea
            value={draft.purpose}
            maxLength={2000}
            rows={3}
            onChange={(e) => onChange({ purpose: e.target.value })}
            placeholder="Why was this money spent?"
            className={`${inputClass} h-auto py-2`}
          />
        </Field>
      </div>
    </section>
  );
}
