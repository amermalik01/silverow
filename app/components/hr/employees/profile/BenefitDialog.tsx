// app/components/hr/employees/profile/BenefitDialog.tsx
//
// Add or change one benefit: its type and details, what the company and the employee pay,
// and when it runs.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type {
  BenefitPeriod,
  BenefitStatus,
  BenefitType,
  EmployeeBenefit,
  EmployeeBenefitInput,
} from "@/types/hr/employee-profile";

import { primaryButtonClass, secondaryButtonClass } from "../../leaves/leaveUi";
import { BENEFIT_STATUS_OPTIONS, BENEFIT_TYPES, PERIOD_OPTIONS, benefitInfo } from "./benefitTypes";
import { DateField, FieldError, SelectField, TextField, inputClass, labelClass, selectClass } from "./profileUi";

type Props = {
  /** The benefit being changed, or the type picked for a new one. */
  benefit: EmployeeBenefit | null;
  initialType: BenefitType;
  employeeName: string;
  onClose: () => void;
  onSave: (input: EmployeeBenefitInput) => Promise<void>;
};

type Errors = Partial<Record<"name" | "start_date" | "end_date" | "company" | "employee" | "details", string>>;

const today = () => new Date().toISOString().slice(0, 10);

export default function BenefitDialog({ benefit, initialType, employeeName, onClose, onSave }: Props) {
  const [form, setForm] = useState<EmployeeBenefitInput>(() =>
    benefit
      ? {
          benefit_type: benefit.benefit_type,
          name: benefit.name,
          details: { ...benefit.details },
          company_contribution: benefit.company_contribution,
          company_period: benefit.company_period,
          employee_contribution: benefit.employee_contribution,
          employee_period: benefit.employee_period,
          start_date: benefit.start_date,
          end_date: benefit.end_date,
          status: benefit.status,
        }
      : {
          benefit_type: initialType,
          name: null,
          details: {},
          company_contribution: 0,
          company_period: benefitInfo(initialType).period,
          employee_contribution: 0,
          employee_period: benefitInfo(initialType).period,
          start_date: today(),
          end_date: null,
          status: "active",
        },
  );
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  const info = benefitInfo(form.benefit_type);
  const set = (patch: Partial<EmployeeBenefitInput>) => setForm((prev) => ({ ...prev, ...patch }));

  const changeType = (type: BenefitType) => {
    const next = benefitInfo(type);
    /* Keep details whose field still exists on the new type */
    const keep = Object.fromEntries(
      Object.entries(form.details).filter(([key]) => next.fields.some((f) => f.key === key)),
    );
    set({ benefit_type: type, details: keep, company_period: next.period, employee_period: next.period });
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (form.benefit_type === "other" && !form.name?.trim()) e.name = "Give the benefit a name.";
    if (!info.fields.some((f) => form.details[f.key]?.trim())) e.details = "Add at least one detail.";
    if (!form.start_date) e.start_date = "Choose the start date.";
    if (form.end_date && form.start_date && form.end_date < form.start_date) {
      e.end_date = "The end date can't be before the start date.";
    }
    if (form.company_contribution < 0) e.company = "Can't be negative.";
    if (form.employee_contribution < 0) e.employee = "Can't be negative.";
    return e;
  };

  const submit = async () => {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    setProblem("");
    try {
      const details = Object.fromEntries(
        info.fields.map((f) => [f.key, form.details[f.key]?.trim() ?? ""]).filter(([, v]) => v),
      );
      await onSave({ ...form, name: form.benefit_type === "other" ? (form.name?.trim() ?? null) : null, details });
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "The benefit could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon={info.icon} className="text-xl" />
          </span>
          {benefit ? "Edit Benefit" : "Add Benefit"}
        </DialogTitle>
        <DialogDescription className="-mt-2 text-sm text-slate-500">For {employeeName}</DialogDescription>

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              id="benefit-type"
              label="Benefit Type"
              required
              value={form.benefit_type}
              onChange={(v) => v && changeType(v as BenefitType)}
              options={BENEFIT_TYPES.map((b) => ({ value: b.type, label: b.label }))}
              placeholder="Choose…"
            />
            {form.benefit_type === "other" ? (
              <TextField
                id="benefit-name"
                label="Benefit Name"
                required
                value={form.name ?? ""}
                onChange={(v) => set({ name: v })}
                placeholder="e.g. Gym membership"
                error={errors.name}
              />
            ) : (
              <SelectField
                id="benefit-status"
                label="Status"
                value={form.status}
                onChange={(v) => set({ status: (v || "active") as BenefitStatus })}
                options={BENEFIT_STATUS_OPTIONS}
              />
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {info.fields.map((f) => (
              <div key={f.key} className={info.fields.length === 1 ? "sm:col-span-2" : ""}>
                <TextField
                  id={`benefit-${f.key}`}
                  label={f.label}
                  value={form.details[f.key] ?? ""}
                  onChange={(v) => set({ details: { ...form.details, [f.key]: v } })}
                  placeholder={f.placeholder}
                />
              </div>
            ))}
          </div>
          <FieldError message={errors.details} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <ContributionField
              id="benefit-company"
              label="Company Contribution"
              amount={form.company_contribution}
              period={form.company_period}
              onAmount={(v) => set({ company_contribution: v })}
              onPeriod={(v) => set({ company_period: v })}
              error={errors.company}
            />
            <ContributionField
              id="benefit-employee"
              label="Employee Contribution"
              amount={form.employee_contribution}
              period={form.employee_period}
              onAmount={(v) => set({ employee_contribution: v })}
              onPeriod={(v) => set({ employee_period: v })}
              error={errors.employee}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <DateField
              id="benefit-start"
              label="Start Date"
              required
              value={form.start_date}
              onChange={(v) => set({ start_date: v })}
              error={errors.start_date}
            />
            <DateField
              id="benefit-end"
              label="End Date"
              value={form.end_date ?? undefined}
              onChange={(v) => set({ end_date: v || null })}
              error={errors.end_date}
            />
          </div>

          {form.benefit_type === "other" && (
            <SelectField
              id="benefit-status"
              label="Status"
              value={form.status}
              onChange={(v) => set({ status: (v || "active") as BenefitStatus })}
              options={BENEFIT_STATUS_OPTIONS}
            />
          )}
        </div>

        {problem && (
          <p className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
            <Icon icon="tabler:alert-circle" className="mt-0.5 shrink-0" />
            {problem}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={() => void submit()} disabled={saving} className={primaryButtonClass}>
            <Icon icon={saving ? "tabler:loader-2" : "tabler:check"} className={saving ? "animate-spin" : ""} />
            {benefit ? "Save Changes" : "Add Benefit"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ContributionField({
  id,
  label,
  amount,
  period,
  onAmount,
  onPeriod,
  error,
}: {
  id: string;
  label: string;
  amount: number;
  period: BenefitPeriod;
  onAmount: (value: number) => void;
  onPeriod: (value: BenefitPeriod) => void;
  error?: string;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="flex">
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-500">£</span>
          <input
            id={id}
            type="number"
            min={0}
            step="0.01"
            value={Number.isFinite(amount) ? amount : ""}
            onChange={(e) => onAmount(e.target.value === "" ? 0 : Number(e.target.value))}
            className={`${inputClass} rounded-r-none pl-7 tabular-nums`}
          />
        </div>
        <select
          aria-label={`${label} period`}
          value={period}
          onChange={(e) => onPeriod(e.target.value as BenefitPeriod)}
          className={`${selectClass} -ml-px !w-[112px] shrink-0 rounded-l-none !pl-2 !pr-2`}
        >
          {PERIOD_OPTIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      <FieldError message={error} />
    </div>
  );
}
