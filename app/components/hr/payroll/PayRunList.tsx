// app/components/hr/payroll/PayRunList.tsx
// Payroll › Pay Runs: every pay run, all tax years.

"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { PAY_RUN_STATUS_OPTIONS } from "@/lib/constants/table-configs/payroll";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { FilterValue } from "@/types/table";

import PayRunTable from "./PayRunTable";
import { PageTitle, lookCardClass, lookPageButtonClass } from "./payrollUi";

export default function PayRunList() {
  const { slug } = useParams<{ slug: string }>();
  const { can } = usePermissions();
  const [filters, setFilters] = useState<FilterValue>({});
  const [total, setTotal] = useState<number | null>(null);
  const status = filters.status?.value;

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR" }, { label: "Payroll", href: `/${slug}/hr/payroll` }, { label: "Pay Runs" }]} />
      <PageTitle
        title="Pay Runs"
        subtitle="Every pay run: calculate, approve, post and pay."
        actions={
          can("hr_payroll.create") && (
            <Link href={`/${slug}/hr/payroll/runs/new`} className={lookPageButtonClass}>
              <Icon icon="tabler:plus" className="text-base" />
              New Pay Run
            </Link>
          )
        }
      />
      <section className={`${lookCardClass} min-w-0`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:calendar-dollar" className="text-xl text-emerald-700 dark:text-emerald-400" />
            Pay Runs
            {total !== null && <span className="font-semibold text-slate-500">({total.toLocaleString("en-GB")})</span>}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {PAY_RUN_STATUS_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => setFilters(status === o.value ? {} : { status: { type: "select", value: o.value } })}
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  status === o.value
                    ? "bg-emerald-700 text-white"
                    : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <PayRunTable slug={slug} filters={filters} onFiltersChange={setFilters} onTotal={setTotal} />
      </section>
    </div>
  );
}
