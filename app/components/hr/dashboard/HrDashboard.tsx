// app/components/hr/dashboard/HrDashboard.tsx
//
// HR Dashboard: four stat cards that jump to their section below, employee mix, this month's
// attendance, leave taken this year, headcount over the year, what's coming up, quick actions
// and the latest changes. Everything comes from employees, attendance and leave.

"use client";

import { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import type { ApexOptions } from "apexcharts";
import { format, formatDistanceToNowStrict, parseISO } from "date-fns";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { formatLeaveDays } from "@/lib/hr/leave-days";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { HrDashboard as HrDashboardData, HrDashboardUpdate } from "@/types/hr/dashboard";

import { COLOR_STYLES, cardClass, fetchData, initials } from "../leaves/leaveUi";

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export default function HrDashboard() {
  const { slug } = useParams<{ slug: string }>();
  const { can, canOpen } = usePermissions();
  const [highlight, setHighlight] = useState<SectionId | null>(null);

  const { data, error, isLoading } = useSWR<HrDashboardData, Error>("/api/hr/dashboard", fetchData<HrDashboardData>, {
    revalidateOnFocus: true,
  });

  const href = (path: string) => `/${slug}${path}`;
  const open = (path: string) => canOpen(href(path), slug);

  const jumpTo = (id: SectionId) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setHighlight(id);
    window.setTimeout(() => setHighlight((h) => (h === id ? null : h)), 1600);
  };

  const emp = data?.employees;
  const growth =
    emp && emp.atYearStart > 0 ? Math.round(((emp.active - emp.atYearStart) / emp.atYearStart) * 100) : null;
  const att = data?.attendance;

  const stats: {
    key: string;
    label: string;
    value: React.ReactNode;
    icon: string;
    target: SectionId;
    hint: string;
    featured?: boolean;
    extra?: React.ReactNode;
  }[] = [
    {
      key: "total",
      label: "Total Employees",
      value: emp?.active,
      icon: "tabler:users-group",
      target: "employees",
      hint: "See the employee mix",
      featured: true,
      extra:
        growth !== null && growth !== 0 ? (
          <span
            className={`flex items-center gap-0.5 text-xs font-semibold ${growth > 0 ? "text-emerald-700" : "text-rose-600"}`}
          >
            <Icon icon={growth > 0 ? "tabler:arrow-up" : "tabler:arrow-down"} />
            {growth > 0 ? "+" : ""}
            {growth}%
          </span>
        ) : null,
    },
    {
      key: "joiners",
      label: "New Joiners (YTD)",
      value: data?.newJoinersYtd,
      icon: "tabler:user-plus",
      target: "headcount",
      hint: "See headcount",
    },
    {
      key: "leavers",
      label: "Leavers (YTD)",
      value: data?.leaversYtd,
      icon: "tabler:user-minus",
      target: "headcount",
      hint: "See headcount",
    },
    {
      key: "attendance",
      label: "Attendance (MTD)",
      value: att ? (att.rate === null ? "—" : `${att.rate}%`) : undefined,
      icon: "tabler:calendar-check",
      target: "attendance",
      hint: "See this month",
    },
  ];

  const scopeLabel = data ? SCOPE_LABEL[data.scope] : null;

  const tabs = [
    { label: "Overview", path: "/hr/dashboard", active: true },
    { label: "Employees", path: "/hr/employees" },
    { label: "Attendance", path: "/hr/attendance" },
    { label: "Leave", path: "/hr/leaves" },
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
      badge: data?.leave.pending,
    },
    { label: "Employees", icon: "tabler:address-book", path: "/hr/employees", show: open("/hr/employees") },
  ].filter((a) => a.show);

  /* Headcount chart */
  const trend = data?.headcountTrend ?? [];
  const currentMonth = trend.findLastIndex((v) => v !== null);
  const headcountOptions: ApexOptions = {
    chart: {
      type: "bar",
      fontFamily: "inherit",
      foreColor: "#64748b",
      toolbar: { show: false },
      zoom: { enabled: false },
    },
    colors: trend.map((_, i) => (i === currentMonth ? GREEN_DARK : GREEN_MID)),
    plotOptions: { bar: { columnWidth: "55%", borderRadius: 3, borderRadiusApplication: "end", distributed: true } },
    dataLabels: { enabled: false },
    legend: { show: false },
    grid: { borderColor: "rgba(148,163,184,0.25)", strokeDashArray: 4 },
    xaxis: { categories: MONTHS, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v: number) => `${Math.round(v)}` } },
    states: { hover: { filter: { type: "none" } } },
    tooltip: {
      theme: "dark",
      y: { formatter: (v: number) => `${v} ${v === 1 ? "person" : "people"}`, title: { formatter: () => "" } },
    },
  };

  const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);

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
        {scopeLabel && (
          <span className="flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
            <Icon icon="tabler:eye" />
            Showing: {scopeLabel}
          </span>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <Icon icon="tabler:alert-triangle" className="text-lg" />
          {error.message}
        </div>
      )}

      {/* STAT CARDS */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map((s) => (
          <button
            key={s.key}
            type="button"
            title={s.hint}
            onClick={() => jumpTo(s.target)}
            className={`group flex items-center gap-3 rounded-xl border p-3 text-left sm:p-4 shadow-sm transition hover:border-emerald-400 hover:shadow-md ${
              s.featured
                ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30"
                : "border-slate-200/90 bg-white dark:border-slate-800/90 dark:bg-[#11161D]"
            }`}
          >
            <span
              className={`flex h-10 w-10 shrink-0 sm:h-12 sm:w-12 2xl:h-14 2xl:w-14 items-center justify-center rounded-full ${
                s.featured
                  ? "bg-white text-emerald-700 dark:bg-emerald-900/40"
                  : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40"
              }`}
            >
              <Icon icon={s.icon} className="text-[24px] 2xl:text-[28px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold leading-tight text-slate-700 dark:text-slate-300">
                {s.label}
              </span>
              <span className="flex items-baseline gap-3">
                <span className="text-2xl font-bold leading-tight tabular-nums sm:text-3xl text-slate-900 dark:text-slate-100">
                  {s.value === undefined ? <Skeleton className="inline-block h-7 w-12 align-middle" /> : s.value}
                </span>
                {s.extra}
              </span>
            </span>
            <Icon
              icon="tabler:chevron-down"
              aria-label={s.hint}
              className="shrink-0 text-lg text-emerald-700 opacity-0 transition group-hover:opacity-100 dark:text-emerald-400"
            />
          </button>
        ))}
      </div>

      {/* TABS */}
      <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {tabs.map((t) =>
          t.active ? (
            <span
              key={t.label}
              className="-mb-px rounded-t-lg border-b-2 border-emerald-700 bg-emerald-50 shrink-0 px-5 py-2.5 text-sm font-semibold text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              {t.label}
            </span>
          ) : (
            <Link
              key={t.label}
              href={href(t.path)}
              className="-mb-px rounded-t-lg border-b-2 border-transparent shrink-0 px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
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
              <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">(This Month)</span>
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
              <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">({data?.year ?? ""})</span>
            </>
          }
          icon="tabler:calendar-event"
          action={open("/hr/leaves") ? <ViewAll href={href("/hr/leaves")} /> : undefined}
        >
          {!data ? (
            <Skeleton className="h-[150px]" />
          ) : (
            <div className="flex flex-1 flex-col">
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.leave.takenByType.slice(0, 4).map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2.5 text-slate-700 dark:text-slate-200">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${COLOR_STYLES[t.color].chip}`}
                      >
                        <Icon
                          icon={
                            /annual/i.test(t.name)
                              ? "tabler:beach"
                              : /sick/i.test(t.name)
                                ? "tabler:first-aid-kit"
                                : "tabler:calendar"
                          }
                        />
                      </span>
                      <span className="truncate">{t.name}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatLeaveDays(t.days)}
                    </span>
                  </li>
                ))}
                {data.leave.takenByType.length === 0 && (
                  <li className="py-4 text-center text-xs text-slate-500">No leave types set up yet.</li>
                )}
              </ul>
              <div className="mt-auto grid grid-cols-2 gap-2 pt-3 text-xs">
                <span className="truncate rounded-lg bg-amber-50 px-2.5 py-1.5 text-center font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <b className="tabular-nums">{data.leave.pending}</b> pending
                </span>
                <span className="truncate rounded-lg bg-emerald-50 px-2.5 py-1.5 text-center font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <b className="tabular-nums">{data.leave.offToday}</b> off today
                </span>
              </div>
            </div>
          )}
        </Card>

        {/* UPCOMING */}
        <Card
          title="Coming Up"
          icon="tabler:calendar-time"
          action={<span className="text-[11px] font-medium text-slate-500">Next 14 days</span>}
        >
          {!data ? (
            <Skeleton className="h-[150px]" />
          ) : data.upcoming.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center text-sm text-slate-500">
              <Icon icon="tabler:calendar-smile" className="text-3xl text-emerald-600" />
              Nothing booked for the next two weeks.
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
              {data.upcoming.length < 4 && (
                <p className="mt-auto flex items-center justify-center gap-1.5 pt-3 text-[11px] text-slate-400">
                  <Icon icon="tabler:circle-check" />
                  That&apos;s all for the next two weeks
                </p>
              )}
            </>
          )}
        </Card>
      </div>

      {/* ROW 2: headcount + recent updates */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card
          id="headcount"
          title="Headcount Trend"
          icon="tabler:chart-histogram"
          highlight={highlight === "headcount"}
          className="xl:col-span-7 2xl:col-span-8"
          action={
            data ? (
              <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1">
                  <Icon icon="tabler:user-plus" className="text-emerald-700" />
                  {data.newJoinersYtd} joined
                </span>
                <span className="flex items-center gap-1">
                  <Icon icon="tabler:user-minus" className="text-slate-500" />
                  {data.leaversYtd} left
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">{data.year}</span>
              </span>
            ) : undefined
          }
        >
          {!data ? (
            <Skeleton className="h-[230px]" />
          ) : (
            <div className="-mx-2 -mb-3 mt-auto">
              <Chart
                type="bar"
                height={230}
                options={headcountOptions}
                series={[{ name: "Employees", data: trend.map((v) => v ?? 0) }]}
              />
            </div>
          )}
        </Card>

        <Card title="Recent Updates" icon="tabler:history" className="xl:col-span-5 2xl:col-span-4">
          {!data ? (
            <Skeleton className="h-32" />
          ) : data.recent.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Nothing has happened yet.</p>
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
      </div>

      {/* ROW 3: quick actions, one strip */}
      {quickActions.length > 0 && (
        <Card title="HR Quick Actions" icon="tabler:bolt">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {quickActions.map((a) => (
              <Link
                key={a.label}
                href={href(a.path)}
                className="relative flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-900 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-emerald-950/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                  <Icon icon={a.icon} className="text-2xl" />
                </span>
                <span className="min-w-0 leading-tight">{a.label}</span>
                {"badge" in a && (a.badge ?? 0) > 0 && (
                  <span className="ml-auto rounded-full bg-amber-500 px-1.5 text-[11px] font-bold text-white">
                    {a.badge}
                  </span>
                )}
              </Link>
            ))}
          </div>
        </Card>
      )}

      {isLoading && !data && <span className="sr-only">Loading the HR dashboard…</span>}
    </div>
  );
}
