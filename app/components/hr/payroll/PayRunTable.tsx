// app/components/hr/payroll/PayRunTable.tsx
// Pay runs in the shared DataTable (Payroll dashboard and the Pay Runs page).

"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import { createColumnsConfigApi } from "@/app/components/DataTable/columnsConfigApi";
import { DataTable } from "@/app/components/DataTable/DataTable";
import { PAY_FREQUENCY_OPTIONS, PAY_RUN_STATUS_OPTIONS } from "@/lib/constants/table-configs/payroll";
import type { PayRun, PayRunPage } from "@/types/hr/payroll";
import type { FetchParams, FetchResponse, FilterValue } from "@/types/table";

import { ErrorNote, PAYROLL_API, RunStatusChip, fetchData, frequencyLabel, money, periodText, shortDate } from "./payrollUi";

const iconLink =
  "flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-emerald-50 hover:text-emerald-800 dark:hover:bg-slate-800 dark:hover:text-emerald-300";

export const runsByStatus = (status: string): FilterValue => ({ status: { type: "select", value: status } });

export default function PayRunTable({
  slug,
  taxYear,
  filters,
  onFiltersChange,
  refreshKey = 0,
  onTotal,
}: {
  slug: string;
  /** Only this tax year (dashboard); all years when not given. */
  taxYear?: string;
  filters?: FilterValue;
  onFiltersChange?: (f: FilterValue) => void;
  refreshKey?: number;
  onTotal?: (n: number) => void;
}) {
  const [error, setError] = useState("");

  const fetchRuns = useCallback(
    async (params: FetchParams): Promise<FetchResponse<PayRun>> => {
      const q = new URLSearchParams({ search: params.search ?? "", page: String(params.page ?? 1), pageSize: String(params.pageSize ?? 20) });
      if (taxYear) q.set("tax_year", taxYear);
      if (params.sortBy) {
        q.set("sort", params.sortBy);
        q.set("dir", params.sortOrder?.toLowerCase() === "asc" ? "asc" : "desc");
      }
      const columns = Object.fromEntries(Object.entries(params.filters ?? {}).filter(([k]) => k !== "actions"));
      q.set("columns", JSON.stringify(columns));
      try {
        const page = await fetchData<PayRunPage>(`${PAYROLL_API}/runs?${q}&v=${refreshKey}`);
        setError("");
        onTotal?.(page.total);
        return { data: page.rows, totalRecords: page.total };
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the pay runs");
        throw err;
      }
    },
    [taxYear, refreshKey, onTotal],
  );

  const columnsConfigApi = useMemo(
    () => createColumnsConfigApi({ status: PAY_RUN_STATUS_OPTIONS, pay_frequency: PAY_FREQUENCY_OPTIONS }),
    [],
  );

  const renderCell = (run: PayRun, key: string): ReactNode => {
    const href = `/${slug}/hr/payroll/runs/${run.id}`;
    switch (key) {
      case "run_no":
        return (
          <Link href={href} className="font-mono text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
            {run.run_no}
          </Link>
        );
      case "pay_frequency":
        return <span className="text-slate-600 dark:text-slate-400">{frequencyLabel(run.pay_frequency)}</span>;
      case "period":
        return <span className="whitespace-nowrap text-black dark:text-slate-300">{periodText(run.period_start, run.period_end)}</span>;
      case "pay_date":
        return <span className="whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400">{shortDate(run.pay_date)}</span>;
      case "tax_period":
        return (
          <span className="text-slate-600 dark:text-slate-400">
            {run.pay_frequency === "weekly" ? "Week" : "Month"} {run.tax_period}
          </span>
        );
      case "employee_count":
        return <span className="tabular-nums text-black dark:text-slate-300">{run.employee_count}</span>;
      case "total_gross":
        return <span className="font-medium tabular-nums text-slate-800 dark:text-slate-200">{money(run.total_gross, run.currency)}</span>;
      case "total_net":
        return <span className="font-medium tabular-nums text-slate-800 dark:text-slate-200">{money(run.total_net, run.currency)}</span>;
      case "total_employer_cost":
        return <span className="tabular-nums text-slate-600 dark:text-slate-400">{money(run.total_employer_cost, run.currency)}</span>;
      case "status":
        return (
          <span className="flex items-center gap-1.5">
            <RunStatusChip status={run.status} />
            {run.warning_count > 0 && run.status === "draft" && (
              <span title={`${run.warning_count} payslip(s) to check`} className="text-amber-600">
                <Icon icon="tabler:alert-triangle" />
              </span>
            )}
          </span>
        );
      case "actions":
        return (
          <span className="flex items-center gap-1">
            <Link href={href} title="Open" aria-label={`Open ${run.run_no}`} className={iconLink}>
              <Icon icon="tabler:eye" className="text-base" />
            </Link>
          </span>
        );
      default:
        return <span className="text-slate-400">—</span>;
    }
  };

  return (
    <div>
      {error && (
        <div className="m-3">
          <ErrorNote message={error} />
        </div>
      )}
      <DataTable<PayRun>
        moduleKey="hr_pay_runs"
        fetchApi={fetchRuns}
        columnsConfigApi={columnsConfigApi}
        renderRowCell={renderCell}
        showStatusToggle={false}
        filters={filters}
        onFiltersChange={onFiltersChange}
        rowKey="id"
      />
    </div>
  );
}
