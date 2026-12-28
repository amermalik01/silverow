// app/components/hr/employees/EmployeeDashboard.tsx
//
// HR dashboard: headcount KPIs, employees by department / designation,
// recent hires, upcoming birthdays and quick actions.

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import QuickActionsCard from "@/app/components/shared/QuickActionsCard";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import type { KpiTone } from "@/app/components/shared/kpiTones";
import { AttendanceWidget, EmploymentTypeWidget, LeaveWidget } from "./HrDashboardWidgets";

type DashboardData = {
  totals: {
    total: number;
    active: number;
    inactive: number;
    newThisMonth: number;
    departments: number;
  };
  byDepartment: { name: string; count: number }[];
  byEmploymentType?: { name: string; count: number }[];
  byDesignation: { name: string; count: number }[];
  recentHires: {
    id: string;
    employee_code: string | null;
    name: string;
    department_name: string | null;
    designation_name: string | null;
    hire_date: string | null;
  }[];
  upcomingBirthdays: {
    id: string;
    name: string;
    department_name: string | null;
    birthday: string;
    days_until: number;
  }[];
};

type Props = {
  slug: string;
  onShowList: () => void;
};

const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";

const BAR_COLORS = [
  "bg-emerald-600",
  "bg-teal-500",
  "bg-sky-500",
  "bg-violet-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-cyan-500",
  "bg-lime-500",
];

const formatDate = (value?: string | null) => {
  if (!value) return "—";
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

export default function EmployeeDashboard({ slug, onShowList }: Props) {
  const basePath = `/${slug}/hr/employees`;
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/hr/employees/dashboard");
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
        if (!cancelled) setData(body.data);
      } catch (err) {
        if (!cancelled)
          setError(err instanceof Error ? err.message : "Could not load the HR dashboard.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const totals = data?.totals;
  const pctOf = (n: number | undefined) =>
    totals && totals.total > 0 && n !== undefined ? `${Math.round((n / totals.total) * 100)}%` : null;

  const kpis: {
    label: string;
    value: number | undefined;
    icon: string;
    tone: KpiTone;
    aside?: { text: string; hint?: string; tone?: "neutral" | "warn" | "bad" | "good" };
    onClick?: () => void;
    title?: string;
  }[] = [
    {
      label: "Total Employees",
      value: totals?.total,
      icon: "tabler:users",
      tone: "emerald",
      aside: totals ? { text: `${totals.departments} depts`, hint: "departments" } : undefined,
      onClick: onShowList,
      title: "Open the employee list",
    },
    {
      label: "Active",
      value: totals?.active,
      icon: "tabler:user-check",
      tone: "sky",
      aside: pctOf(totals?.active) ? { text: pctOf(totals?.active)!, hint: "of all employees", tone: "good" } : undefined,
    },
    {
      label: "New This Month",
      value: totals?.newThisMonth,
      icon: "tabler:user-plus",
      tone: "violet",
      aside: totals ? { text: "Joined", hint: "this month" } : undefined,
    },
    {
      label: "Inactive",
      value: totals?.inactive,
      icon: "tabler:user-off",
      tone: "rose",
      aside: pctOf(totals?.inactive)
        ? { text: pctOf(totals?.inactive)!, hint: "of all employees", tone: (totals?.inactive ?? 0) > 0 ? "warn" : "neutral" }
        : undefined,
    },
  ];

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50/60 p-10 text-center text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
        <Icon icon="tabler:alert-triangle" className="h-8 w-8" />
        {error}
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900"
        >
          Try again
        </button>
      </div>
    );
  }

  const Bars = ({ rows }: { rows: { name: string; count: number }[] }) => {
    const max = Math.max(1, ...rows.map((r) => r.count));
    if (rows.length === 0)
      return <p className="py-6 text-center text-sm text-slate-400">{loading ? "Loading…" : "No data yet."}</p>;
    return (
      <ul className="space-y-3">
        {rows.map((row, i) => (
          <li key={row.name}>
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="truncate text-slate-700 dark:text-slate-300">{row.name}</span>
              <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{row.count}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className={`h-full rounded-full ${BAR_COLORS[i % BAR_COLORS.length]}`}
                style={{ width: `${(row.count / max) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="space-y-5">
      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <KpiCard
            key={kpi.label}
            tone={kpi.tone}
            icon={kpi.icon}
            label={kpi.label}
            value={kpi.value === undefined ? "—" : kpi.value.toLocaleString("en-GB")}
            aside={kpi.aside}
            onClick={kpi.onClick}
            title={kpi.title}
            loading={loading && !totals}
          />
        ))}
      </div>

      {/* Employees overview donut + attendance */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <EmploymentTypeWidget rows={data?.byEmploymentType ?? []} loading={loading} />
        <div className="xl:col-span-2">
          <AttendanceWidget slug={slug} />
        </div>
      </div>

      {/* Leaves */}
      <LeaveWidget slug={slug} />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {/* Left */}
        <div className="space-y-5 xl:col-span-2">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className={`${cardClass} p-5`}>
              <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <Icon icon="tabler:building" className="h-5 w-5 text-emerald-700" />
                Employees by Department
              </h3>
              <Bars rows={data?.byDepartment ?? []} />
            </section>

            <section className={`${cardClass} p-5`}>
              <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <Icon icon="tabler:id-badge-2" className="h-5 w-5 text-emerald-700" />
                Employees by Designation
              </h3>
              <Bars rows={data?.byDesignation ?? []} />
            </section>
          </div>

          {/* Recent hires */}
          <section className={`${cardClass} overflow-hidden`}>
            <div className="flex items-center justify-between px-5 py-4">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <Icon icon="tabler:user-plus" className="h-5 w-5 text-emerald-700" />
                Recent Hires
              </h3>
              <button
                type="button"
                onClick={onShowList}
                className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 hover:text-emerald-900 dark:text-emerald-400"
              >
                View all
                <Icon icon="tabler:arrow-right" className="h-4 w-4" />
              </button>
            </div>
            <table className="w-full table-fixed text-left text-sm">
              <thead>
                <tr className="bg-emerald-800 text-emerald-50 dark:bg-emerald-900">
                  <th className="w-[38%] px-5 py-2.5 text-[12px] font-semibold">Employee</th>
                  <th className="w-[22%] px-3 py-2.5 text-[12px] font-semibold">Department</th>
                  <th className="w-[22%] px-3 py-2.5 text-[12px] font-semibold">Designation</th>
                  <th className="w-[18%] px-3 py-2.5 text-[12px] font-semibold">Hired</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {(data?.recentHires ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-sm text-slate-400">
                      {loading ? "Loading…" : "No employees yet."}
                    </td>
                  </tr>
                ) : (
                  data!.recentHires.map((e) => (
                    <tr key={e.id} className="hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20">
                      <td className="px-5 py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                            {initials(e.name)}
                          </span>
                          <div className="min-w-0">
                            <Link
                              href={`${basePath}/${e.id}`}
                              className="block truncate font-semibold text-slate-900 hover:text-emerald-700 hover:underline dark:text-slate-100"
                            >
                              {e.name}
                            </Link>
                            <span className="font-mono text-[11px] text-slate-400">{e.employee_code}</span>
                          </div>
                        </div>
                      </td>
                      <td className="truncate px-3 py-2.5 text-slate-600 dark:text-slate-400">{e.department_name || "—"}</td>
                      <td className="truncate px-3 py-2.5 text-slate-600 dark:text-slate-400">{e.designation_name || "—"}</td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600 dark:text-slate-400">{formatDate(e.hire_date)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </div>

        {/* Right */}
        <div className="space-y-5">
          <QuickActionsCard
            actions={[
              { label: "New Employee", icon: "tabler:user-plus", href: `${basePath}/new`, description: "Add an employee profile" },
              { label: "Employees List", icon: "tabler:list-details", href: `${basePath}?view=list`, description: "Browse and filter employees" },
              { label: "Leave Management", icon: "tabler:calendar-plus", href: `/${slug}/hr/leaves`, description: "Requests, balances and calendar" },
              { label: "Attendance", icon: "tabler:clock-check", href: `/${slug}/hr/attendance`, description: "Daily and monthly attendance" },
              { label: "Departments", icon: "tabler:building", href: `/${slug}/hr/departments`, description: "Manage departments" },
              { label: "Designations", icon: "tabler:id-badge-2", href: `/${slug}/hr/designations`, description: "Manage job titles" },
            ]}
          />

          <section className={`${cardClass} p-5`}>
            <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <Icon icon="tabler:cake" className="h-5 w-5 text-pink-500" />
              Upcoming Birthdays
              <span className="text-xs font-normal text-slate-400">(30 days)</span>
            </h3>
            {(data?.upcomingBirthdays ?? []).length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-400 dark:border-slate-700">
                {loading ? "Loading…" : "No birthdays in the next 30 days."}
              </p>
            ) : (
              <ul className="space-y-2">
                {data!.upcomingBirthdays.map((b) => (
                  <li key={b.id}>
                    <Link
                      href={`${basePath}/${b.id}`}
                      className="flex items-center gap-3 rounded-xl border border-slate-200/80 px-3 py-2 transition-colors hover:border-pink-200 hover:bg-pink-50/50 dark:border-slate-800 dark:hover:bg-pink-950/20"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-pink-100 text-[11px] font-bold text-pink-700 dark:bg-pink-950/50 dark:text-pink-300">
                        {initials(b.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{b.name}</span>
                        <span className="block truncate text-[11px] text-slate-500">{b.department_name || "—"}</span>
                      </span>
                      <span className="shrink-0 text-right text-[11px]">
                        <span className="block font-semibold text-pink-700 dark:text-pink-300">
                          {b.days_until === 0 ? "Today 🎉" : b.days_until === 1 ? "Tomorrow" : `In ${b.days_until} days`}
                        </span>
                        <span className="block text-slate-400">{formatDate(b.birthday).slice(0, 6)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
