// app/components/hr/employees/EmployeeList.tsx
//
// Employees page: four stat cards over the shared DataTable (search, column filters, sorting,
// Customise). New joiners are found with the Start Date column filter and leavers with End Date.
// Everything is limited to the user's HR scope.

"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { DataTable } from "@/app/components/DataTable/DataTable";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { EMPLOYEE_STATUS_OPTIONS } from "@/lib/constants/table-configs/Employee";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type {
  EmployeeDirectoryPage,
  EmployeeDirectoryRow,
  EmployeeDirectorySummary,
} from "@/types/hr/employee-directory";
import type {
  ColumnConfig,
  DataTableColumnConfigApi,
  FetchParams,
  FetchResponse,
  FilterValue,
} from "@/types/table";

import { fetchData } from "../leaves/leaveUi";
import { jobStatusLabel, renderEmployeeCell } from "./employeeCells";
import { lookCardClass, lookPageButtonClass } from "./employeeLook";

type Props = { slug: string };

const MODULE_KEY = "hr_employees";

const byStatus = (value: string): FilterValue => ({ status: { type: "select", value } });

/** Column filters in the link, e.g. from the HR Dashboard: ?status=active, ?startFrom=…&startTo=…, ?endFrom=…&endTo=… */
function filtersFromLink(search: URLSearchParams): FilterValue {
  const date = (key: string) => {
    const value = search.get(key) ?? "";
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
  };
  const status = EMPLOYEE_STATUS_OPTIONS.find((o) => o.value === search.get("status"));
  const filters: FilterValue = status ? byStatus(status.value) : {};

  for (const [column, key] of [["start_date", "start"], ["end_date", "end"]]) {
    const from = date(`${key}From`);
    const to = date(`${key}To`);
    if (from || to) filters[column] = { type: "date", from, to };
  }
  return filters;
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export default function EmployeeList({ slug }: Props) {
  const { can } = usePermissions();
  const canEdit = can("employees.edit");
  const searchParams = useSearchParams();

  const [filters, setFilters] = useState<FilterValue>(() => filtersFromLink(new URLSearchParams(searchParams)));
  const [tableError, setTableError] = useState("");
  const [totalRecords, setTotalRecords] = useState<number | null>(null);

  const { data: summary } = useSWR<EmployeeDirectorySummary, Error>(
    "/api/hr/employees/directory/summary",
    fetchData<EmployeeDirectorySummary>,
  );

  const stats = summary?.stats;

  /* ---------------- Table ---------------- */

  const fetchEmployees = useCallback(
    async (params: FetchParams): Promise<FetchResponse<EmployeeDirectoryRow>> => {
      const query = new URLSearchParams({
        search: params.search ?? "",
        page: String(params.page ?? 1),
        pageSize: String(params.pageSize ?? 20),
      });
      if (params.sortBy) {
        query.set("sort", params.sortBy);
        query.set("dir", params.sortOrder?.toLowerCase() === "desc" ? "desc" : "asc");
      }
      if (params.filters) {
        const columns = Object.fromEntries(Object.entries(params.filters).filter(([key]) => key !== "actions"));
        query.set("columns", JSON.stringify(columns));
      }

      try {
        const list = await fetchData<EmployeeDirectoryPage>(`/api/hr/employees/directory?${query}`);
        setTableError("");
        setTotalRecords(list.total);
        return { data: list.rows, totalRecords: list.total };
      } catch (err) {
        setTableError(err instanceof Error ? err.message : "Could not load employees");
        throw err;
      }
    },
    [],
  );

  const jobStatuses = summary?.options.jobStatuses;
  const columnsConfigApi = useMemo<DataTableColumnConfigApi>(() => {
    const load = async (key: string): Promise<ColumnConfig[]> => {
      const res = await fetch(`/api/table-config?moduleKey=${encodeURIComponent(key)}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load the table columns");
      const columns = (await res.json()) as ColumnConfig[];
      // Choices for the drop-down filters aren't kept with saved columns.
      return columns.map((c) => {
        if (c.columnKey === "status") return { ...c, options: EMPLOYEE_STATUS_OPTIONS };
        if (c.columnKey === "job_status") {
          return { ...c, options: (jobStatuses ?? []).map((j) => ({ value: j, label: jobStatusLabel(j) })) };
        }
        return c;
      });
    };

    return {
      get: load,
      save: async (key, configs) => {
        const res = await fetch("/api/table-config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ moduleKey: key, configs }),
        });
        if (!res.ok) throw new Error("Could not save the table columns");
      },
      reset: async (key) => {
        const res = await fetch(`/api/table-config/reset?moduleKey=${encodeURIComponent(key)}`, { method: "POST" });
        if (!res.ok) throw new Error("Could not reset the table columns");
        return load(key);
      },
    };
  }, [jobStatuses]);

  const renderRowCell = useCallback(
    (row: EmployeeDirectoryRow, columnKey: string) => renderEmployeeCell(row, columnKey, slug, canEdit),
    [slug, canEdit],
  );

  const statCards: {
    label: string;
    value: number | undefined;
    icon: string;
    /** Change in %, when there is one to show. */
    change?: number;
    onClick?: () => void;
    hint?: string;
  }[] = [
    {
      label: "Total Employees",
      value: stats?.total,
      icon: "tabler:users-group",
      change: stats?.growthPct || undefined,
      onClick: () => setFilters({}),
      hint: "Show everyone",
    },
    {
      label: "Active",
      value: stats?.active,
      icon: "tabler:user-check",
      onClick: () => setFilters(byStatus("active")),
      hint: "Show active employees",
    },
    {
      label: "On Leave",
      value: stats?.onLeaveToday,
      icon: "tabler:calendar-user",
      onClick: () => setFilters(byStatus("on_leave")),
      hint: "Show who is on leave today",
    },
    { label: "Departments", value: stats?.departments, icon: "tabler:stack-2" },
  ];

  /* The status chosen from a stat card (or the link), shown as a chip above the table */
  const statusValue = filters.status?.value;
  const statusChip = statusValue
    ? (EMPLOYEE_STATUS_OPTIONS.find((o) => o.value === statusValue)?.label ??
      (statusValue === "on_leave" ? "On Leave" : String(statusValue)))
    : null;

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR" }, { label: "Employees" }]} />

      {/* HEADER (Prospects look) */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">Employees List</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Manage employee records, departments and employment details.
          </p>
        </div>
        {can("employees.create") && (
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/${slug}/hr/employees/new`} className={lookPageButtonClass}>
              <Icon icon="tabler:plus" className="text-base" />
              Add Employee
            </Link>
          </div>
        )}
      </div>

      {/* STAT CARDS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((s, index) => (
          <KpiCard
            key={s.label}
            tone={KPI_TONE_ORDER[index]}
            icon={s.icon}
            label={s.label}
            value={String(s.value ?? "—")}
            change={s.change}
            changeLabel="since 1 January"
            onClick={s.onClick}
            title={s.hint}
            loading={s.value === undefined}
          />
        ))}
      </div>

      {tableError && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <Icon icon="tabler:alert-triangle" className="text-lg" />
          {tableError}
        </div>
      )}

      {/* TABLE */}
      <section className={`${lookCardClass} min-w-0`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:users" className="text-xl text-emerald-700 dark:text-emerald-400" />
            Employees
            {totalRecords !== null && (
              <span className="font-semibold text-slate-500">({totalRecords.toLocaleString("en-GB")})</span>
            )}
          </h3>

          {statusChip && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 py-0.5 pl-2.5 pr-1 text-xs font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              Status: {statusChip}
              <button
                type="button"
                onClick={() =>
                  setFilters((current) => {
                    const next = { ...current };
                    delete next.status;
                    return next;
                  })
                }
                title="Remove filter"
                className="rounded-full p-0.5 hover:bg-emerald-100 dark:hover:bg-emerald-900"
              >
                <Icon icon="tabler:x" className="h-3 w-3" />
              </button>
            </span>
          )}
        </div>

        <DataTable<EmployeeDirectoryRow>
          moduleKey={MODULE_KEY}
          fetchApi={fetchEmployees}
          columnsConfigApi={columnsConfigApi}
          renderRowCell={renderRowCell}
          showStatusToggle={false}
          filters={filters}
          onFiltersChange={setFilters}
          rowKey="id"
        />
      </section>
    </div>
  );
}
