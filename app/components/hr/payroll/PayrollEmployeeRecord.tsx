// app/components/hr/payroll/PayrollEmployeeRecord.tsx
// One employee's payroll: tax code and NI, loans, pension, payment, a previous job's pay (P45),
// the pay elements given to them and their payslips. Same look as the employee record.

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { EmployeeFormLook } from "@/app/components/hr/employees/profile/profileUi";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { NI_CATEGORIES, parseTaxCode } from "@/lib/hr/payroll/paye";
import type { EmployeePayElementInput, PayrollEmployeeDetail, PayrollOptions, PayrollProfile } from "@/types/hr/payroll";

import {
  ErrorNote,
  FigureRow,
  FormField,
  PAYROLL_API,
  PENSION_LABEL,
  RecordHeader,
  RecordTabs,
  RunStatusChip,
  Section,
  SelectField,
  SwitchPill,
  errorText,
  fetchData,
  fieldRowClass,
  frequencyLabel,
  inputClass,
  labelClass,
  lookSelectClass,
  money,
  outlineButton,
  periodText,
  sendJson,
  shortDate,
  solidButton,
} from "./payrollUi";

type Tab = "tax" | "pension" | "elements" | "payslips";

const NI_HINT: Record<string, string> = {
  A: "A – standard",
  B: "B – married women / widows (reduced rate)",
  C: "C – over State Pension age",
  D: "D – investment zone, deferment",
  E: "E – investment zone, married women",
  F: "F – freeport / investment zone",
  H: "H – apprentice under 25",
  I: "I – freeport, married women",
  J: "J – deferment",
  K: "K – investment zone, over State Pension age",
  L: "L – freeport, deferment",
  M: "M – under 21",
  N: "N – investment zone",
  S: "S – freeport, over State Pension age",
  V: "V – veteran (first civilian job)",
  X: "X – no NI (e.g. under 16)",
  Z: "Z – under 21, deferment",
};

const numOrNull = (v: string) => (v === "" ? null : Number(v));

export default function PayrollEmployeeRecord({ id }: { id: string }) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { can } = usePermissions();
  const [tab, setTab] = useState<Tab>("tax");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const { data, error: loadError, mutate } = useSWR<PayrollEmployeeDetail, Error>(`${PAYROLL_API}/employees/${id}`, fetchData<PayrollEmployeeDetail>);
  const { data: options } = useSWR<PayrollOptions, Error>(`${PAYROLL_API}/options`, fetchData<PayrollOptions>);

  const [profile, setProfile] = useState<PayrollProfile | null>(null);
  const [onPayroll, setOnPayroll] = useState(false);
  const [elements, setElements] = useState<EmployeePayElementInput[]>([]);

  const reset = (d: PayrollEmployeeDetail) => {
    setProfile(d.profile);
    setOnPayroll(d.employee.payroll_enabled);
    setElements(
      d.elements.map((e) => ({
        id: e.id,
        pay_element_id: e.pay_element_id,
        amount: e.amount,
        quantity: e.quantity,
        start_date: e.start_date,
        end_date: e.end_date,
        notes: e.notes,
      })),
    );
  };
  useEffect(() => {
    if (data && !editing) reset(data);
  }, [data, editing]);

  const ro = !editing;
  const set = (patch: Partial<PayrollProfile>) => setProfile((p) => (p ? { ...p, ...patch } : p));
  const e = data?.employee;
  const codeOk = profile ? Boolean(parseTaxCode(profile.tax_code)) : true;
  const cur = e?.salary_currency || options?.currency || "GBP";

  const save = async () => {
    if (!profile) return;
    if (!codeOk) {
      setTab("tax");
      setError(`Tax code "${profile.tax_code}" isn't valid (e.g. 1257L, S1257L, K475, BR, D0, 0T, NT).`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const saved = await sendJson<PayrollEmployeeDetail>(`${PAYROLL_API}/employees/${id}`, "PUT", {
        payroll_enabled: onPayroll,
        profile,
        elements,
      });
      await mutate(saved, { revalidate: false });
      setEditing(false);
      toast.success("Payroll details saved");
    } catch (err) {
      setError(errorText(err, "Could not save the payroll details"));
    } finally {
      setSaving(false);
    }
  };

  const elementOptions = (options?.elements ?? []).filter((x) => x.is_active || elements.some((l) => l.pay_element_id === x.id));
  const elementOf = (eid: string) => options?.elements.find((x) => x.id === eid);

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: "HR" },
          { label: "Payroll", href: `/${slug}/hr/payroll` },
          { label: "Employees", href: `/${slug}/hr/payroll/employees` },
          { label: e?.name ?? "Employee" },
        ]}
      />
      <ErrorNote message={loadError?.message ?? error} />

      {data && e && profile && (
        <RecordHeader
          icon="tabler:user-dollar"
          title={e.name}
          subtitle={
            <>
              <span className="font-semibold">{e.employee_code}</span>·<span>{e.department_name ?? "No department"}</span>
              {e.job_title && (
                <>
                  ·<span>{e.job_title}</span>
                </>
              )}
              <Link href={`/${slug}/hr/employees/${e.id}`} className="font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
                Employee record
              </Link>
            </>
          }
          chip={
            <span
              className={`ml-1 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                onPayroll ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-600"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${onPayroll ? "bg-emerald-500" : "bg-slate-400"}`} />
              {onPayroll ? "On payroll" : "Not on payroll"}
            </span>
          }
          actions={
            editing ? (
              <>
                <button type="button" onClick={() => void save()} disabled={saving} className={solidButton}>
                  {saving ? "Saving…" : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setError("");
                    reset(data);
                  }}
                  disabled={saving}
                  className={outlineButton}
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                {can("hr_payroll.edit") && (
                  <button type="button" onClick={() => setEditing(true)} className={outlineButton}>
                    <Icon icon="lucide:pencil" className="text-emerald-600" />
                    Edit
                  </button>
                )}
                <button type="button" onClick={() => router.push(`/${slug}/hr/payroll/employees`)} className={outlineButton}>
                  Close
                </button>
              </>
            )
          }
          tiles={[
            {
              icon: "tabler:coins",
              label: "Salary",
              value: e.basic_salary === null ? "—" : money(e.basic_salary, cur),
              sub: e.salary_frequency ? `${e.salary_frequency} · set on the employee record` : "set on the employee record",
            },
            { icon: "tabler:report-money", label: `Gross ${data.ytd.tax_year}`, value: money(data.ytd.gross, cur) },
            { icon: "tabler:building-bank", label: "Tax + NI to date", value: money(data.ytd.tax + data.ytd.employee_ni, cur) },
            { icon: "tabler:cash", label: "Net to date", value: money(data.ytd.net, cur) },
          ]}
        />
      )}

      {data && profile && (
        <EmployeeFormLook>
          <RecordTabs<Tab>
            tabs={[
              { id: "tax", label: "Tax & NI", icon: "tabler:receipt-tax" },
              { id: "pension", label: "Pension & Payment", icon: "tabler:building-bank" },
              { id: "elements", label: "Pay Elements", icon: "tabler:list-details", count: elements.length },
              { id: "payslips", label: "Payslips", icon: "tabler:file-invoice", count: data.payslips.length },
            ]}
            active={tab}
            onChange={setTab}
            errorTabs={codeOk ? [] : ["tax"]}
          >
            {tab === "tax" && (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                <div className="space-y-4">
                  <Section title="Payroll" icon="tabler:settings" description="Whether this employee is paid by the pay runs.">
                    <div className={fieldRowClass}>
                      <label className={labelClass}>On Payroll</label>
                      <div className="sm:col-span-2">
                        <SwitchPill checked={onPayroll} disabled={ro} onChange={setOnPayroll} label={onPayroll ? "Paid by pay runs" : "Not paid by pay runs"} />
                      </div>
                    </div>
                    <SelectField
                      label="Pay Frequency"
                      value={profile.pay_frequency}
                      onChange={(v) => set({ pay_frequency: (v as PayrollProfile["pay_frequency"]) || "monthly" })}
                      disabled={ro}
                      options={[
                        { value: "monthly", label: "Monthly" },
                        { value: "weekly", label: "Weekly" },
                      ]}
                    />
                    <div className={fieldRowClass}>
                      <label className={labelClass}>Director</label>
                      <div className="sm:col-span-2">
                        <SwitchPill checked={profile.is_director} disabled={ro} onChange={(v) => set({ is_director: v })} label={profile.is_director ? "Company director" : "No"} />
                      </div>
                    </div>
                  </Section>

                  <Section title="Income Tax" icon="tabler:receipt-tax" description="From the employee's P45, starter checklist or HMRC coding notice.">
                    <FormField label="Tax Code" required value={profile.tax_code} onChange={(v) => set({ tax_code: v.toUpperCase() })} disabled={ro} placeholder="1257L" />
                    {!codeOk && <p className="text-xs font-medium text-rose-600">Not a valid tax code (e.g. 1257L, S1257L, C1257L, K475, BR, D0, 0T, NT).</p>}
                    <div className={fieldRowClass}>
                      <label className={labelClass}>Basis</label>
                      <div className="sm:col-span-2">
                        <SwitchPill
                          checked={profile.week1_month1}
                          disabled={ro}
                          onChange={(v) => set({ week1_month1: v })}
                          label={profile.week1_month1 ? "Week 1 / Month 1 (non-cumulative)" : "Cumulative"}
                        />
                      </div>
                    </div>
                    <SelectField
                      label="Starter Statement"
                      value={profile.starter_declaration ?? ""}
                      onChange={(v) => set({ starter_declaration: (v || null) as PayrollProfile["starter_declaration"] })}
                      disabled={ro}
                      placeholder="Not given"
                      options={[
                        { value: "A", label: "A – first job since 6 April" },
                        { value: "B", label: "B – only job now" },
                        { value: "C", label: "C – has another job or pension" },
                      ]}
                    />
                  </Section>
                </div>

                <div className="space-y-4">
                  <Section title="National Insurance" icon="tabler:id" description="The NI category letter decides the employee and employer rates.">
                    <FigureRow label="NI number" value={e?.national_insurance_no || "Not on the employee record"} />
                    <SelectField
                      label="NI Category"
                      value={profile.ni_category}
                      onChange={(v) => set({ ni_category: (v || "A") as PayrollProfile["ni_category"] })}
                      disabled={ro}
                      options={NI_CATEGORIES.map((c) => ({ value: c, label: NI_HINT[c] ?? c }))}
                    />
                  </Section>

                  <Section title="Student Loans" icon="tabler:school" description="From the starter checklist or an HMRC start notice (SL1 / PGL1).">
                    <SelectField
                      label="Student Loan"
                      value={profile.student_loan_plan}
                      onChange={(v) => set({ student_loan_plan: (v || "none") as PayrollProfile["student_loan_plan"] })}
                      disabled={ro}
                      options={[
                        { value: "none", label: "None" },
                        { value: "plan1", label: "Plan 1" },
                        { value: "plan2", label: "Plan 2" },
                        { value: "plan4", label: "Plan 4 (Scotland)" },
                        { value: "plan5", label: "Plan 5" },
                      ]}
                    />
                    <div className={fieldRowClass}>
                      <label className={labelClass}>Postgraduate Loan</label>
                      <div className="sm:col-span-2">
                        <SwitchPill checked={profile.postgrad_loan} disabled={ro} onChange={(v) => set({ postgrad_loan: v })} label={profile.postgrad_loan ? "Yes" : "No"} />
                      </div>
                    </div>
                  </Section>

                  <Section title="Previous Employment (P45)" icon="tabler:history" description="Pay and tax from an earlier job in the same tax year.">
                    <FormField label="Tax Year" value={profile.previous_tax_year ?? ""} onChange={(v) => set({ previous_tax_year: v || null })} disabled={ro} placeholder="2026-27" />
                    <FormField label="Pay to Date" type="number" icon="tabler:coin-pound" value={profile.previous_pay_ytd} onChange={(v) => set({ previous_pay_ytd: Number(v) || 0 })} disabled={ro} />
                    <FormField label="Tax to Date" type="number" icon="tabler:coin-pound" value={profile.previous_tax_ytd} onChange={(v) => set({ previous_tax_ytd: Number(v) || 0 })} disabled={ro} />
                  </Section>
                </div>
              </div>
            )}

            {tab === "pension" && (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                <Section title="Workplace Pension" icon="tabler:building-bank" description="Contribution rates default to the ones on the employee record.">
                  <SelectField
                    label="Scheme Type"
                    value={profile.pension_scheme}
                    onChange={(v) => set({ pension_scheme: (v || "none") as PayrollProfile["pension_scheme"] })}
                    disabled={ro}
                    options={Object.entries(PENSION_LABEL).map(([value, label]) => ({ value, label }))}
                  />
                  <SelectField
                    label="Contributions On"
                    value={profile.pension_basis}
                    onChange={(v) => set({ pension_basis: (v || "qualifying") as PayrollProfile["pension_basis"] })}
                    disabled={ro || profile.pension_scheme === "none"}
                    options={[
                      { value: "qualifying", label: "Qualifying earnings (auto-enrolment band)" },
                      { value: "total", label: "Total pensionable pay" },
                    ]}
                  />
                  <FormField
                    label="Employee %"
                    type="number"
                    step={0.01}
                    value={profile.employee_pension_rate ?? ""}
                    onChange={(v) => set({ employee_pension_rate: numOrNull(v) })}
                    disabled={ro || profile.pension_scheme === "none"}
                    placeholder={`${e?.employee_pension_percentage ?? 0} (employee record)`}
                  />
                  <FormField
                    label="Employer %"
                    type="number"
                    step={0.01}
                    value={profile.employer_pension_rate ?? ""}
                    onChange={(v) => set({ employer_pension_rate: numOrNull(v) })}
                    disabled={ro || profile.pension_scheme === "none"}
                    placeholder={`${e?.employer_pension_percentage ?? 0} (employee record)`}
                  />
                  <p className="text-xs text-slate-500">
                    Relief at source: taken after tax at 80% (the provider claims the rest). Net pay: taken before tax. Salary sacrifice: pay is
                    reduced and the employer pays it in, saving tax and NI.
                  </p>
                </Section>
                <Section title="Payment" icon="tabler:credit-card" description="How net pay is paid. Bank details are on the employee record.">
                  <SelectField
                    label="Payment Method"
                    value={profile.payment_method}
                    onChange={(v) => set({ payment_method: (v || "bank") as PayrollProfile["payment_method"] })}
                    disabled={ro}
                    options={[
                      { value: "bank", label: "Bank transfer (BACS)" },
                      { value: "cash", label: "Cash" },
                      { value: "cheque", label: "Cheque" },
                    ]}
                  />
                  <FigureRow label="Account name" value={e?.bank_account_name || "—"} />
                  <FigureRow label="Sort code" value={e?.bank_sort_code || "—"} />
                  <FigureRow label="Account number" value={e?.bank_account_no ? `****${e.bank_account_no.slice(-4)}` : "—"} />
                  <div className={fieldRowClass}>
                    <label className={labelClass}>Notes</label>
                    <textarea
                      value={profile.notes ?? ""}
                      onChange={(ev) => set({ notes: ev.target.value })}
                      disabled={ro}
                      rows={3}
                      className={`${inputClass} h-auto py-1.5 sm:col-span-2`}
                    />
                  </div>
                </Section>
              </div>
            )}

            {tab === "elements" && (
              <Section
                title="Pay Elements"
                icon="tabler:list-details"
                description="Allowances, overtime and deductions paid every pay run between the dates."
                actions={
                  editing && (
                    <button
                      type="button"
                      className={outlineButton}
                      disabled={!elementOptions.length}
                      onClick={() =>
                        setElements((ls) => [
                          ...ls,
                          { pay_element_id: elementOptions[0]?.id ?? "", amount: elementOptions[0]?.default_amount ?? 0, quantity: null, start_date: null, end_date: null, notes: null },
                        ])
                      }
                    >
                      <Icon icon="tabler:plus" /> Add
                    </button>
                  )
                }
              >
                {!options?.elements.length && (
                  <p className="text-sm text-slate-500">
                    No pay elements yet.{" "}
                    <Link href={`/${slug}/hr/payroll/elements/new`} className="font-semibold text-emerald-800 hover:underline">
                      Add one
                    </Link>
                    .
                  </p>
                )}
                {elements.length === 0 && !!options?.elements.length && <p className="text-sm text-slate-500">None given to this employee.</p>}
                {elements.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-sm">
                      <thead>
                        <tr className="text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <th className="py-1.5 pr-2">Element</th>
                          <th className="py-1.5 pr-2">Amount / Rate</th>
                          <th className="py-1.5 pr-2">Hours</th>
                          <th className="py-1.5 pr-2">From</th>
                          <th className="py-1.5 pr-2">To</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {elements.map((l, i) => {
                          const el = elementOf(l.pay_element_id);
                          const upd = (patch: Partial<EmployeePayElementInput>) => setElements((ls) => ls.map((x, n) => (n === i ? { ...x, ...patch } : x)));
                          return (
                            <tr key={l.id ?? `new-${i}`} className="border-t border-slate-100 dark:border-slate-800">
                              <td className="py-1.5 pr-2">
                                <select aria-label="Pay element" value={l.pay_element_id} disabled={ro} onChange={(ev) => upd({ pay_element_id: ev.target.value })} className={lookSelectClass}>
                                  {elementOptions.map((x) => (
                                    <option key={x.id} value={x.id}>
                                      {x.name} ({x.kind === "earning" ? "payment" : "deduction"})
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-1.5 pr-2">
                                <input
                                  aria-label="Amount"
                                  type="number"
                                  step="0.01"
                                  value={l.amount}
                                  disabled={ro}
                                  onChange={(ev) => upd({ amount: Number(ev.target.value) })}
                                  className={`${inputClass} tabular-nums`}
                                  title={el?.calculation === "percent_of_basic" ? "% of basic pay" : el?.calculation === "hours" ? "Rate per hour" : "Amount per pay run"}
                                />
                              </td>
                              <td className="py-1.5 pr-2">
                                <input
                                  aria-label="Hours"
                                  type="number"
                                  step="0.25"
                                  value={l.quantity ?? ""}
                                  disabled={ro || el?.calculation !== "hours"}
                                  onChange={(ev) => upd({ quantity: numOrNull(ev.target.value) })}
                                  className={`${inputClass} tabular-nums`}
                                />
                              </td>
                              <td className="py-1.5 pr-2">
                                <input aria-label="From" type="date" value={l.start_date ?? ""} disabled={ro} onChange={(ev) => upd({ start_date: ev.target.value || null })} className={inputClass} />
                              </td>
                              <td className="py-1.5 pr-2">
                                <input aria-label="To" type="date" value={l.end_date ?? ""} disabled={ro} onChange={(ev) => upd({ end_date: ev.target.value || null })} className={inputClass} />
                              </td>
                              <td className="py-1.5 text-right">
                                {editing && (
                                  <button type="button" aria-label="Remove" onClick={() => setElements((ls) => ls.filter((_, n) => n !== i))} className="text-slate-400 hover:text-rose-600">
                                    <Icon icon="tabler:trash" className="text-lg" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>
            )}

            {tab === "payslips" && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/50">
                    <tr className="text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-2">Pay run</th>
                      <th className="px-3 py-2">Period</th>
                      <th className="px-3 py-2">Pay date</th>
                      <th className="px-3 py-2 text-right">Gross</th>
                      <th className="px-3 py-2 text-right">Tax</th>
                      <th className="px-3 py-2 text-right">NI</th>
                      <th className="px-3 py-2 text-right">Net</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.payslips.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2">
                          <Link href={`/${slug}/hr/payroll/payslips/${p.id}`} className="font-mono text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
                            {p.run_no}
                          </Link>
                        </td>
                        <td className="px-3 py-2">{periodText(p.period_start, p.period_end)}</td>
                        <td className="px-3 py-2">{shortDate(p.pay_date)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{money(p.gross_pay, cur)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{money(p.income_tax, cur)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{money(p.employee_ni, cur)}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(p.net_pay, cur)}</td>
                        <td className="px-3 py-2">
                          <RunStatusChip status={p.run_status} />
                        </td>
                      </tr>
                    ))}
                    {data.payslips.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-3 py-8 text-center text-slate-500">
                          No payslips yet. {frequencyLabel(profile.pay_frequency)} pay runs include this employee while payroll is on.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </RecordTabs>
        </EmployeeFormLook>
      )}
      {!data && !loadError && <div className="h-64 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />}
    </div>
  );
}
