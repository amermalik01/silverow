// app/components/hr/payroll/PayslipView.tsx
// A payslip as the employee receives it, laid out for printing (Print → Save as PDF).
// Used by HR (Payroll) and by the Employee Portal (My Payslips).

"use client";

import { Icon } from "@iconify/react";
import useSWR from "swr";

import type { Payslip } from "@/types/hr/payroll";

import { ErrorNote, fetchData, money, outlineButton, periodText, shortDate } from "./payrollUi";

const PENSION: Record<string, string> = {
  none: "",
  relief_at_source: "Relief at source",
  net_pay: "Net pay arrangement",
  salary_sacrifice: "Salary sacrifice",
};

function Lines({ title, rows, currency }: { title: string; rows: { name: string; amount: number; detail?: string }[]; currency: string }) {
  return (
    <div>
      <h3 className="mb-1 border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-wide text-slate-600">{title}</h3>
      {rows.length === 0 ? (
        <p className="py-1 text-sm text-slate-500">None</p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.name}-${i}`}>
                <td className="py-0.5 text-slate-800">
                  {r.name}
                  {r.detail && <span className="ml-1 text-xs text-slate-500">{r.detail}</span>}
                </td>
                <td className="py-0.5 text-right tabular-nums text-slate-900">{money(r.amount, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function PayslipView({ url, backHref }: { url: string; backHref?: string }) {
  const { data: slip, error } = useSWR<Payslip, Error>(url, fetchData<Payslip>);

  if (error) return <ErrorNote message={error.message} />;
  if (!slip) return <div className="mx-auto h-[600px] max-w-3xl animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />;

  const cur = slip.company.currency;
  const item = (kind: string) =>
    slip.items
      .filter((i) => i.kind === kind)
      .map((i) => ({
        name: i.name,
        amount: i.amount,
        detail: i.quantity !== null && i.rate !== null ? `${i.quantity} × ${money(i.rate, cur)}` : i.rate !== null ? `${i.rate}%` : undefined,
      }));

  return (
    <div className="space-y-3">
      <div className="mx-auto flex max-w-3xl justify-end gap-2 print:hidden">
        {backHref && (
          <a href={backHref} className={outlineButton}>
            <Icon icon="tabler:arrow-left" /> Back
          </a>
        )}
        <button type="button" onClick={() => window.print()} className={outlineButton}>
          <Icon icon="tabler:printer" /> Print / Save as PDF
        </button>
      </div>

      <article className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-8 text-slate-900 shadow-sm print:max-w-none print:border-0 print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-emerald-700 pb-4">
          <div>
            <p className="text-lg font-bold">{slip.company.name}</p>
            {slip.company.paye_reference && <p className="text-xs text-slate-500">Employer PAYE reference {slip.company.paye_reference}</p>}
          </div>
          <div className="text-right">
            <p className="text-xl font-bold text-emerald-800">Payslip</p>
            <p className="text-sm text-slate-600">
              {periodText(slip.period_start, slip.period_end)} · paid {shortDate(slip.pay_date)}
            </p>
            <p className="text-xs text-slate-500">
              {slip.run_no} · tax {slip.pay_frequency === "weekly" ? "week" : "month"} {slip.tax_period}
            </p>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-x-6 gap-y-1 border-b border-slate-200 py-4 text-sm sm:grid-cols-4">
          {[
            ["Employee", slip.employee_name],
            ["Employee ID", slip.employee_code ?? "—"],
            ["Department", slip.department_name ?? "—"],
            ["Job title", slip.job_title ?? "—"],
            ["NI number", slip.ni_number ?? "—"],
            ["Tax code", `${slip.tax_code}${slip.week1_month1 ? " (W1/M1)" : ""}`],
            ["NI category", slip.ni_category],
            ["Payment", slip.payment_method === "bank" ? `Bank${slip.bank_account_no ? ` ****${slip.bank_account_no.slice(-4)}` : ""}` : slip.payment_method],
          ].map(([label, value]) => (
            <div key={label}>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
              <p className="font-medium">{value}</p>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 gap-6 py-4 sm:grid-cols-2">
          <Lines title="Payments" rows={item("earning")} currency={cur} />
          <Lines title="Deductions" rows={item("deduction")} currency={cur} />
        </section>

        <section className="grid grid-cols-1 gap-6 border-t border-slate-200 py-4 sm:grid-cols-2">
          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span>Gross pay</span>
              <span className="tabular-nums">{money(slip.gross_pay, cur)}</span>
            </div>
            <div className="flex justify-between">
              <span>Total deductions</span>
              <span className="tabular-nums">{money(slip.gross_pay - slip.net_pay, cur)}</span>
            </div>
            <div className="mt-2 flex justify-between rounded-lg bg-emerald-50 px-3 py-2 text-base font-bold text-emerald-900">
              <span>Net pay</span>
              <span className="tabular-nums">{money(slip.net_pay, cur)}</span>
            </div>
          </div>
          <div>
            <h3 className="mb-1 border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-wide text-slate-600">This tax year to date</h3>
            <table className="w-full text-sm">
              <tbody>
                {[
                  ["Taxable pay", slip.ytd_taxable],
                  ["Income tax", slip.ytd_tax],
                  ["Employee NI", slip.ytd_employee_ni],
                  ["Pension", slip.ytd_employee_pension],
                  ["Student loans", slip.ytd_student_loan],
                  ["Net pay", slip.ytd_net],
                ].map(([label, value]) => (
                  <tr key={label as string}>
                    <td className="py-0.5">{label}</td>
                    <td className="py-0.5 text-right tabular-nums">{money(value as number, cur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="border-t border-slate-200 pt-3 text-xs text-slate-500">
          Employer contributions this period: NI {money(slip.employer_ni, cur)}
          {slip.employer_pension ? ` · pension ${money(slip.employer_pension, cur)}` : ""}
          {PENSION[slip.pension_scheme] ? ` · pension scheme: ${PENSION[slip.pension_scheme]}` : ""}
          {slip.notes && <p className="mt-1 text-slate-700">{slip.notes}</p>}
        </footer>
      </article>
    </div>
  );
}
