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

import { cardClass, fetchData, primaryButtonClass } from "../leaves/leaveUi";
import { jobStatusLabel, renderEmployeeCell } from "./employeeCells";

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

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR" }, { label: "Employees" }]} />

      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:id-badge-2" className="text-[26px]" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Employees</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Manage employee records, departments and employment details.
            </p>
          </div>
        </div>
        {can("employees.create") && (
          <Link href={`/${slug}/hr/employees/new`} className={primaryButtonClass}>
            <Icon icon="tabler:user-plus" className="text-lg" />
            Add Employee
          </Link>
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
      <section className={`${cardClass} min-w-0`}>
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
