// app/components/hr/expenses/ByEmployeeTab.tsx
// What each person claimed in the year. The figures are already on the page, so the table works from them.

"use client";

import { useCallback, useMemo, type ReactNode } from "react";

import { createColumnsConfigApi } from "@/app/components/DataTable/columnsConfigApi";
import { DataTable } from "@/app/components/DataTable/DataTable";
import { TableAction } from "@/app/components/expenses/ClaimTable";
import { initials, personStyle } from "@/app/components/hr/leaves/leaveUi";
import { formatMoney } from "@/lib/hr/expense-policy";
import type { EmployeeExpenses, ExpenseSummary } from "@/types/hr/expense";
import type { FetchParams, FetchResponse } from "@/types/table";

const cellValue = (row: EmployeeExpenses, key: string): string | number =>
  (row as unknown as Record<string, string | number | null>)[key] ?? "";

/** Search, column filters, sorting and paging over rows that are already loaded. */
function pageOf(rows: EmployeeExpenses[], params: FetchParams): FetchResponse<EmployeeExpenses> {
  const has = (value: string | number, text: string) => String(value).toLowerCase().includes(text.trim().toLowerCase());

  const found = rows.filter(
    (row) =>
      (!params.search || [row.employee_name, row.employee_code, row.department_name ?? ""].some((v) => has(v, params.search ?? ""))) &&
      Object.entries(params.filters ?? {}).every(([key, f]) => {
        const value = cellValue(row, key);
        if (f.type !== "number") return !f.value || has(value, String(f.value));
        return (f.from === undefined || f.from === "" || value >= f.from) && (f.to === undefined || f.to === "" || value <= f.to);
      }),
  );

  const { sortBy } = params;
  if (sortBy) {
    const sign = params.sortOrder?.toLowerCase() === "desc" ? -1 : 1;
    found.sort((a, b) => sign * String(cellValue(a, sortBy)).localeCompare(String(cellValue(b, sortBy)), "en", { numeric: true }));
  }

  const size = params.pageSize ?? 20;
  const start = ((params.page ?? 1) - 1) * size;
  return { data: found.slice(start, start + size), totalRecords: found.length };
}

export default function ByEmployeeTab({ summary, onPick }: { summary: ExpenseSummary | undefined; onPick: (name: string) => void }) {
  const rows = summary?.byEmployee;
  const fetchRows = useCallback(async (params: FetchParams) => pageOf(rows ?? [], params), [rows]);
  const columnsConfigApi = useMemo(() => createColumnsConfigApi(), []);

  if (!summary) return <div className="m-4 h-48 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />;

  const renderCell = (row: EmployeeExpenses, key: string): ReactNode => {
    switch (key) {
      case "employee_name":
        return (
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${personStyle(row.employee_id).soft}`}
            >
              {initials(row.employee_name)}
            </span>
            <span className="truncate font-medium text-slate-900 dark:text-slate-100">{row.employee_name}</span>
          </span>
        );
      case "employee_code":
        return <span className="font-mono text-xs font-semibold">{row.employee_code || "—"}</span>;
      case "waiting":
      case "to_pay":
      case "reimbursed":
      case "spent":
        return (
          <span className={`tabular-nums ${key === "spent" ? "font-semibold text-slate-900 dark:text-slate-100" : ""}`}>
            {row[key] ? formatMoney(row[key], summary.currency) : "—"}
          </span>
        );
      case "actions":
        return <TableAction label={`Show claims of ${row.employee_name}`} icon="tabler:eye" onClick={() => onPick(row.employee_name)} />;
      default:
        return cellValue(row, key) || "—";
    }
  };

  return (
    <DataTable<EmployeeExpenses>
      moduleKey="hr_expense_employees"
      fetchApi={fetchRows}
      columnsConfigApi={columnsConfigApi}
      renderRowCell={renderCell}
      showStatusToggle={false}
      rowKey="employee_id"
    />
  );
}
