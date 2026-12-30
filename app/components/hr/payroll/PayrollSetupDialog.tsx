// app/components/hr/payroll/PayrollSetupDialog.tsx
// Payroll Setup: usual pay frequency and day, employer references and the G/L accounts the
// month-end journal posts to.

"use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PAYROLL_ACCOUNT_KEYS, type PayrollAccountKey, type PayrollAccountRef, type PayrollSettings, type PayrollSettingsPage } from "@/types/hr/payroll";

import AccountPicker from "./AccountPicker";
import { ErrorNote, PAYROLL_API, errorText, fetchData, fieldRowClass, inputClass, labelClass, sendJson } from "./payrollUi";

const ACCOUNT_FIELDS: { key: PayrollAccountKey; label: string; side: "Dr" | "Cr"; hint: string; required?: boolean }[] = [
  { key: "wages_account_id", label: "Salaries & Wages", side: "Dr", hint: "Gross pay of every employee.", required: true },
  { key: "employer_ni_account_id", label: "Employer NI Expense", side: "Dr", hint: "Needed when employer NI is entered." },
  { key: "employer_pension_account_id", label: "Employer Pension Expense", side: "Dr", hint: "Needed when employer pension is entered." },
  { key: "paye_liability_account_id", label: "PAYE Tax Payable", side: "Cr", hint: "PAYE tax owed to HMRC.", required: true },
  { key: "ni_liability_account_id", label: "National Insurance Payable", side: "Cr", hint: "Employee and employer NI owed to HMRC. Leave empty to post NI to PAYE Tax Payable." },
  { key: "pension_liability_account_id", label: "Pension Payable", side: "Cr", hint: "Employer pension owed to the pension provider." },
  { key: "deductions_account_id", label: "Other Deductions Payable", side: "Cr", hint: "Needed when other deductions are entered." },
  { key: "net_pay_account_id", label: "Payroll Accrual / Net Payable", side: "Cr", hint: "Net pay owed to employees until it is paid.", required: true },
];

export default function PayrollSetupDialog({
  open,
  onClose,
  onSaved,
  canEdit,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  canEdit: boolean;
}) {
  const [settings, setSettings] = useState<PayrollSettings | null>(null);
  const [accounts, setAccounts] = useState<Partial<Record<PayrollAccountKey, PayrollAccountRef>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetchData<PayrollSettingsPage>(`${PAYROLL_API}/settings`)
      .then((page) => {
        if (cancelled) return;
        setSettings(page.settings);
        setAccounts(page.accounts);
        setError(null);
      })
      .catch((e) => !cancelled && setError(errorText(e, "Could not load Payroll Setup.")));
    return () => {
      cancelled = true;
    };
  }, [open]);

  const save = async () => {
    if (!settings || saving) return;
    setSaving(true);
    setError(null);
    try {
      const body = { ...settings, ...Object.fromEntries(PAYROLL_ACCOUNT_KEYS.map((k) => [k, accounts[k]?.id ?? null])) };
      await sendJson(`${PAYROLL_API}/settings`, "PUT", body);
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e, "Could not save Payroll Setup."));
    } finally {
      setSaving(false);
    }
  };

  const set = <K extends keyof PayrollSettings>(k: K, v: PayrollSettings[K]) => setSettings((s) => (s ? { ...s, [k]: v } : s));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon="tabler:settings" className="text-emerald-700" />
          Payroll Setup
        </DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          The accounts the month-end payroll journal posts to, and the details printed on payslips.
        </DialogDescription>
        <ErrorNote message={error} />

        {!settings ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading…</p>
        ) : (
          <div className="space-y-5">
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Pay details</h3>
              <div className={fieldRowClass}>
                <label className={labelClass}>Usual pay frequency</label>
                <select
                  className={`${inputClass} sm:col-span-2`}
                  value={settings.default_pay_frequency}
                  disabled={!canEdit}
                  onChange={(e) => set("default_pay_frequency", e.target.value as PayrollSettings["default_pay_frequency"])}
                >
                  <option value="monthly">Monthly</option>
                  <option value="weekly">Weekly</option>
                </select>
              </div>
              <div className={fieldRowClass}>
                <label className={labelClass}>Usual pay day (monthly)</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  className={`${inputClass} sm:col-span-2`}
                  value={settings.pay_day}
                  disabled={!canEdit}
                  onChange={(e) => set("pay_day", Number(e.target.value) || 28)}
                />
              </div>
              <div className={fieldRowClass}>
                <label className={labelClass}>Employer PAYE reference</label>
                <input
                  className={`${inputClass} sm:col-span-2`}
                  value={settings.paye_reference ?? ""}
                  placeholder="e.g. 123/AB45678"
                  disabled={!canEdit}
                  onChange={(e) => set("paye_reference", e.target.value)}
                />
              </div>
              <div className={fieldRowClass}>
                <label className={labelClass}>Accounts office reference</label>
                <input
                  className={`${inputClass} sm:col-span-2`}
                  value={settings.accounts_office_reference ?? ""}
                  placeholder="e.g. 123PA00045678"
                  disabled={!canEdit}
                  onChange={(e) => set("accounts_office_reference", e.target.value)}
                />
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">General ledger accounts</h3>
              {ACCOUNT_FIELDS.map((f) => (
                <AccountPicker
                  key={f.key}
                  label={`${f.side} · ${f.label}`}
                  hint={f.hint}
                  required={f.required}
                  disabled={!canEdit}
                  value={accounts[f.key] ?? null}
                  onChange={(a) => setAccounts((cur) => ({ ...cur, [f.key]: a ?? undefined }))}
                />
              ))}
              <p className="text-[11px] text-slate-500">Hover a field for what it is used for. Accounts that aren&apos;t needed for a period&apos;s figures can stay empty.</p>
            </section>
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200">
            {canEdit ? "Cancel" : "Close"}
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => void save()}
              disabled={!settings || saving}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Icon icon={saving ? "tabler:loader-2" : "tabler:device-floppy"} className={saving ? "animate-spin" : ""} />
              Save Setup
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
