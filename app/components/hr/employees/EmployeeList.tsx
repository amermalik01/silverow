// app/components/hr/employees/EmployeeList.tsx
//
// Employees: HR dashboard (default) and the employee listing (?view=list),
// in the same layout as the parties module.

"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { ColumnConfig, FetchParams, FetchResponse } from "@/types/table";
import { DataTable } from "@/app/components/DataTable/DataTable";
import { getEmployeeCellRenderers } from "./EmployeeCellRenderers";
import EmployeeDashboard from "./EmployeeDashboard";
import { Employee } from "@/types/hr/employee";

type Props = {
  slug: string;
};

type StatusFilter = "active" | "inactive";

export default function EmployeeList({ slug }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const basePath = `/${slug}/hr/employees`;

  const isList = searchParams.get("view") === "list";
  const [status, setStatus] = useState<StatusFilter>("active");

  const changeView = useCallback(
    (next: "list" | "dashboard") => {
      const query = new URLSearchParams(searchParams.toString());
      if (next === "list") query.set("view", "list");
      else query.delete("view");
      const qs = query.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const cellRenderers = getEmployeeCellRenderers(slug);

  const renderRowCell = (row: Employee, columnKey: string) => {
    const renderer = cellRenderers[columnKey as keyof typeof cellRenderers];
    return renderer ? renderer(row) : undefined;
  };

  const fetchEmployees = useCallback(
    async (params: FetchParams): Promise<FetchResponse<Employee>> => {
      const res = await fetch("/api/hr/employees/listings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...params, status }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Could not load employees (${res.status})`);
      }
      return res.json();
    },
    [status],
  );

  const columnsConfigApi = {
    get: async (moduleKey: string): Promise<ColumnConfig[]> => {
      const res = await fetch(`/api/table-config?moduleKey=${moduleKey}`);
      return res.json();
    },
    save: async (moduleKey: string, configs: ColumnConfig[]): Promise<void> => {
      await fetch("/api/table-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moduleKey, configs }),
      });
    },
    reset: async (moduleKey: string): Promise<ColumnConfig[]> => {
      await fetch(`/api/table-config/reset?moduleKey=${moduleKey}`, {
        method: "POST",
      });
      const res = await fetch(`/api/table-config?moduleKey=${moduleKey}`);
      return res.json();
    },
  };

  const primaryButton =
    "flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900";

  const pill = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition-all duration-200 ${
      active
        ? "bg-[#d5e2d2] font-semibold text-[#36543b] shadow-sm dark:bg-[#45634a] dark:text-white"
        : "text-[#6b806c] hover:bg-[#e1eadf] hover:text-[#36543b] dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
    }`;

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          { label: "Employees", href: basePath },
          { label: isList ? "List" : "Dashboard" },
        ]}
      />

      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
            {isList ? "Employees List" : "HR Dashboard"}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Employee profiles, departments, designations and user access.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => changeView(isList ? "dashboard" : "list")}
            className={primaryButton}
          >
            <Icon
              icon={isList ? "tabler:layout-dashboard" : "tabler:list-details"}
              className="h-4.5 w-4.5 text-white"
            />
            {isList ? "Dashboard" : "Employees List"}
          </button>
          <Link href={`${basePath}/new`} className={primaryButton}>
            <Icon icon="tabler:user-plus" className="text-base" />
            New Employee
          </Link>
        </div>
      </div>

      {!isList ? (
        <EmployeeDashboard slug={slug} onShowList={() => changeView("list")} />
      ) : (
        <div className="space-y-3">
          {/* <div className="flex w-fit items-center gap-1 rounded-xl border border-[#d5e2d2] bg-[#eef3ec] p-1 text-xs dark:border-slate-700 dark:bg-slate-800">
            <button type="button" onClick={() => setStatus("active")} className={pill(status === "active")}>
              <Icon icon="tabler:user-check" className="h-3.5 w-3.5" />
              Active
            </button>
            <button type="button" onClick={() => setStatus("inactive")} className={pill(status === "inactive")}>
              <Icon icon="tabler:user-off" className="h-3.5 w-3.5" />
              Inactive
            </button>
          </div> */}

          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
            <DataTable<Employee>
              key={status}
              moduleKey="hr_employees"
              fetchApi={fetchEmployees}
              columnsConfigApi={columnsConfigApi}
              renderRowCell={renderRowCell}
              enableRowSelection={true}
              rowKey="id"
            />
          </div>
        </div>
      )}
    </div>
  );
}
