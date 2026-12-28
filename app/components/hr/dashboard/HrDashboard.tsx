// app/components/hr/dashboard/HrDashboard.tsx
//
// HR Dashboard for the chosen dates (this year unless changed): stat cards that open the related
// page, employee mix, attendance, leave taken (everyone or one person), what's coming up,
// headcount, the latest changes and quick actions. Everything comes from employees, attendance
// and leave.

"use client";

import { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import type { ApexOptions } from "apexcharts";
import { format, formatDistanceToNowStrict, parseISO } from "date-fns";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import DateRangeFilter from "@/app/components/shared/DateRangeFilter";
import QuickActionsCard from "@/app/components/shared/QuickActionsCard";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { rangeForPreset, rangeName, type DateRange } from "@/lib/date-range";
import { formatLeaveDays } from "@/lib/hr/leave-days";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { HrDashboard as HrDashboardData, HrDashboardUpdate } from "@/types/hr/dashboard";

import EmployeePicker from "../EmployeePicker";
import {
  COLOR_STYLES,
  cardClass,
  fetchData,
  initials,
  primaryButtonClass,
  leaveIcon,
} from "../leaves/leaveUi";

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

/** How a headcount bar is labelled under the chart, by the length of its period. */
const HEADCOUNT_LABEL = { day: "d MMM", month: "MMM", year: "yyyy" } as const;

const GREEN_DARK = "#15803d";
const GREEN_MID = "#4ade80";
const GREEN_LIGHT = "#bbf7d0";

const SCOPE_LABEL = {
  company: null,
  department: "Your department",
  own: "Only you",
} as const;

type SectionId = "employees" | "attendance" | "headcount";

/* ------------------------------------------------------------------ */
/* Small pieces                                                         */
/* ------------------------------------------------------------------ */

function Card({
  id,
  title,
  icon,
  action,
  highlight,
  className = "",
  children,
}: {
  id?: string;
  title: React.ReactNode;
  icon: string;
  action?: React.ReactNode;
  highlight?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className={`${cardClass} flex min-w-0 scroll-mt-24 flex-col p-4 transition-shadow duration-500 ${
        highlight ? "ring-2 ring-emerald-500 ring-offset-2 dark:ring-offset-slate-950" : ""
      } ${className}`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
          <Icon icon={icon} className="text-xl text-emerald-700 dark:text-emerald-400" />
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function ViewAll({ href, label = "View all" }: { href: string; label?: string }) {
  return (
    <Link href={href} className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400">
      {label}
    </Link>
  );
}

function Skeleton({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800 ${className}`} />;
}

function Ring({
  series,
  colors,
  labels,
  center,
  sub,
}: {
  series: number[];
  colors: string[];
  labels: string[];
  center: string;
  sub: string;
}) {
  // Plain SVG so the ring is always exactly this size and the centre text sits inside the hole.
  const R = 50;
  const STROKE = 12;
  const C = 2 * Math.PI * R;
  const total = series.reduce((a, b) => a + b, 0);
  let offset = 0;

  return (
    <div className="relative h-[124px] w-[124px] shrink-0">
      <svg viewBox="0 0 124 124" className="h-full w-full -rotate-90">
        <circle
          cx="62"
          cy="62"
          r={R}
          fill="none"
          strokeWidth={STROKE}
          className="stroke-slate-100 dark:stroke-slate-800"
        />
        {total > 0 &&
          series.map((value, i) => {
            if (value <= 0) return null;
            const len = (value / total) * C;
            const seg = (
              <circle
                key={labels[i]}
                cx="62"
                cy="62"
                r={R}
                fill="none"
                stroke={colors[i]}
                strokeWidth={STROKE}
                strokeDasharray={`${len} ${C - len}`}
                strokeDashoffset={-offset}
              >
                <title>{`${labels[i]}: ${value}`}</title>
              </circle>
            );
            offset += len;
            return seg;
          })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-xl font-bold leading-tight tabular-nums text-slate-900 dark:text-slate-100">
          {center}
        </span>
        <span className="text-[10px] font-medium text-slate-500">{sub}</span>
      </div>
    </div>
  );
}

function LegendRow({ color, label, value }: { color: string; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="flex items-center gap-2 whitespace-nowrap text-slate-600 dark:text-slate-300">
        <span className="h-3 w-3 shrink-0 rounded-[3px]" style={{ background: color }} />
        {label}
      </span>
      <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900 dark:text-slate-100">{value}</span>
    </div>
  );
}

const UPDATE_ICON: Record<HrDashboardUpdate["kind"], { icon: string; tone: string }> = {
  joined: { icon: "tabler:user-plus", tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40" },
  left: { icon: "tabler:user-minus", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800" },
  leave_approved: { icon: "tabler:circle-check", tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40" },
  leave_rejected: { icon: "tabler:circle-x", tone: "bg-rose-50 text-rose-600 dark:bg-rose-950/40" },
  leave_requested: { icon: "tabler:hourglass", tone: "bg-amber-50 text-amber-600 dark:bg-amber-950/40" },
};

/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* Leave taken: everyone, or one person picked with the search box      */
/* ------------------------------------------------------------------ */

function LeaveTaken({ leave }: { leave: HrDashboardData["leave"] }) {
  const [employeeId, setEmployeeId] = useState("");
  const person = leave.byEmployee.find((e) => e.employee_id === employeeId);

  const rows = leave.takenByType.map((t) => ({ ...t, days: person ? (person.days[t.id] ?? 0) : t.days }));
  const total = rows.reduce((sum, t) => sum + t.days, 0);

  return (
    <div className="flex flex-1 flex-col">
      {leave.byEmployee.length > 1 && (
        <EmployeePicker
          employees={leave.byEmployee}
          value={person ? employeeId : ""}
          onChange={setEmployeeId}
          className="mb-1 w-full"
        />
      )}

      <ul className="-mr-2 max-h-[196px] divide-y divide-slate-100 overflow-y-auto pr-2 dark:divide-slate-800">
        {rows.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="flex min-w-0 items-center gap-2.5 text-slate-700 dark:text-slate-200">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${COLOR_STYLES[t.color].chip}`}
              >
                <Icon icon={leaveIcon(t.name)} />
              </span>
              <span className="truncate">{t.name}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatLeaveDays(t.days)}
            </span>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="py-4 text-center text-xs text-slate-500">No leave types set up yet.</li>
        )}
      </ul>

      {rows.length > 0 && (
        <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900 dark:border-slate-700 dark:text-slate-100">
          <span>Total approved</span>
          <span className="tabular-nums">{formatLeaveDays(Math.round(total * 10) / 10)}</span>
        </div>
      )}

      <div className="mt-auto grid grid-cols-2 gap-2 pt-3 text-xs">
        <span className="truncate rounded-lg bg-amber-50 px-2.5 py-1.5 text-center font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <b className="tabular-nums">{person ? person.pending : leave.pending}</b> pending
        </span>
        <span className="truncate rounded-lg bg-emerald-50 px-2.5 py-1.5 text-center font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          {person ? (
            person.offToday ? "Off today" : "Not off today"
          ) : (
            <>
              <b className="tabular-nums">{leave.offToday}</b> off today
            </>
          )}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export default function HrDashboard() {
  const { slug } = useParams<{ slug: string }>();
  const { can, canOpen } = usePermissions();
  const [highlight, setHighlight] = useState<SectionId | null>(null);
  const [range, setRange] = useState<DateRange>(() => rangeForPreset("thisYear"));

  const query = new URLSearchParams();
  if (range.from) query.set("from", range.from);
  if (range.to) query.set("to", range.to);

  const { data, error, isLoading } = useSWR<HrDashboardData, Error>(
    `/api/hr/dashboard?${query}`,
    fetchData<HrDashboardData>,
    { revalidateOnFocus: true, keepPreviousData: true },
  );

  const href = (path: string) => `/${slug}${path}`;
  const open = (path: string) => canOpen(href(path), slug);
  // Custom dates are too long for a stat card; the date button shows them.
  const period = range.preset === "custom" ? "Chosen dates" : rangeName(range);

  const jumpTo = (id: SectionId) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setHighlight(id);
    window.setTimeout(() => setHighlight((h) => (h === id ? null : h)), 1600);
  };

  const emp = data?.employees;
  const growth =
    emp && emp.atStart ? Math.round(((emp.active - emp.atStart) / emp.atStart) * 100) : null;
  const att = data?.attendance;

  /** The Employees page, showing only people whose start or end date falls in the chosen dates (up to today). */
  const employeesBy = (field: "start" | "end") => {
    const search = new URLSearchParams();
    if (range.from) search.set(`${field}From`, range.from);
    if (data) search.set(`${field}To`, data.asOf);
    return `/hr/employees?${search}`;
  };

  const stats: {
    key: string;
    label: string;
    /** The dates the figure is for. */
    sub: string;
    value: string | number | undefined;
    icon: string;
    /** Section to scroll to for someone who can't open the page. */
    target: SectionId;
    page: string;
    path: string;
    hint: string;
    /** Change in %, when there is one to show. */
    change?: number;
  }[] = [
    {
      key: "total",
      label: "Total Employees",
      sub: data ? (data.asOf === data.today ? "Today" : `On ${format(parseISO(data.asOf), "d MMM yyyy")}`) : period,
      value: emp?.active,
      icon: "tabler:users-group",
      target: "employees",
      page: "/hr/employees",
      path: data?.asOf === data?.today ? "/hr/employees?status=active" : "/hr/employees",
      hint: "Open the employee list",
      change: growth || undefined,
    },
    {
      key: "joiners",
      label: "New Joiners",
      sub: period,
      value: data?.joiners,
      icon: "tabler:user-plus",
      target: "headcount",
      page: "/hr/employees",
      path: employeesBy("start"),
      hint: "See who joined",
    },
    {
      key: "leavers",
      label: "Leavers",
      sub: period,
      value: data?.leavers,
      icon: "tabler:user-minus",
      target: "headcount",
      page: "/hr/employees",
      path: employeesBy("end"),
      hint: "See who left",
    },
    {
      key: "attendance",
      label: "Attendance",
      sub: period,
      value: att ? (att.rate === null ? "—" : `${att.rate}%`) : undefined,
      icon: "tabler:calendar-check",
      target: "attendance",
      page: "/hr/attendance",
      path: data ? `/hr/attendance?month=${data.asOf.slice(0, 7)}` : "/hr/attendance",
      hint: "Open attendance",
    },
  ];

  const scopeLabel = data ? SCOPE_LABEL[data.scope] : null;

  const tabs = [
    { label: "Overview", path: "/hr/dashboard", active: true },
    { label: "Employees", path: "/hr/employees" },
    { label: "Attendance", path: "/hr/attendance" },
    { label: "Leave", path: "/hr/leaves" },
    { label: "Expenses", path: "/hr/expenses" },
  ].filter((t) => t.active || open(t.path));

  const quickActions = [
    { label: "Add Employee", icon: "tabler:user-plus", path: "/hr/employees/new", show: can("employees.create") },
    {
      label: "Record Attendance",
      icon: "tabler:calendar-check",
      path: "/hr/attendance",
      show: can("hr_attendance.create"),
    },
    {
      label: "Request Leave",
      icon: "tabler:plane-departure",
      path: "/hr/leaves?request=1",
      show: can("hr_leave.create"),
    },
    {
      label: "Approve Leave",
      icon: "tabler:checklist",
      path: "/hr/leaves?status=pending",
      show: can("hr_leave.approve"),
      badge: data?.leave.pendingAll,
    },
    { label: "Employees", icon: "tabler:address-book", path: "/hr/employees", show: open("/hr/employees") },
  ].filter((a) => a.show);

  /* Headcount chart */
  const unit = data?.headcount.unit ?? "month";
  const points = data?.headcount.points ?? [];
  const lastPoint = points.findLastIndex((p) => p.count !== null);
  // Months of two different years need the year too.
  const overYears = unit === "month" && points[0]?.date.slice(0, 4) !== points.at(-1)?.date.slice(0, 4);
  const headcountOptions: ApexOptions = {
    chart: {
      type: "bar",
      fontFamily: "inherit",
      foreColor: "#64748b",
      toolbar: { show: false },
      zoom: { enabled: false },
    },
    colors: points.map((_, i) => (i === lastPoint ? GREEN_DARK : GREEN_MID)),
    plotOptions: { bar: { columnWidth: "55%", borderRadius: 3, borderRadiusApplication: "end", distributed: true } },
    dataLabels: { enabled: false },
    legend: { show: false },
    grid: { borderColor: "rgba(148,163,184,0.25)", strokeDashArray: 4 },
    xaxis: {
      categories: points.map((p) => format(parseISO(p.date), overYears ? "MMM yy" : HEADCOUNT_LABEL[unit])),
      axisBorder: { show: false },
      axisTicks: { show: false },
      labels: { hideOverlappingLabels: true, rotate: points.length > 12 ? -45 : 0 },
    },
    yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v: number) => `${Math.round(v)}` } },
    states: { hover: { filter: { type: "none" } } },
    tooltip: {
      theme: "dark",
      y: { formatter: (v: number) => `${v} ${v === 1 ? "person" : "people"}`, title: { formatter: () => "" } },
    },
  };

  const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);

  const upcomingNote = !range.to
    ? "Next 14 days"
    : data && range.to >= data.today
      ? `Until ${format(parseISO(range.to), "d MMM yyyy")}`
      : null;

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR", href: `/${slug}/hr/dashboard` }, { label: "HR Dashboard" }]} />

      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:users-group" className="text-[26px]" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">HR Dashboard</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Your people, attendance and leave at a glance.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {scopeLabel && (
            <span className="flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
              <Icon icon="tabler:eye" />
              Showing: {scopeLabel}
            </span>
          )}
          <DateRangeFilter value={range} onChange={setRange} />
          {open("/hr/employees") && (
            <Link href={href("/hr/employees")} className={primaryButtonClass}>
              <Icon icon="tabler:list-details" className="text-lg" />
              Employees List
            </Link>
          )}
          {can("employees.create") && (
            <Link href={href("/hr/employees/new")} className={primaryButtonClass}>
              <Icon icon="tabler:user-plus" className="text-lg" />
              New Employee
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <Icon icon="tabler:alert-triangle" className="text-lg" />
          {error.message}
        </div>
      )}

      {/* STAT CARDS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s, index) => {
          const linked = open(s.page);
          return (
            <KpiCard
              key={s.key}
              tone={KPI_TONE_ORDER[index]}
              icon={s.icon}
              label={s.label}
              value={String(s.value ?? "—")}
              change={s.change}
              changeLabel="since the start"
              aside={{ text: s.sub }}
              href={linked ? href(s.path) : undefined}
              onClick={linked ? undefined : () => jumpTo(s.target)}
              title={linked ? s.hint : "See the details below"}
              loading={s.value === undefined}
            />
          );
        })}
      </div>

      {/* TABS: the bottom line is an inset shadow so the tabs fit the strip exactly (no scrollbar). */}
      <nav className="flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-slate-200)] [scrollbar-width:none] dark:shadow-[inset_0_-1px_0_var(--color-slate-800)] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t) =>
          t.active ? (
            <span
              key={t.label}
              className="rounded-t-lg border-b-2 border-emerald-700 bg-emerald-50 shrink-0 px-5 py-2.5 text-sm font-semibold text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              {t.label}
            </span>
          ) : (
            <Link
              key={t.label}
              href={href(t.path)}
              className="rounded-t-lg border-b-2 border-transparent shrink-0 px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
            >
              {t.label}
            </Link>
          ),
        )}
      </nav>

      {/* ROW 1: four equal cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-4">
        {/* EMPLOYEE OVERVIEW */}
        <Card
          id="employees"
          title="Employee Overview"
          icon="tabler:id-badge-2"
          highlight={highlight === "employees"}
          action={open("/hr/employees") ? <ViewAll href={href("/hr/employees")} /> : undefined}
        >
          {!emp ? (
            <Skeleton className="h-[150px]" />
          ) : (
            <div className="@container flex-1">
              <div className="flex h-full flex-col items-center justify-center gap-5 @[280px]:flex-row">
                <Ring
                  series={[emp.fullTime, emp.partTime, emp.notSet]}
                  colors={[GREEN_DARK, GREEN_MID, GREEN_LIGHT]}
                  labels={["Full-time", "Part-time", "Job status not set"]}
                  center={String(emp.active)}
                  sub={emp.active === 1 ? "Employee" : "Employees"}
                />
                <div className="w-full min-w-0 space-y-2.5 @[280px]:flex-1">
                  <LegendRow
                    color={GREEN_DARK}
                    label="Full-time"
                    value={`${emp.fullTime} (${pct(emp.fullTime, emp.active)}%)`}
                  />
                  <LegendRow
                    color={GREEN_MID}
                    label="Part-time"
                    value={`${emp.partTime} (${pct(emp.partTime, emp.active)}%)`}
                  />
                  {emp.notSet > 0 && (
                    <LegendRow
                      color={GREEN_LIGHT}
                      label="Not set"
                      value={`${emp.notSet} (${pct(emp.notSet, emp.active)}%)`}
                    />
                  )}
                </div>
              </div>
            </div>
          )}
        </Card>

        {/* ATTENDANCE */}
        <Card
          id="attendance"
          title={
            <>
              Attendance{" "}
              <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">({period})</span>
            </>
          }
          icon="tabler:user-check"
          highlight={highlight === "attendance"}
          action={open("/hr/attendance") ? <ViewAll href={href("/hr/attendance")} /> : undefined}
        >
          {!att ? (
            <Skeleton className="h-[150px]" />
          ) : (
            <div className="@container flex-1">
              <div className="flex h-full flex-col items-center justify-center gap-5 @[280px]:flex-row">
                <Ring
                  series={[att.present, att.halfDay, att.absent, att.onLeave]}
                  colors={[GREEN_DARK, GREEN_MID, "#f87171", "#fbbf24"]}
                  labels={["Present", "Half day", "Absent", "On leave"]}
                  center={att.rate === null ? "—" : `${att.rate}%`}
                  sub="Attendance"
                />
                <div className="w-full min-w-0 space-y-2 @[280px]:flex-1">
                  <LegendRow color={GREEN_DARK} label="Present" value={att.present} />
                  {att.halfDay > 0 && <LegendRow color={GREEN_MID} label="Half day" value={att.halfDay} />}
                  <LegendRow color="#f87171" label="Absent" value={att.absent} />
                  <LegendRow color="#fbbf24" label="On leave" value={att.onLeave} />
                  <LegendRow color="#60a5fa" label="Late" value={att.late} />
                </div>
              </div>
            </div>
          )}
        </Card>

        {/* LEAVE TAKEN */}
        <Card
          title={
            <>
              Leave Taken{" "}
              <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">({period})</span>
            </>
          }
          icon="tabler:calendar-event"
          action={open("/hr/leaves") ? <ViewAll href={href("/hr/leaves")} /> : undefined}
        >
          {data ? <LeaveTaken leave={data.leave} /> : <Skeleton className="h-[150px]" />}
        </Card>

        {/* UPCOMING */}
        <Card
          title="Coming Up"
          icon="tabler:calendar-time"
          action={upcomingNote ? <span className="text-[11px] font-medium text-slate-500">{upcomingNote}</span> : undefined}
        >
          {!data ? (
            <Skeleton className="h-[150px]" />
          ) : data.upcoming.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center text-sm text-slate-500">
              <Icon icon="tabler:calendar-smile" className="text-3xl text-emerald-600" />
              Nothing booked in these dates.
            </div>
          ) : (
            <>
              <ul className="-mr-2 max-h-[236px] divide-y divide-slate-100 overflow-y-auto pr-2 dark:divide-slate-800">
                {data.upcoming.map((ev) => {
                  const d = parseISO(ev.date);
                  return (
                    <li key={`${ev.kind}-${ev.id}`} className="flex items-center gap-3 py-2.5">
                      <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg bg-emerald-50 leading-none text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <span className="text-base font-bold">{format(d, "dd")}</span>
                        <span className="text-[10px] font-semibold uppercase">{format(d, "MMM")}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {ev.title}
                        </span>
                        <span className="flex items-center gap-1.5 truncate text-xs text-emerald-800 dark:text-emerald-300">
                          {ev.kind === "leave" ? (
                            <>
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${ev.color ? COLOR_STYLES[ev.color].dot : "bg-slate-400"}`}
                              />
                              {ev.subtitle}
                              {ev.end_date &&
                                ev.end_date !== ev.date &&
                                ` · until ${format(parseISO(ev.end_date), "d MMM")}`}
                              {ev.status === "pending" && (
                                <span className="text-amber-700 dark:text-amber-400"> · waiting</span>
                              )}
                            </>
                          ) : (
                            <>
                              <Icon icon="tabler:user-plus" />
                              Joins · {ev.subtitle}
                            </>
                          )}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </Card>
      </div>

      {/* ROW 2: headcount, recent updates, quick actions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-12">
        <Card
          id="headcount"
          title="Headcount Trend"
          icon="tabler:chart-histogram"
          highlight={highlight === "headcount"}
          className="lg:col-span-2 2xl:col-span-6"
          action={
            data ? (
              <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1">
                  <Icon icon="tabler:user-plus" className="text-emerald-700" />
                  {data.joiners} joined
                </span>
                <span className="flex items-center gap-1">
                  <Icon icon="tabler:user-minus" className="text-slate-500" />
                  {data.leavers} left
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">{period}</span>
              </span>
            ) : undefined
          }
        >
          {!data ? (
            <Skeleton className="h-[290px]" />
          ) : (
            <div className="-mx-2 -mb-3 mt-auto">
              <Chart
                type="bar"
                height={290}
                options={headcountOptions}
                series={[{ name: "Employees", data: points.map((p) => p.count ?? 0) }]}
              />
            </div>
          )}
        </Card>

        <Card title="Recent Updates" icon="tabler:history" className="2xl:col-span-3">
          {!data ? (
            <Skeleton className="h-32" />
          ) : data.recent.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Nothing happened in these dates.</p>
          ) : (
            <ul className="space-y-2.5">
              {data.recent.map((u) => (
                <li key={u.id} className="flex items-center gap-3">
                  <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                    {initials(u.employee_name)}
                    <span
                      className={`absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full ring-2 ring-white dark:ring-[#11161D] ${UPDATE_ICON[u.kind].tone}`}
                    >
                      <Icon icon={UPDATE_ICON[u.kind].icon} className="text-[10px]" />
                    </span>
                  </span>
                  <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug text-slate-700 dark:text-slate-200">
                    {u.text}
                  </span>
                  <span
                    className="shrink-0 text-xs text-slate-500"
                    title={format(parseISO(u.date), "d MMM yyyy, HH:mm")}
                  >
                    {formatDistanceToNowStrict(parseISO(u.date), { addSuffix: true })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <QuickActionsCard
          actions={quickActions.map((a) => ({ label: a.label, icon: a.icon, href: href(a.path), badge: a.badge }))}
          className="2xl:col-span-3"
        />
      </div>

      {isLoading && !data && <span className="sr-only">Loading the HR dashboard…</span>}
    </div>
  );
}
