// app/components/expenses/ExpenseCharts.tsx
// Spending per month (this year next to last year) and spending per category.

"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Icon } from "@iconify/react";
import type { ApexOptions } from "apexcharts";

import EmployeePicker from "@/app/components/hr/EmployeePicker";
import { cardClass } from "@/app/components/hr/leaves/leaveUi";
import { formatMoney } from "@/lib/hr/expense-policy";
import type { CategorySpend, ExpenseSummary } from "@/types/hr/expense";

import { CHART_COLORS } from "./expenseUi";

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const GREEN_DARK = "#15803d";
const GREEN_LIGHT = "#86efac";

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** "£28.6k" from a thousand up, else "£640". */
function shortMoney(amount: number, currency: string): string {
  return amount >= 1000 ? `${formatMoney(amount / 1000, currency, 1)}k` : formatMoney(amount, currency, 0);
}

export function SpendingTrendCard({ summary, year }: { summary: ExpenseSummary | undefined; year: number }) {
  const currency = summary?.currency ?? "GBP";

  const options: ApexOptions = {
    chart: { type: "bar", fontFamily: "inherit", foreColor: "#64748b", toolbar: { show: false }, zoom: { enabled: false } },
    colors: [GREEN_DARK, GREEN_LIGHT],
    plotOptions: { bar: { columnWidth: "58%", borderRadius: 3, borderRadiusApplication: "end" } },
    dataLabels: { enabled: false },
    stroke: { show: true, width: 2, colors: ["transparent"] },
    legend: { show: false },
    grid: { borderColor: "rgba(148,163,184,0.25)", strokeDashArray: 4 },
    xaxis: { categories: MONTHS, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v: number) => shortMoney(v, currency) } },
    tooltip: { theme: "dark", y: { formatter: (v: number) => formatMoney(v, currency) } },
  };

  return (
    <section className={`${cardClass} flex h-full min-w-0 flex-col p-4`}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Spending Trend</h3>
          <p className="text-xs text-slate-500">Approved claim amounts each month</p>
        </div>
        {summary && (
          <div className="flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
            {[
              { label: year, color: GREEN_DARK, values: summary.trend.thisYear },
              { label: year - 1, color: GREEN_LIGHT, values: summary.trend.lastYear },
            ].map((s) => (
              <span key={s.label} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                {s.label} · {shortMoney(sum(s.values), currency)}
              </span>
            ))}
          </div>
        )}
      </div>

      {summary ? (
        <Chart
          type="bar"
          height={260}
          options={options}
          series={[
            { name: String(year), data: summary.trend.thisYear },
            { name: String(year - 1), data: summary.trend.lastYear },
          ]}
        />
      ) : (
        <div className="mt-2 h-[260px] animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      )}
    </section>
  );
}

function totalsByCategory(rows: CategorySpend[]): CategorySpend[] {
  const totals = new Map<string, CategorySpend>();
  for (const row of rows) {
    const found = totals.get(row.category_id);
    if (found) found.total += row.total;
    else totals.set(row.category_id, { ...row });
  }
  return [...totals.values()].sort((a, b) => b.total - a.total);
}

export function SpendByCategoryCard({
  summary,
  year,
  pickEmployee = false,
  onReviewOverLimit,
}: {
  summary: ExpenseSummary | undefined;
  year: number;
  /** Lets HR narrow the chart to one person. */
  pickEmployee?: boolean;
  onReviewOverLimit?: () => void;
}) {
  const [employeeId, setEmployeeId] = useState("");
  const currency = summary?.currency ?? "GBP";
  const people = new Set(summary?.byCategory.map((r) => r.employee_id)).size;
  const rows = totalsByCategory((summary?.byCategory ?? []).filter((r) => !employeeId || r.employee_id === employeeId));
  const total = sum(rows.map((r) => r.total));

  const options: ApexOptions = {
    chart: { type: "donut", fontFamily: "inherit" },
    labels: rows.map((r) => r.name),
    colors: rows.map((r) => CHART_COLORS[r.color]),
    stroke: { show: false },
    dataLabels: { enabled: false },
    legend: { show: false },
    plotOptions: { pie: { donut: { size: "72%" }, expandOnClick: false } },
    states: { hover: { filter: { type: "none" } }, active: { filter: { type: "none" } } },
    tooltip: { theme: "dark", fillSeriesColor: false, y: { formatter: (v: number) => formatMoney(v, currency) } },
  };

  return (
    <section className={`${cardClass} flex h-full min-w-0 flex-col p-4`}>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Spend by Category <span className="font-semibold text-emerald-700 dark:text-emerald-400">({year})</span>
          </h3>
          <p className="text-xs text-slate-500">
            Approved claims{pickEmployee && !employeeId ? ` · ${people} ${people === 1 ? "person" : "people"}` : ""}
          </p>
        </div>
        {pickEmployee && <EmployeePicker employees={summary?.byEmployee ?? []} value={employeeId} onChange={setEmployeeId} />}
      </div>

      {!summary ? (
        <div className="h-[200px] animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ) : (
        <div className="flex flex-1 flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative mx-auto h-[170px] w-[170px] shrink-0">
            {total > 0 ? (
              <Chart
                // Apex keeps old slices when the number of categories changes, so start again for another person.
                key={employeeId}
                type="donut"
                width={170}
                height={170}
                options={options}
                series={rows.map((r) => r.total)}
              />
            ) : (
              <div className="h-full w-full rounded-full border-[18px] border-slate-100 dark:border-slate-800" />
            )}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{shortMoney(total, currency)}</span>
              <span className="text-xs text-slate-500">{year === new Date().getFullYear() ? "this year" : `in ${year}`}</span>
            </div>
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            {rows.length === 0 && <p className="text-sm text-slate-500">Nothing approved in {year} yet.</p>}
            {rows.map((r) => (
              <div key={r.category_id} className="flex items-center gap-2 text-sm">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: CHART_COLORS[r.color] }} />
                <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-300">{r.name}</span>
                <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{formatMoney(r.total, currency)}</span>
                <span className="w-9 text-right text-xs tabular-nums text-slate-500">{Math.round((r.total / total) * 100)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {onReviewOverLimit && (summary?.overLimitWaiting ?? 0) > 0 && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
          <Icon icon="tabler:alert-triangle" className="shrink-0 text-base" />
          <span className="min-w-0 flex-1">
            {summary?.overLimitWaiting === 1
              ? "1 waiting claim is over the expense policy limit"
              : `${summary?.overLimitWaiting} waiting claims are over the expense policy limit`}
          </span>
          <button type="button" onClick={onReviewOverLimit} className="font-bold underline">
            Review
          </button>
        </div>
      )}
    </section>
  );
}
