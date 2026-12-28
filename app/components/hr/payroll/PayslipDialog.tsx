// app/components/hr/payroll/PayslipDialog.tsx
// One payslip of a pay run: its lines and figures. On a draft run HR can type the basic pay
// (e.g. hourly staff) and add one-off lines (bonus, overtime, a deduction); saving recalculates.

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { PayElement, Payslip, PayslipEditInput } from "@/types/hr/payroll";

import {
  FigureRow,
  PAYROLL_API,
  WarningList,
  errorText,
  fetchData,
  inputClass,
  lookSelectClass,
  money,
  outlineButton,
  periodText,
  sendJson,
  solidButton,
} from "./payrollUi";

type Adhoc = PayslipEditInput["adhoc"][number];

const blankLine = (kind: Adhoc["kind"]): Adhoc => ({
  pay_element_id: null,
  kind,
  name: "",
  quantity: null,
  rate: null,
  amount: 0,
  taxable: kind === "earning",
  niable: kind === "earning",
  pensionable: false,
});

export default function PayslipDialog({
  slug,
  runId,
  payslipId,
  editable,
  elements,
  onClose,
  onSaved,
}: {
  slug: string;
  runId: string;
  payslipId: string;
  editable: boolean;
  elements: PayElement[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [slip, setSlip] = useState<Payslip | null>(null);
  const [basic, setBasic] = useState<string>("");
  const [override, setOverride] = useState(false);
  const [lines, setLines] = useState<Adhoc[]>([]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchData<Payslip>(`${PAYROLL_API}/payslips/${payslipId}`)
      .then((s) => {
        setSlip(s);
        setBasic(String(s.basic_pay));
        setOverride(s.basic_pay_override);
        setNotes(s.notes ?? "");
        setLines(
          s.items
            .filter((i) => i.source === "adhoc")
            .map((i) => ({
              pay_element_id: i.pay_element_id,
              kind: i.kind === "deduction" ? "deduction" : "earning",
              name: i.name,
              quantity: i.quantity,
              rate: i.rate,
              amount: i.amount,
              taxable: i.taxable,
              niable: i.niable,
              pensionable: i.pensionable,
            })),
        );
      })
      .catch((err) => setError(errorText(err, "Could not load the payslip")));
  }, [payslipId]);

  const currency = slip?.company.currency ?? "GBP";
  const setLine = (i: number, patch: Partial<Adhoc>) => setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...patch } : l)));

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const saved = await sendJson<Payslip>(`${PAYROLL_API}/runs/${runId}/payslips/${payslipId}`, "PUT", {
        basic_pay: override ? Number(basic) || 0 : null,
        notes,
        adhoc: lines.filter((l) => l.name.trim()),
      } satisfies PayslipEditInput);
      setSlip(saved);
      onSaved();
    } catch (err) {
      setError(errorText(err, "Could not save the payslip"));
    } finally {
      setSaving(false);
    }
  };

  const shown = slip?.items.filter((i) => editable ? i.source !== "adhoc" : true) ?? [];
  const earnings = shown.filter((i) => i.kind === "earning");
  const deductions = shown.filter((i) => i.kind === "deduction");
  const employer = shown.filter((i) => i.kind === "employer");

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon="tabler:file-invoice" className="text-2xl text-emerald-700" />
          {slip ? `${slip.employee_name} · ${slip.run_no}` : "Payslip"}
        </DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          {slip
            ? `${slip.employee_code ?? ""} · ${periodText(slip.period_start, slip.period_end)} · tax code ${slip.tax_code} · NI ${slip.ni_category}`
            : "Loading…"}
        </DialogDescription>

        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        {slip && <WarningList warnings={slip.warnings} />}

        {slip && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Payments</h4>
              {earnings.map((i) => (
                <FigureRow key={i.id} label={i.name} value={money(i.amount, currency)} />
              ))}
              {editable && (
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <label className="mb-2 flex items-center gap-2 text-sm text-slate-800 dark:text-slate-300">
                    <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} className="h-4 w-4 accent-emerald-700" />
                    Type the basic pay for this period
                  </label>
                  {override && (
                    <input type="number" step="0.01" value={basic} onChange={(e) => setBasic(e.target.value)} className={`${inputClass} tabular-nums`} />
                  )}
                </div>
              )}
              <h4 className="pt-1 text-sm font-bold text-slate-900 dark:text-slate-100">Deductions</h4>
              {deductions.length ? deductions.map((i) => <FigureRow key={i.id} label={i.name} value={money(i.amount, currency)} />) : <p className="text-sm text-slate-500">None</p>}
              <h4 className="pt-1 text-sm font-bold text-slate-900 dark:text-slate-100">Paid by the employer</h4>
              {employer.length ? employer.map((i) => <FigureRow key={i.id} label={i.name} value={money(i.amount, currency)} />) : <p className="text-sm text-slate-500">None</p>}
            </div>

            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
                <FigureRow label="Gross pay" value={money(slip.gross_pay, currency)} />
                <FigureRow label="Taxable pay" value={money(slip.taxable_pay, currency)} />
                <FigureRow label="Income tax" value={money(slip.income_tax, currency)} />
                <FigureRow label="Employee NI" value={money(slip.employee_ni, currency)} />
                <FigureRow label="Pension" value={money(slip.employee_pension, currency)} />
                <FigureRow label="Student loans" value={money(slip.student_loan, currency)} />
                <FigureRow label="Other deductions" value={money(slip.other_deductions, currency)} />
                <FigureRow label="Net pay" value={money(slip.net_pay, currency)} strong />
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Year to date</p>
                <FigureRow label="Gross" value={money(slip.ytd_gross, currency)} />
                <FigureRow label="Tax" value={money(slip.ytd_tax, currency)} />
                <FigureRow label="Employee NI" value={money(slip.ytd_employee_ni, currency)} />
                <FigureRow label="Net" value={money(slip.ytd_net, currency)} />
              </div>
            </div>
          </div>
        )}

        {slip && editable && (
          <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">One-off lines on this payslip</h4>
              <div className="flex gap-2">
                <button type="button" onClick={() => setLines((ls) => [...ls, blankLine("earning")])} className={outlineButton}>
                  <Icon icon="tabler:plus" /> Payment
                </button>
                <button type="button" onClick={() => setLines((ls) => [...ls, blankLine("deduction")])} className={outlineButton}>
                  <Icon icon="tabler:minus" /> Deduction
                </button>
              </div>
            </div>
            {lines.length === 0 && <p className="text-xs text-slate-500">A bonus, overtime or a one-off deduction for this period only.</p>}
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-1 items-center gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-12 dark:bg-slate-800/50">
                <select
                  aria-label="Pay element"
                  value={l.pay_element_id ?? ""}
                  onChange={(e) => {
                    const el = elements.find((x) => x.id === e.target.value);
                    setLine(i, el
                      ? { pay_element_id: el.id, name: el.name, kind: el.kind, taxable: el.taxable, niable: el.niable, pensionable: el.pensionable, amount: l.amount || el.default_amount }
                      : { pay_element_id: null });
                  }}
                  className={`${lookSelectClass} sm:col-span-3`}
                >
                  <option value="">{l.kind === "earning" ? "Other payment" : "Other deduction"}</option>
                  {elements.filter((x) => x.is_active && x.kind === l.kind).map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </select>
                <input aria-label="Name" value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} placeholder="Name on the payslip" className={`${inputClass} sm:col-span-3`} />
                <input aria-label="Amount" type="number" step="0.01" value={l.amount} onChange={(e) => setLine(i, { amount: Number(e.target.value) })} className={`${inputClass} tabular-nums sm:col-span-2`} />
                <div className="flex flex-wrap gap-2 text-xs text-slate-700 sm:col-span-3 dark:text-slate-300">
                  {(["taxable", "niable", "pensionable"] as const).map((flag) => (
                    <label key={flag} className="flex items-center gap-1" title={l.kind === "deduction" && flag !== "pensionable" ? `Taken before ${flag === "taxable" ? "tax" : "NI"}` : undefined}>
                      <input type="checkbox" checked={l[flag]} onChange={(e) => setLine(i, { [flag]: e.target.checked })} className="h-3.5 w-3.5 accent-emerald-700" />
                      {flag === "taxable" ? (l.kind === "deduction" ? "Pre-tax" : "Tax") : flag === "niable" ? (l.kind === "deduction" ? "Pre-NI" : "NI") : "Pension"}
                    </label>
                  ))}
                </div>
                <button type="button" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))} className="justify-self-end text-slate-400 hover:text-rose-600 sm:col-span-1">
                  <Icon icon="tabler:trash" className="text-lg" />
                </button>
              </div>
            ))}
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Note on the payslip (optional)" className={`${inputClass} h-auto py-1.5`} />
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          {slip && (
            <Link href={`/${slug}/hr/payroll/payslips/${slip.id}`} target="_blank" className={outlineButton}>
              <Icon icon="tabler:printer" /> Print / PDF
            </Link>
          )}
          <button type="button" onClick={onClose} disabled={saving} className={outlineButton}>
            Close
          </button>
          {editable && (
            <button type="button" onClick={() => void save()} disabled={saving || !slip} className={solidButton}>
              {saving ? "Recalculating…" : "Save & recalculate"}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
