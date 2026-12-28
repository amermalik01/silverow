// app/components/hr/payroll/NewPayRunForm.tsx
// Payroll › New Pay Run: the period and pay date. Saving adds a payslip for everyone on
// payroll in that period and calculates it; the run opens as a draft.

"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { EmployeeFormLook } from "@/app/components/hr/employees/profile/profileUi";
import { taxPeriodOf, taxYearOf } from "@/lib/hr/payroll/paye";
import type { PayFrequency, PayRunDetail, PayrollOptions } from "@/types/hr/payroll";

import {
  ErrorNote,
  FigureRow,
  FormField,
  PAYROLL_API,
  RecordHeader,
  RecordTabs,
  Section,
  SelectField,
  errorText,
  fetchData,
  fieldRowClass,
  inputClass,
  labelClass,
  outlineButton,
  periodText,
  sendJson,
  solidButton,
} from "./payrollUi";

export default function NewPayRunForm() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const [frequency, setFrequency] = useState<PayFrequency>("monthly");
  const [period, setPeriod] = useState({ period_start: "", period_end: "", pay_date: "" });
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchData<PayrollOptions>(`${PAYROLL_API}/options`)
      .then((o) => setFrequency(o.settings.default_pay_frequency))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    fetchData<{ period_start: string; period_end: string; pay_date: string }>(`${PAYROLL_API}/runs/suggest?frequency=${frequency}`)
      .then(setPeriod)
      .catch((err) => setError(errorText(err, "Could not work out the next period")));
  }, [frequency]);

  const valid = period.period_start && period.period_end && period.pay_date && period.period_end >= period.period_start;
  const taxYear = period.pay_date ? taxYearOf(period.pay_date) : "—";
  const taxPeriod = period.pay_date ? taxPeriodOf(period.pay_date, frequency) : null;

  const save = async () => {
    if (!valid) {
      setError("Enter the period and the pay date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const created = await sendJson<PayRunDetail>(`${PAYROLL_API}/runs`, "POST", { pay_frequency: frequency, ...period, notes });
      toast.success(`${created.run.run_no} created with ${created.payslips.length} payslips`);
      router.push(`/${slug}/hr/payroll/runs/${created.run.id}`);
    } catch (err) {
      setError(errorText(err, "Could not create the pay run"));
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: "HR" },
          { label: "Payroll", href: `/${slug}/hr/payroll` },
          { label: "Pay Runs", href: `/${slug}/hr/payroll/runs` },
          { label: "New Pay Run" },
        ]}
      />
      <RecordHeader
        icon="tabler:calendar-dollar"
        title="New Pay Run"
        subtitle={<span>Payslips are added for everyone on payroll in the period, then calculated.</span>}
        actions={
          <>
            <button type="button" onClick={() => void save()} disabled={saving || !valid} className={solidButton}>
              {saving ? "Calculating…" : "Create & calculate"}
            </button>
            <button type="button" onClick={() => router.back()} disabled={saving} className={outlineButton}>
              Cancel
            </button>
          </>
        }
      />
      <ErrorNote message={error} />
      <EmployeeFormLook>
        <RecordTabs tabs={[{ id: "general", label: "General", icon: "tabler:calendar" }]} active="general" onChange={() => undefined}>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            <Section title="Pay Period" icon="tabler:calendar" description="The dates the pay is for, and when it is paid.">
              <SelectField
                label="Pay Frequency"
                value={frequency}
                onChange={(v) => setFrequency((v as PayFrequency) || "monthly")}
                disabled={saving}
                options={[
                  { value: "monthly", label: "Monthly" },
                  { value: "weekly", label: "Weekly" },
                ]}
                placeholder="Choose…"
              />
              <FormField label="Period Start" type="date" required value={period.period_start} onChange={(v) => setPeriod((p) => ({ ...p, period_start: v }))} disabled={saving} />
              <FormField label="Period End" type="date" required value={period.period_end} onChange={(v) => setPeriod((p) => ({ ...p, period_end: v }))} disabled={saving} />
              <FormField label="Pay Date" type="date" required value={period.pay_date} onChange={(v) => setPeriod((p) => ({ ...p, pay_date: v }))} disabled={saving} />
              <div className={fieldRowClass}>
                <label className={labelClass}>Notes</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={saving}
                  rows={3}
                  placeholder="e.g. includes the Christmas bonus"
                  className={`${inputClass} h-auto py-1.5 sm:col-span-2`}
                />
              </div>
            </Section>
            <Section title="HMRC Period" icon="tabler:building-bank" description="Worked out from the pay date.">
              <FigureRow label="Tax year" value={taxYear} />
              <FigureRow label={frequency === "weekly" ? "Tax week" : "Tax month"} value={taxPeriod ?? "—"} />
              <FigureRow
                label="Period"
                value={period.period_start && period.period_end ? periodText(period.period_start, period.period_end) : "—"}
              />
              <p className="text-xs text-slate-500">
                Tax is worked out on the cumulative basis to this period (unless the employee is on week 1 / month 1). Employees are
                included when payroll is on for them, their pay frequency is {frequency}, and they work in the period.
              </p>
            </Section>
          </div>
        </RecordTabs>
      </EmployeeFormLook>
    </div>
  );
}
