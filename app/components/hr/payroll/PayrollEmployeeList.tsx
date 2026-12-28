// app/components/hr/payroll/PayrollEmployeeList.tsx
// Payroll › Employees: everyone in the user's HR scope with their payroll set-up.

"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";

import { createColumnsConfigApi } from "@/app/components/DataTable/columnsConfigApi";
import { DataTable } from "@/app/components/DataTable/DataTable";
import { initials, personStyle } from "@/app/components/hr/leaves/leaveUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { PAY_FREQUENCY_OPTIONS, PENSION_SCHEME_OPTIONS } from "@/lib/constants/table-configs/payroll";
import { NI_CATEGORIES } from "@/lib/hr/payroll/paye";
import type { PayrollEmployeePage, PayrollEmployeeRow } from "@/types/hr/payroll";
import type { FetchParams, FetchResponse, FilterValue } from "@/types/table";

import { ErrorNote, PAYROLL_API, PENSION_LABEL, PageTitle, fetchData, frequencyLabel, lookCardClass, money, shortDate } from "./payrollUi";

const iconLink =
  "flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-emerald-50 hover:text-emerald-800 dark:hover:bg-slate-800 dark:hover:text-emerald-300";
const Dash = () => <span className="text-slate-400">—</span>;

export default function PayrollEmployeeList() {
  const { slug } = useParams<{ slug: string }>();
  const [filters, setFilters] = useState<FilterValue>({});
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState("");

  const fetchRows = useCallback(async (params: FetchParams): Promise<FetchResponse<PayrollEmployeeRow>> => {
    const q = new URLSearchParams({ search: params.search ?? "", page: String(params.page ?? 1), pageSize: String(params.pageSize ?? 20) });
    q.set("sort", params.sortBy || "employee_code");
    q.set("dir", params.sortOrder?.toLowerCase() === "desc" ? "desc" : "asc");
    q.set("columns", JSON.stringify(Object.fromEntries(Object.entries(params.filters ?? {}).filter(([k]) => k !== "actions"))));
    try {
      const page = await fetchData<PayrollEmployeePage>(`${PAYROLL_API}/employees?${q}`);
      setError("");
      setTotal(page.total);
      return { data: page.rows, totalRecords: page.total };
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the employees");
      throw err;
    }
  }, []);

  const columnsConfigApi = useMemo(
    () =>
      createColumnsConfigApi({
        pay_frequency: PAY_FREQUENCY_OPTIONS,
        pension_scheme: PENSION_SCHEME_OPTIONS,
        ni_category: NI_CATEGORIES.map((c) => ({ value: c, label: c })),
        payroll_enabled: [
          { value: "yes", label: "On payroll" },
          { value: "no", label: "Not on payroll" },
        ],
        status: [
          { value: "active", label: "Active" },
          { value: "inactive", label: "Inactive" },
          { value: "terminated", label: "Terminated" },
        ],
      }),
    [],
  );

  const renderCell = (r: PayrollEmployeeRow, key: string): ReactNode => {
    const href = `/${slug}/hr/payroll/employees/${r.id}`;
    switch (key) {
      case "employee_code":
        return (
          <Link href={href} className="font-mono text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
            {r.employee_code ?? "—"}
          </Link>
        );
      case "name":
        return (
          <Link href={href} className="group flex min-w-0 items-center gap-2">
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${personStyle(r.id).soft}`}>
              {initials(r.name)}
            </span>
            <span className="truncate font-medium text-slate-900 group-hover:text-emerald-700 group-hover:underline dark:text-slate-100">{r.name}</span>
          </Link>
        );
      case "department_name":
        return r.department_name ? <span className="text-slate-600 dark:text-slate-400">{r.department_name}</span> : <Dash />;
      case "job_title":
        return r.job_title ? <span className="text-black dark:text-slate-300">{r.job_title}</span> : <Dash />;
      case "pay_frequency":
        return <span className="text-slate-600 dark:text-slate-400">{frequencyLabel(r.pay_frequency)}</span>;
      case "tax_code":
        return (
          <span className="flex items-center gap-1 font-mono text-xs text-black dark:text-slate-300">
            {r.tax_code}
            {!r.has_profile && (
              <span title="No payroll profile yet: the defaults are used" className="text-amber-600">
                <Icon icon="tabler:alert-circle" />
              </span>
            )}
          </span>
        );
      case "ni_category":
        return <span className="text-black dark:text-slate-300">{r.ni_category}</span>;
      case "pension_scheme":
        return <span className="text-slate-600 dark:text-slate-400">{PENSION_LABEL[r.pension_scheme] ?? r.pension_scheme}</span>;
      case "annual_salary":
        return r.annual_salary === null ? (
          <span className="text-xs text-slate-500">{r.salary_frequency ?? "—"}</span>
        ) : (
          <span className="font-medium tabular-nums text-slate-800 dark:text-slate-200">{money(r.annual_salary)}</span>
        );
      case "last_net_pay":
        return r.last_net_pay === null ? (
          <Dash />
        ) : (
          <span className="tabular-nums text-slate-800 dark:text-slate-200" title={`Paid ${shortDate(r.last_pay_date)}`}>
            {money(r.last_net_pay)}
          </span>
        );
      case "ytd_gross":
        return <span className="tabular-nums text-slate-600 dark:text-slate-400">{money(r.ytd_gross)}</span>;
      case "payroll_enabled":
        return r.payroll_enabled ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            On payroll
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
            Off
          </span>
        );
      case "status":
        return <span className="capitalize text-slate-600 dark:text-slate-400">{r.status}</span>;
      case "actions":
        return (
          <span className="flex items-center gap-1">
            <Link href={href} title="Open" aria-label={`Open ${r.name}`} className={iconLink}>
              <Icon icon="tabler:eye" className="text-base" />
            </Link>
          </span>
        );
      default:
        return <Dash />;
    }
  };

  const onPayroll = filters.payroll_enabled?.value;

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR" }, { label: "Payroll", href: `/${slug}/hr/payroll` }, { label: "Employees" }]} />
      <PageTitle title="Payroll Employees" subtitle="Tax codes, NI letters, student loans, pensions and the pay elements of each employee." />
      <ErrorNote message={error} />
      <section className={`${lookCardClass} min-w-0`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:users" className="text-xl text-emerald-700 dark:text-emerald-400" />
            Employees
            {total !== null && <span className="font-semibold text-slate-500">({total.toLocaleString("en-GB")})</span>}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {[
              { value: "yes", label: "On payroll" },
              { value: "no", label: "Not on payroll" },
            ].map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => setFilters(onPayroll === o.value ? {} : { payroll_enabled: { type: "select", value: o.value } })}
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  onPayroll === o.value ? "bg-emerald-700 text-white" : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <DataTable<PayrollEmployeeRow>
          moduleKey="hr_payroll_employees"
          fetchApi={fetchRows}
          columnsConfigApi={columnsConfigApi}
          renderRowCell={renderCell}
          showStatusToggle={false}
          filters={filters}
          onFiltersChange={setFilters}
          rowKey="id"
        />
      </section>
    </div>
  );
}
