// app/components/hr/payroll/PayrollCharts.tsx
// Payroll cost per tax month (this tax year next to last) and where the money went.

"use client";

import dynamic from "next/dynamic";
import type { ApexOptions } from "apexcharts";

import { cardClass } from "@/app/components/hr/leaves/leaveUi";
import { formatMoney } from "@/lib/hr/expense-policy";
import type { PayrollSummary } from "@/types/hr/payroll";

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

/** Tax months run from April. */
const TAX_MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
const GREEN_DARK = "#15803d";
const GREEN_LIGHT = "#86efac";
const BREAKDOWN_COLORS = ["#15803d", "#0ea5e9", "#8b5cf6", "#f43f5e", "#f59e0b", "#14b8a6", "#64748b"];

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function shortMoney(amount: number, currency: string): string {
  return amount >= 1000 ? `${formatMoney(amount / 1000, currency, 1)}k` : formatMoney(amount, currency, 0);
}

export function PayrollTrendCard({ summary }: { summary: PayrollSummary | undefined }) {
  const currency = summary?.currency ?? "GBP";
  const year = summary?.taxYear ?? "";
  const lastYear = year ? `${Number(year.slice(0, 4)) - 1}-${year.slice(2, 4)}` : "";

  const options: ApexOptions = {
    chart: { type: "bar", fontFamily: "inherit", foreColor: "#64748b", toolbar: { show: false }, zoom: { enabled: false } },
    colors: [GREEN_DARK, GREEN_LIGHT],
    plotOptions: { bar: { columnWidth: "58%", borderRadius: 3, borderRadiusApplication: "end" } },
    dataLabels: { enabled: false },
    stroke: { show: true, width: 2, colors: ["transparent"] },
    legend: { show: false },
    grid: { borderColor: "rgba(148,163,184,0.25)", strokeDashArray: 4 },
    xaxis: { categories: TAX_MONTHS, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v: number) => shortMoney(v, currency) } },
    tooltip: { theme: "dark", y: { formatter: (v: number) => formatMoney(v, currency) } },
  };

  return (
    <section className={`${cardClass} flex h-full min-w-0 flex-col p-4`}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Payroll Cost Trend</h3>
          <p className="text-xs text-slate-500">Gross pay of approved and paid runs each tax month</p>
        </div>
        {summary && (
          <div className="flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
            {[
              { label: year, color: GREEN_DARK, values: summary.trend.gross },
              { label: lastYear, color: GREEN_LIGHT, values: summary.trend.lastYearGross },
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
            { name: year, data: summary.trend.gross },
            { name: lastYear, data: summary.trend.lastYearGross },
          ]}
        />
      ) : (
        <div className="mt-2 h-[260px] animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      )}
    </section>
  );
}

export function PayrollBreakdownCard({ summary }: { summary: PayrollSummary | undefined }) {
  const currency = summary?.currency ?? "GBP";
  const rows = summary?.breakdown ?? [];
  const total = sum(rows.map((r) => r.amount));

  const options: ApexOptions = {
    chart: { type: "donut", fontFamily: "inherit" },
    labels: rows.map((r) => r.name),
    colors: rows.map((_, i) => BREAKDOWN_COLORS[i % BREAKDOWN_COLORS.length]),
    stroke: { show: false },
    dataLabels: { enabled: false },
    legend: { show: false },
    plotOptions: {
      pie: {
        donut: {
          size: "72%",
          labels: {
            show: true,
            total: { show: true, label: "Total", formatter: () => shortMoney(total, currency) },
            value: { formatter: (v: string) => shortMoney(Number(v), currency) },
          },
        },
      },
    },
    tooltip: { theme: "dark", y: { formatter: (v: number) => formatMoney(v, currency) } },
  };

  return (
    <section className={`${cardClass} flex h-full min-w-0 flex-col p-4`}>
      <div className="mb-2">
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Where the Money Goes</h3>
        <p className="text-xs text-slate-500">Net pay, tax, NI and pension in {summary?.taxYear ?? "the tax year"}</p>
      </div>
      {!summary ? (
        <div className="h-[260px] animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ) : rows.length === 0 ? (
        <div className="flex h-[260px] items-center justify-center text-sm text-slate-500">No approved pay runs in this tax year yet.</div>
      ) : (
        <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-2">
          <Chart type="donut" height={240} options={options} series={rows.map((r) => r.amount)} />
          <ul className="space-y-1.5">
            {rows.map((r, i) => (
              <li key={r.name} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-slate-300">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: BREAKDOWN_COLORS[i % BREAKDOWN_COLORS.length] }} />
                  <span className="truncate">{r.name}</span>
                </span>
                <span className="tabular-nums font-semibold text-slate-900 dark:text-slate-100">{formatMoney(r.amount, currency)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
