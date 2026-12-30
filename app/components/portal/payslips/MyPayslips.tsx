// app/components/portal/payslips/MyPayslips.tsx
// Employee Portal › My Payslips: payslips released by Payroll (generated for a posted period), newest first.

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import { cardClass, fetchData } from "@/app/components/hr/leaves/leaveUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { ErrorNote, money, periodText, shortDate } from "@/app/components/hr/payroll/payrollUi";
import type { PayslipSummary } from "@/types/hr/payroll";

export default function MyPayslips() {
  const { slug } = useParams<{ slug: string }>();
  const { data, error } = useSWR<{ payslips: PayslipSummary[]; currency: string }, Error>("/api/me/payslips", fetchData);
  const cur = data?.currency ?? "GBP";
  const latest = data?.payslips[0];

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Employee Portal" }, { label: "My Payslips" }]} />
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <Icon icon="tabler:file-invoice" className="text-[26px]" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">My Payslips</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Your payslips appear here once payroll has generated them. Open one to view or download the PDF.</p>
        </div>
      </div>
      <ErrorNote message={error?.message} />

      {latest && (
        <Link href={`/${slug}/portal/payslips/${latest.id}`} className={`${cardClass} block p-4 hover:border-emerald-300`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Latest payslip</p>
          <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{money(latest.net_pay, cur)}</p>
              <p className="text-sm text-slate-500">
                net pay · {periodText(latest.period_start, latest.period_end)} · paid {shortDate(latest.pay_date)}
              </p>
            </div>
            <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-400">Open →</span>
          </div>
        </Link>
      )}

      <section className={`${cardClass} min-w-0 overflow-x-auto`}>
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/50">
            <tr className="text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th className="px-4 py-2">Pay date</th>
              <th className="px-4 py-2">Period</th>
              <th className="px-4 py-2 text-right">Gross</th>
              <th className="px-4 py-2 text-right">Tax</th>
              <th className="px-4 py-2 text-right">NI</th>
              <th className="px-4 py-2 text-right">Net pay</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.payslips ?? []).map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-2">{shortDate(p.pay_date)}</td>
                <td className="px-4 py-2">{periodText(p.period_start, p.period_end)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{money(p.gross_pay, cur)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{money(p.income_tax, cur)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{money(p.employee_ni, cur)}</td>
                <td className="px-4 py-2 text-right font-semibold tabular-nums">{money(p.net_pay, cur)}</td>
                <td className="px-4 py-2 text-right">
                  <Link href={`/${slug}/portal/payslips/${p.id}`} className="font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
                    View
                  </Link>
                </td>
              </tr>
            ))}
            {data && data.payslips.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  No payslips yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
