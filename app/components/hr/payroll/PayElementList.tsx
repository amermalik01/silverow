// app/components/hr/payroll/PayElementList.tsx
// Payroll › Pay Elements: allowances, bonuses, overtime and deductions set up once.

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { PayElement } from "@/types/hr/payroll";

import { ErrorNote, PAYROLL_API, PageTitle, fetchData, lookCardClass, lookPageButtonClass, money } from "./payrollUi";

const CALC: Record<string, string> = { fixed: "Fixed amount", percent_of_basic: "% of basic pay", hours: "Hours × rate" };

function Flag({ on, label }: { on: boolean; label: string }) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
        on ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-slate-100 text-slate-400 line-through dark:bg-slate-800"
      }`}
    >
      {label}
    </span>
  );
}

export default function PayElementList() {
  const { slug } = useParams<{ slug: string }>();
  const { can } = usePermissions();
  const { data, error } = useSWR<PayElement[], Error>(`${PAYROLL_API}/elements`, fetchData<PayElement[]>);

  const groups: { kind: PayElement["kind"]; title: string; icon: string }[] = [
    { kind: "earning", title: "Payments", icon: "tabler:circle-plus" },
    { kind: "deduction", title: "Deductions", icon: "tabler:circle-minus" },
  ];

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR" }, { label: "Payroll", href: `/${slug}/hr/payroll` }, { label: "Pay Elements" }]} />
      <PageTitle
        title="Pay Elements"
        subtitle="Allowances, bonuses, overtime and deductions. Give them to employees on their payroll record, or add them to one payslip."
        actions={
          can("hr_payroll.create") && (
            <Link href={`/${slug}/hr/payroll/elements/new`} className={lookPageButtonClass}>
              <Icon icon="tabler:plus" className="text-base" />
              Add Pay Element
            </Link>
          )
        }
      />
      <ErrorNote message={error?.message} />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        {groups.map((g) => {
          const rows = (data ?? []).filter((e) => e.kind === g.kind);
          return (
            <section key={g.kind} className={`${lookCardClass} min-w-0`}>
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                  <Icon icon={g.icon} className="text-xl text-emerald-700 dark:text-emerald-400" />
                  {g.title}
                  {data && <span className="font-semibold text-slate-500">({rows.length})</span>}
                </h3>
              </div>
              {!data ? (
                <div className="m-4 h-32 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              ) : rows.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-slate-500">None yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((e) => (
                    <li key={e.id}>
                      <Link href={`/${slug}/hr/payroll/elements/${e.id}`} className="flex flex-wrap items-center gap-3 px-4 py-2.5 hover:bg-emerald-50/40 dark:hover:bg-slate-800/40">
                        <span className="w-24 shrink-0 font-mono text-xs font-semibold text-emerald-800 dark:text-emerald-400">{e.code}</span>
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-sm font-medium ${e.is_active ? "text-slate-900 dark:text-slate-100" : "text-slate-400 line-through"}`}>{e.name}</span>
                          <span className="text-xs text-slate-500">
                            {CALC[e.calculation]}
                            {e.default_amount ? ` · ${e.calculation === "percent_of_basic" ? `${e.default_amount}%` : money(e.default_amount)}` : ""}
                            {e.gl_account_code ? ` · ${e.gl_account_code}` : ""}
                          </span>
                        </span>
                        <span className="flex gap-1">
                          <Flag on={e.taxable} label={e.kind === "earning" ? "Tax" : "Pre-tax"} />
                          <Flag on={e.niable} label={e.kind === "earning" ? "NI" : "Pre-NI"} />
                          {e.kind === "earning" && <Flag on={e.pensionable} label="Pension" />}
                        </span>
                        <span className="w-24 text-right text-xs text-slate-500">{e.employee_count} employees</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
