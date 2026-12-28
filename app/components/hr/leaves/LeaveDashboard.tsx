// app/components/hr/leaves/LeaveDashboard.tsx
//
// Charts on the Leave Management page: the monthly Leave Trend and the Leave Utilisation circle
// (whole company, or one person picked with the search box).

"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { ApexOptions } from "apexcharts";

import { formatLeaveDays } from "@/lib/hr/leave-days";
import type { EmployeeLeaveBalance, LeaveSummary } from "@/types/hr/leave";

import EmployeePicker from "../EmployeePicker";
import { COLOR_STYLES, cardClass } from "./leaveUi";

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* The dashboard greens: dark for this year / used, light for last year / remaining. */
const GREEN_DARK = "#15803d";
const GREEN_LIGHT = "#86efac";
/** Remaining days on the utilisation ring and its legend dot: one colour for both. */
const GREEN_REMAINING = "#a7f3c0";
const AMBER = "#f59e0b";

/* ------------------------------------------------------------------ */
/* Leave Trend                                                          */
/* ------------------------------------------------------------------ */

export function LeaveTrendCard({ summary, year }: { summary: LeaveSummary | undefined; year: number }) {
  const trend = summary?.trend;
  const total = trend ? trend.thisYear.reduce((a, b) => a + b, 0) : 0;
  const lastTotal = trend ? trend.lastYear.reduce((a, b) => a + b, 0) : 0;

  const options: ApexOptions = {
    chart: { type: "bar", fontFamily: "inherit", foreColor: "#64748b", toolbar: { show: false }, zoom: { enabled: false } },
    colors: [GREEN_DARK, GREEN_LIGHT],
    plotOptions: { bar: { columnWidth: "58%", borderRadius: 3, borderRadiusApplication: "end" } },
    dataLabels: { enabled: false },
    stroke: { show: true, width: 2, colors: ["transparent"] },
    legend: { show: false },
    grid: { borderColor: "rgba(148,163,184,0.25)", strokeDashArray: 4, yaxis: { lines: { show: true } } },
    xaxis: { categories: MONTHS, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v: number) => `${Math.round(v)}` } },
    tooltip: { theme: "dark", y: { formatter: (v: number) => formatLeaveDays(v) } },
  };

  return (
    <section className={`${cardClass} flex h-full min-w-0 flex-col p-4`}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Leave Trend</h3>
          <p className="text-xs text-slate-500">Approved leave days each month</p>
        </div>
        <div className="flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm" style={{ background: GREEN_DARK }} />
            {year} · {formatLeaveDays(total)}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm" style={{ background: GREEN_LIGHT }} />
            {year - 1} · {formatLeaveDays(lastTotal)}
          </span>
        </div>
      </div>

      {trend ? (
        <Chart
          type="bar"
          height={240}
          options={options}
          series={[
            { name: String(year), data: trend.thisYear },
            { name: String(year - 1), data: trend.lastYear },
          ]}
        />
      ) : (
        <div className="mt-2 h-[240px] animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Leave Utilisation                                                    */
/* ------------------------------------------------------------------ */

interface AsNeeded {
  id: string;
  name: string;
  color: EmployeeLeaveBalance["balances"][number]["color"];
  taken: number;
  pending: number;
}

export function LeaveUtilisationCard({ summary, year }: { summary: LeaveSummary | undefined; year: number }) {
  const [employeeId, setEmployeeId] = useState("");
  const employees = useMemo(() => summary?.balances ?? [], [summary]);
  const chosen = employeeId ? employees.filter((e) => e.employee_id === employeeId) : employees;

  // Leave with a yearly allowance makes up the circle. Leave taken as needed (sick, compassionate,
  // unpaid…) has no allowance to use up, so it is listed underneath with the days taken.
  let allocated = 0;
  let used = 0;
  let waiting = 0;
  const asNeeded = new Map<string, AsNeeded>();

  for (const emp of chosen) {
    for (const b of emp.balances) {
      if (b.allowance === null) {
        const row = asNeeded.get(b.leave_type_id) ?? {
          id: b.leave_type_id,
          name: b.leave_type_name,
          color: b.color,
          taken: 0,
          pending: 0,
        };
        row.taken += b.taken;
        row.pending += b.pending;
        asNeeded.set(b.leave_type_id, row);
      } else {
        allocated += b.allowance;
        used += b.taken;
        waiting += b.pending;
      }
    }
  }

  const remaining = Math.max(allocated - used - waiting, 0);
  const pct = (n: number) => (allocated > 0 ? Math.round((n / allocated) * 100) : 0);
  const usedPct = pct(used);

  const options: ApexOptions = {
    chart: { type: "donut", fontFamily: "inherit", animations: { enabled: true } },
    labels: ["Used", "Waiting for approval", "Remaining"],
    colors: [GREEN_DARK, AMBER, GREEN_REMAINING],
    stroke: { show: false },
    dataLabels: { enabled: false },
    legend: { show: false },
    plotOptions: { pie: { donut: { size: "74%" }, expandOnClick: false } },
    // Keep the ring's own colours on hover (darkening turned the pale green grey).
    states: { hover: { filter: { type: "none" } }, active: { filter: { type: "none" } } },
    tooltip: {
      theme: "dark",
      fillSeriesColor: false,
      y: { formatter: (v: number) => formatLeaveDays(v) },
    },
  };

  const legend = [
    { label: "Used leave", value: used, color: GREEN_DARK },
    { label: "Waiting for approval", value: waiting, color: AMBER },
    { label: "Remaining", value: remaining, color: GREEN_REMAINING },
  ];

  return (
    <section className={`${cardClass} flex h-full min-w-0 flex-col p-4`}>
      <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Leave Utilisation <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">({year})</span>
          </h3>
          <p className="text-xs text-slate-500">
            {employeeId ? "This person's allowance" : `Everyone's allowance · ${employees.length} people`}
          </p>
        </div>
        <EmployeePicker employees={employees} value={employeeId} onChange={setEmployeeId} />
      </div>

      {!summary ? (
        <div className="h-[220px] animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ) : (
        <div className="flex flex-1 flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative mx-auto h-[190px] w-[190px] shrink-0">
            {allocated > 0 ? (
              <Chart type="donut" width={190} height={190} options={options} series={[used, waiting, remaining]} />
            ) : (
              <div className="h-full w-full rounded-full border-[18px] border-slate-100 dark:border-slate-800" />
            )}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{usedPct}%</span>
              <span className="text-xs font-medium text-slate-500">Utilised</span>
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-2.5">
            {allocated > 0 ? (
              <>
                {legend.map((l) => (
                  <div key={l.label} className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: l.color }} />
                      {l.label}
                    </span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatLeaveDays(l.value)} <span className="font-normal text-slate-500">({pct(l.value)}%)</span>
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5 text-sm dark:border-slate-800">
                  <span className="text-slate-600 dark:text-slate-300">Total allocated</span>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">{formatLeaveDays(allocated)}</span>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-500">No leave with a yearly allowance for {employeeId ? "this person" : "anyone"} yet.</p>
            )}

            {asNeeded.size > 0 && (
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-900/60">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Taken as needed</div>
                {[...asNeeded.values()].map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-3 py-0.5 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5 text-slate-600 dark:text-slate-300">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${COLOR_STYLES[t.color].dot}`} />
                      <span className="truncate">{t.name}</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-200">
                      <b>{formatLeaveDays(t.taken)}</b> taken
                      {t.pending > 0 && <span className="text-amber-700 dark:text-amber-400"> · {formatLeaveDays(t.pending)} waiting</span>}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
