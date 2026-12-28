// app/components/portal/benefits/BenefitTable.tsx
// The benefits HR gave me: what each one is, who pays what, and whether it is running.

import { Icon } from "@iconify/react";

import {
  benefitDetailLines,
  benefitInfo,
  benefitName,
  formatContribution,
} from "@/app/components/hr/employees/profile/benefitTypes";
import { StatusChip, formatDate } from "@/app/components/hr/employees/profile/profileUi";
import type { EmployeeBenefit } from "@/types/hr/employee-profile";

import { benefitStatusOn, isExpiringSoon } from "./benefitSummary";

export default function BenefitTable({ benefits, today }: { benefits: EmployeeBenefit[]; today: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="bg-slate-50 text-left text-[13px] font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-300 [&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5">
            <th>Benefit</th>
            <th>Details</th>
            <th>Company Pays</th>
            <th className="text-center">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {benefits.map((b) => {
            const lines = benefitDetailLines(b);
            return (
              <tr key={b.id} className="text-slate-800 dark:text-slate-200 [&>td]:px-3 [&>td]:py-2.5">
                <td>
                  <span className="flex items-center gap-3 whitespace-nowrap font-semibold">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                      <Icon icon={benefitInfo(b.benefit_type).icon} className="text-xl" />
                    </span>
                    {benefitName(b)}
                  </span>
                </td>
                <td className="leading-snug">
                  {lines.length > 0 ? lines.map((line) => <div key={line}>{line}</div>) : "–"}
                  {b.end_date && (
                    <div
                      className={`mt-0.5 text-xs ${isExpiringSoon(b, today) ? "font-semibold text-amber-700 dark:text-amber-400" : "text-slate-500"}`}
                    >
                      {benefitStatusOn(b, today) === "ended" ? "Ended" : "Ends"} {formatDate(b.end_date)}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap tabular-nums">
                  {formatContribution(b.company_contribution, b.company_period, b.currency)}
                  {b.employee_contribution > 0 && (
                    <div className="mt-0.5 text-xs text-slate-500">
                      You pay {formatContribution(b.employee_contribution, b.employee_period, b.currency)}
                    </div>
                  )}
                </td>
                <td className="text-center">
                  <StatusChip status={benefitStatusOn(b, today)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
