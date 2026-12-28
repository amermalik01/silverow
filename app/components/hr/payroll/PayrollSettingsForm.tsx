// app/components/hr/payroll/PayrollSettingsForm.tsx
// Payroll › Settings: pay frequency and pay day, employer references, the G/L accounts of the
// payroll journal and the HMRC rates of each tax year.

"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { EmployeeFormLook } from "@/app/components/hr/employees/profile/profileUi";
import { usePermissions } from "@/lib/hooks/usePermissions";
import {
  PAYROLL_ACCOUNT_KEYS,
  type PayrollAccountKey,
  type PayrollAccountRef,
  type PayrollOptions,
  type PayrollSettings,
  type PayrollTaxYear,
} from "@/types/hr/payroll";

import AccountPicker from "./AccountPicker";
import {
  ErrorNote,
  FormField,
  PAYROLL_API,
  RecordHeader,
  RecordTabs,
  Section,
  SelectField,
  SwitchPill,
  errorText,
  fetchData,
  fieldRowClass,
  inputClass,
  labelClass,
  lookSelectClass,
  outlineButton,
  sendJson,
  solidButton,
} from "./payrollUi";

type Tab = "general" | "accounts" | "rates";

const ACCOUNTS: { key: PayrollAccountKey; label: string; side: string }[] = [
  { key: "wages_account_id", label: "Wages & Salaries", side: "Debit: gross pay" },
  { key: "employer_ni_account_id", label: "Employer NI", side: "Debit: employer NI cost" },
  { key: "employer_pension_account_id", label: "Employer Pension", side: "Debit: employer pension cost" },
  { key: "net_pay_account_id", label: "Net Wages Payable", side: "Credit: net pay owed to employees" },
  { key: "paye_liability_account_id", label: "PAYE / NI Due", side: "Credit: tax, NI and student loans owed to HMRC" },
  { key: "pension_liability_account_id", label: "Pension Due", side: "Credit: contributions owed to the provider" },
  { key: "deductions_account_id", label: "Other Deductions", side: "Credit: other deductions (unless the element has its own)" },
];

type RateKey = Exclude<keyof PayrollTaxYear, "id" | "tax_year" | "scottish_bands" | "student_loan_thresholds">;

const RATE_GROUPS: { title: string; icon: string; fields: { key: RateKey; label: string; pct?: boolean }[] }[] = [
  {
    title: "Income Tax (England, Wales, NI)",
    icon: "tabler:receipt-tax",
    fields: [
      { key: "personal_allowance", label: "Personal Allowance" },
      { key: "basic_rate_limit", label: "Basic Rate Band Up To" },
      { key: "higher_rate_limit", label: "Higher Rate Band Up To" },
      { key: "basic_rate", label: "Basic Rate", pct: true },
      { key: "higher_rate", label: "Higher Rate", pct: true },
      { key: "additional_rate", label: "Additional Rate", pct: true },
    ],
  },
  {
    title: "National Insurance (Class 1)",
    icon: "tabler:id",
    fields: [
      { key: "ni_lower_earnings_limit", label: "Lower Earnings Limit" },
      { key: "ni_primary_threshold", label: "Primary Threshold" },
      { key: "ni_secondary_threshold", label: "Secondary Threshold" },
      { key: "ni_upper_earnings_limit", label: "Upper Earnings Limit" },
      { key: "ni_upper_secondary_threshold", label: "Upper Secondary (U21 / Apprentice)" },
      { key: "ni_freeport_upper_threshold", label: "Freeport / Inv. Zone Upper" },
      { key: "ni_employee_main_rate", label: "Employee Main Rate", pct: true },
      { key: "ni_employee_reduced_rate", label: "Employee Reduced (B)", pct: true },
      { key: "ni_employee_deferred_rate", label: "Employee Deferred (J)", pct: true },
      { key: "ni_employee_upper_rate", label: "Employee Above UEL", pct: true },
      { key: "ni_employer_rate", label: "Employer Rate", pct: true },
      { key: "employment_allowance", label: "Employment Allowance" },
    ],
  },
  {
    title: "Loans & Pension",
    icon: "tabler:school",
    fields: [
      { key: "student_loan_rate", label: "Student Loan Rate", pct: true },
      { key: "postgrad_loan_threshold", label: "Postgraduate Threshold" },
      { key: "postgrad_loan_rate", label: "Postgraduate Rate", pct: true },
      { key: "pension_lower_limit", label: "Qualifying Earnings From" },
      { key: "pension_upper_limit", label: "Qualifying Earnings To" },
    ],
  },
];

export default function PayrollSettingsForm() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { can } = usePermissions();
  const mayEdit = can("hr_payroll.edit");
  const { data, error: loadError, mutate } = useSWR<PayrollOptions, Error>(`${PAYROLL_API}/options`, fetchData<PayrollOptions>);
  const [tab, setTab] = useState<Tab>("general");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState<PayrollSettings | null>(null);
  const [accounts, setAccounts] = useState<Partial<Record<PayrollAccountKey, PayrollAccountRef | null>>>({});
  const [yearKey, setYearKey] = useState("");
  const [year, setYear] = useState<PayrollTaxYear | null>(null);

  useEffect(() => {
    if (!data || editing) return;
    setSettings(data.settings);
    setAccounts(data.accounts);
    const pick = data.taxYears.find((y) => y.tax_year === yearKey) ?? data.taxYears[0] ?? null;
    setYearKey(pick?.tax_year ?? "");
    setYear(pick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, editing]);

  const ro = !editing;
  const cur = data?.currency ?? "GBP";

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setError("");
    try {
      let next = await sendJson<PayrollOptions>(`${PAYROLL_API}/settings`, "PUT", {
        ...settings,
        ...Object.fromEntries(PAYROLL_ACCOUNT_KEYS.map((k) => [k, accounts[k]?.id ?? null])),
      });
      if (year) {
        const { id: _id, ...rates } = year;
        next = await sendJson<PayrollOptions>(`${PAYROLL_API}/settings/tax-years`, "PUT", rates);
      }
      await mutate(next, { revalidate: false });
      setEditing(false);
      toast.success("Payroll settings saved");
    } catch (err) {
      setError(errorText(err, "Could not save the settings"));
    } finally {
      setSaving(false);
    }
  };

  const addYear = () => {
    if (!year) return;
    const y = Number(year.tax_year.slice(0, 4)) + 1;
    const key = `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
    if (data?.taxYears.some((t) => t.tax_year === key)) return;
    setEditing(true);
    setYearKey(key);
    setYear({ ...year, id: "", tax_year: key });
    toast.info(`Rates for ${key} copied from ${year.tax_year}: check them against HMRC's figures, then save.`);
  };

  const missing = data?.missingAccounts.length ?? 0;

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR" }, { label: "Payroll", href: `/${slug}/hr/payroll` }, { label: "Settings" }]} />
      <RecordHeader
        icon="tabler:settings"
        title="Payroll Settings"
        subtitle={<span>Pay day, employer references, journal accounts and HMRC rates.</span>}
        chip={
          data && (
            <span
              className={`ml-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                missing ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"
              }`}
            >
              {missing ? `${missing} accounts to set` : "Ready to post"}
            </span>
          )
        }
        actions={
          editing ? (
            <>
              <button type="button" onClick={() => void save()} disabled={saving} className={solidButton}>
                {saving ? "Saving…" : "Save"}
              </button>
              <button type="button" onClick={() => (setEditing(false), setError(""))} disabled={saving} className={outlineButton}>
                Cancel
              </button>
            </>
          ) : (
            <>
              {mayEdit && (
                <button type="button" onClick={() => setEditing(true)} disabled={!data} className={outlineButton}>
                  <Icon icon="lucide:pencil" className="text-emerald-600" />
                  Edit
                </button>
              )}
              <button type="button" onClick={() => router.push(`/${slug}/hr/payroll`)} className={outlineButton}>
                Close
              </button>
            </>
          )
        }
      />
      <ErrorNote message={loadError?.message ?? error} />

      {data && settings && (
        <EmployeeFormLook>
          <RecordTabs<Tab>
            tabs={[
              { id: "general", label: "General", icon: "tabler:settings" },
              { id: "accounts", label: "G/L Accounts", icon: "tabler:book" },
              { id: "rates", label: "Tax Year Rates", icon: "tabler:receipt-tax" },
            ]}
            active={tab}
            onChange={setTab}
            errorTabs={missing ? ["accounts"] : []}
          >
            {tab === "general" && (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                <Section title="Pay Schedule" icon="tabler:calendar">
                  <SelectField
                    label="Default Frequency"
                    value={settings.default_pay_frequency}
                    onChange={(v) => setSettings({ ...settings, default_pay_frequency: (v || "monthly") as PayrollSettings["default_pay_frequency"] })}
                    disabled={ro}
                    options={[
                      { value: "monthly", label: "Monthly" },
                      { value: "weekly", label: "Weekly" },
                    ]}
                  />
                  <FormField label="Monthly Pay Day" type="number" min={1} max={31} value={settings.pay_day} onChange={(v) => setSettings({ ...settings, pay_day: Number(v) || 28 })} disabled={ro} />
                  <p className="text-xs text-slate-500">New monthly runs suggest this day of the month as the pay date (the last day when the month is shorter).</p>
                </Section>
                <Section title="Employer (HMRC)" icon="tabler:building-bank">
                  <FormField label="PAYE Reference" value={settings.paye_reference ?? ""} onChange={(v) => setSettings({ ...settings, paye_reference: v })} disabled={ro} placeholder="123/AB45678" />
                  <FormField
                    label="Accounts Office Ref."
                    value={settings.accounts_office_reference ?? ""}
                    onChange={(v) => setSettings({ ...settings, accounts_office_reference: v })}
                    disabled={ro}
                    placeholder="123PA00045678"
                  />
                  <div className={fieldRowClass}>
                    <label className={labelClass}>Employment Allowance</label>
                    <div className="sm:col-span-2">
                      <SwitchPill
                        checked={settings.employment_allowance}
                        disabled={ro}
                        onChange={(v) => setSettings({ ...settings, employment_allowance: v })}
                        label={settings.employment_allowance ? "Claimed (reduces what you pay HMRC)" : "Not claimed"}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-slate-500">
                    The Employment Allowance is claimed through your EPS to HMRC; payslips still show the full employer NI.
                  </p>
                </Section>
              </div>
            )}

            {tab === "accounts" && (
              <Section title="Payroll Journal" icon="tabler:book" description="Posted when a pay run is approved, on its pay date. All seven are needed.">
                {ACCOUNTS.map((a) => (
                  <div key={a.key} className="space-y-0.5">
                    <AccountPicker
                      label={a.label}
                      required
                      value={accounts[a.key] ?? null}
                      onChange={(v) => setAccounts((cur) => ({ ...cur, [a.key]: v }))}
                      disabled={ro}
                      hint={a.side}
                    />
                    <p className="max-w-[560px] text-right text-[11px] text-slate-500">{a.side}</p>
                  </div>
                ))}
              </Section>
            )}

            {tab === "rates" && year && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <label className={labelClass}>Tax year</label>
                  <select
                    aria-label="Tax year"
                    value={yearKey}
                    onChange={(e) => {
                      const y = data.taxYears.find((t) => t.tax_year === e.target.value);
                      if (y) {
                        setYearKey(y.tax_year);
                        setYear(y);
                      }
                    }}
                    className={`${lookSelectClass} w-40`}
                  >
                    {data.taxYears.map((t) => (
                      <option key={t.tax_year} value={t.tax_year}>
                        {t.tax_year}
                      </option>
                    ))}
                    {!data.taxYears.some((t) => t.tax_year === yearKey) && <option value={yearKey}>{yearKey} (new)</option>}
                  </select>
                  {mayEdit && (
                    <button type="button" onClick={addYear} className={outlineButton}>
                      <Icon icon="tabler:plus" /> Next tax year
                    </button>
                  )}
                  <span className="text-xs text-slate-500">Annual amounts in {cur}. Seeded with HMRC&apos;s published figures; check them each April.</span>
                </div>
                <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
                  {RATE_GROUPS.map((g) => (
                    <Section key={g.title} title={g.title} icon={g.icon}>
                      {g.fields.map((f) => (
                        <FormField
                          key={f.key}
                          label={`${f.label}${f.pct ? " %" : ""}`}
                          type="number"
                          step={0.01}
                          value={year[f.key]}
                          onChange={(v) => setYear({ ...year, [f.key]: Number(v) || 0 })}
                          disabled={ro}
                        />
                      ))}
                      {g.title.startsWith("Loans") &&
                        (["plan1", "plan2", "plan4", "plan5"] as const).map((p) => (
                          <FormField
                            key={p}
                            label={`Student Loan ${p.replace("plan", "Plan ")}`}
                            type="number"
                            value={year.student_loan_thresholds[p] ?? ""}
                            onChange={(v) => setYear({ ...year, student_loan_thresholds: { ...year.student_loan_thresholds, [p]: Number(v) || 0 } })}
                            disabled={ro}
                          />
                        ))}
                    </Section>
                  ))}
                  <Section title="Scottish Income Tax (S codes)" icon="tabler:receipt-tax" description="Taxable income bands above the allowance; the last band has no limit.">
                    {year.scottish_bands.map((b, i) => (
                      <div key={i} className={fieldRowClass}>
                        <label className={labelClass}>Band {i + 1}</label>
                        <div className="grid min-w-0 grid-cols-2 gap-2 sm:col-span-2">
                          <input
                            aria-label={`Band ${i + 1} up to`}
                            type="number"
                            value={b.upTo ?? ""}
                            placeholder="No limit"
                            disabled={ro}
                            onChange={(e) =>
                              setYear({
                                ...year,
                                scottish_bands: year.scottish_bands.map((x, n) => (n === i ? { ...x, upTo: e.target.value === "" ? null : Number(e.target.value) } : x)),
                              })
                            }
                            className={`${inputClass} tabular-nums`}
                          />
                          <input
                            aria-label={`Band ${i + 1} rate`}
                            type="number"
                            step="0.01"
                            value={b.rate}
                            disabled={ro}
                            onChange={(e) =>
                              setYear({ ...year, scottish_bands: year.scottish_bands.map((x, n) => (n === i ? { ...x, rate: Number(e.target.value) || 0 } : x)) })
                            }
                            className={`${inputClass} tabular-nums`}
                          />
                        </div>
                      </div>
                    ))}
                  </Section>
                </div>
              </div>
            )}
          </RecordTabs>
        </EmployeeFormLook>
      )}
    </div>
  );
}
