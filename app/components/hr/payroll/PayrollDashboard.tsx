// app/components/hr/payroll/PayrollDashboard.tsx
// HR › Payroll dashboard: the tax year at a glance, the pay runs, cost by department and what
// is still to set up. Same layout as Expenses & Reimbursements.

"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { cardClass, primaryButtonClass, secondaryButtonClass } from "@/app/components/hr/leaves/leaveUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { taxYearOf } from "@/lib/hr/payroll/paye";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { PayrollSummary } from "@/types/hr/payroll";
import type { FilterValue } from "@/types/table";

import { PayrollBreakdownCard, PayrollTrendCard } from "./PayrollCharts";
import PayRunTable, { runsByStatus } from "./PayRunTable";
import { ErrorNote, PAYROLL_API, RunStatusChip, fetchData, money, periodText, shortDate } from "./payrollUi";

const TABS = [
  { key: "runs", label: "Pay runs" },
  { key: "departments", label: "By department" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const shiftYear = (taxYear: string, by: number) => {
  const y = Number(taxYear.slice(0, 4)) + by;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
};

function TaxYearStepper({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const btn =
    "flex h-10 w-9 items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800";
  const current = taxYearOf(new Date().toISOString().slice(0, 10));
  return (
    <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
      <button type="button" className={btn} onClick={() => onChange(shiftYear(value, -1))} aria-label="Previous tax year">
        <Icon icon="tabler:chevron-left" />
      </button>
      <span className="min-w-[96px] px-2 text-center text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">Tax year {value}</span>
      <button type="button" className={btn} disabled={value >= current} onClick={() => onChange(shiftYear(value, 1))} aria-label="Next tax year">
        <Icon icon="tabler:chevron-right" />
      </button>
    </div>
  );
}

export default function PayrollDashboard() {
  const { slug } = useParams<{ slug: string }>();
  const { can } = usePermissions();
  const [taxYear, setTaxYear] = useState(() => taxYearOf(new Date().toISOString().slice(0, 10)));
  const [tab, setTab] = useState<Tab>("runs");
  const [filters, setFilters] = useState<FilterValue>({});

  const { data: summary, error } = useSWR<PayrollSummary, Error>(`${PAYROLL_API}/summary?tax_year=${taxYear}`, fetchData<PayrollSummary>, {
    keepPreviousData: true,
  });
  const currency = summary?.currency ?? "GBP";

  const show = (next: FilterValue) => {
    setTab("runs");
    setFilters(next);
    document.getElementById("pay-runs")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const kpis = [
    {
      label: "Employees on payroll",
      icon: "tabler:users",
      value: summary && String(summary.employeesOnPayroll),
      sub: summary && (summary.employeesWithoutProfile ? `${summary.employeesWithoutProfile} without a tax profile` : "all set up"),
      href: `/${slug}/hr/payroll/employees`,
      title: "Show payroll employees",
    },
    {
      label: "Last net pay",
      icon: "tabler:cash",
      value: summary && (summary.lastRun ? money(summary.lastRun.total_net, currency) : "—"),
      sub: summary?.lastRun ? `${summary.lastRun.run_no} · ${shortDate(summary.lastRun.pay_date)}` : undefined,
      href: summary?.lastRun ? `/${slug}/hr/payroll/runs/${summary.lastRun.id}` : undefined,
      title: "Open the last pay run",
    },
    {
      label: `Payroll cost ${taxYear}`,
      icon: "tabler:building-bank",
      value: summary && money(summary.ytd.employer_cost, currency),
      sub: summary && `gross ${money(summary.ytd.gross, currency)}`,
      onClick: () => show({}),
      title: "Gross pay plus employer NI and pension",
    },
    {
      label: "Waiting for approval",
      icon: "tabler:hourglass",
      value: summary && String(summary.draftRuns),
      sub: summary && `${summary.draftRuns === 1 ? "draft run" : "draft runs"} · ${summary.approvedRuns} to pay`,
      onClick: () => show(runsByStatus("draft")),
      title: "Show draft pay runs",
    },
  ];

  const checklist = summary
    ? [
        {
          done: summary.missingAccounts.length === 0,
          text: summary.missingAccounts.length ? `Set the G/L accounts: ${summary.missingAccounts.join(", ")}` : "G/L accounts for the payroll journal",
          href: `/${slug}/hr/payroll/settings`,
        },
        {
          done: summary.employeesOnPayroll > 0,
          text: summary.employeesOnPayroll ? `${summary.employeesOnPayroll} employees on payroll` : "Switch payroll on for your employees",
          href: `/${slug}/hr/payroll/employees`,
        },
        {
          done: summary.employeesWithoutProfile === 0,
          text: summary.employeesWithoutProfile
            ? `${summary.employeesWithoutProfile} employees need a tax code and NI letter`
            : "Tax codes and NI letters",
          href: `/${slug}/hr/payroll/employees`,
        },
      ]
    : [];

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR", href: `/${slug}/hr` }, { label: "Payroll" }]} />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:report-money" className="text-[26px]" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Payroll</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Run UK PAYE payroll: calculate pay, approve the run, post the journal and pay your people.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TaxYearStepper value={taxYear} onChange={setTaxYear} />
          <Link href={`/${slug}/hr/payroll/elements`} className={secondaryButtonClass}>
            <Icon icon="tabler:list-details" className="text-base" />
            Pay elements
          </Link>
          {can("hr_payroll.edit") && (
            <Link href={`/${slug}/hr/payroll/settings`} className={secondaryButtonClass}>
              <Icon icon="tabler:settings" className="text-base" />
              Settings
            </Link>
          )}
          {can("hr_payroll.create") && (
            <Link href={`/${slug}/hr/payroll/runs/new`} className={primaryButtonClass}>
              <Icon icon="tabler:plus" className="text-base" />
              New pay run
            </Link>
          )}
        </div>
      </div>

      <ErrorNote message={error?.message} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k, i) => (
          <KpiCard
            key={k.label}
            tone={KPI_TONE_ORDER[i]}
            icon={k.icon}
            label={k.label}
            value={k.value ?? ""}
            sub={k.sub}
            href={k.href}
            onClick={k.onClick}
            title={k.title}
            loading={!k.value}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-7">
          <PayrollTrendCard summary={summary} />
        </div>
        <div className="min-w-0 xl:col-span-5">
          <PayrollBreakdownCard summary={summary} />
        </div>
      </div>

      <section id="pay-runs" className={`${cardClass} min-w-0 scroll-mt-24`}>
        <div className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200 px-3 pt-2 dark:border-slate-800">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                tab === t.key
                  ? "border-emerald-700 bg-emerald-50 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60"
              }`}
            >
              {t.label}
              {t.key === "runs" && (summary?.draftRuns ?? 0) > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                  {summary?.draftRuns}
                </span>
              )}
            </button>
          ))}
        </div>
        {tab === "runs" && <PayRunTable slug={slug} taxYear={taxYear} filters={filters} onFiltersChange={setFilters} />}
        {tab === "departments" && (
          <div className="p-4">
            {!summary?.departments.length ? (
              <p className="py-8 text-center text-sm text-slate-500">No approved pay runs in {taxYear} yet.</p>
            ) : (
              <ul className="space-y-3">
                {summary.departments.map((d) => {
                  const max = summary.departments[0].gross || 1;
                  return (
                    <li key={d.name}>
                      <div className="mb-1 flex items-center justify-between text-sm">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {d.name} <span className="text-xs font-normal text-slate-500">· {d.employees} people</span>
                        </span>
                        <span className="tabular-nums font-semibold text-slate-900 dark:text-slate-100">{money(d.gross, currency)}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(3, (d.gross / max) * 100)}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <section className={`${cardClass} p-4`}>
          <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:calendar-dollar" className="text-xl text-emerald-700" />
            Last pay run
          </h3>
          {!summary ? (
            <div className="h-28 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : !summary.lastRun ? (
            <div className="flex flex-col items-center gap-2 py-6 text-center">
              <p className="text-sm text-slate-500">No pay run has been approved yet.</p>
              {can("hr_payroll.create") && (
                <Link href={`/${slug}/hr/payroll/runs/new`} className={primaryButtonClass}>
                  <Icon icon="tabler:plus" className="text-base" />
                  Start the first pay run
                </Link>
              )}
            </div>
          ) : (
            <Link href={`/${slug}/hr/payroll/runs/${summary.lastRun.id}`} className="block rounded-lg border border-slate-200 p-3 hover:border-emerald-300 dark:border-slate-800">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-sm font-semibold text-emerald-800 dark:text-emerald-400">{summary.lastRun.run_no}</span>
                <RunStatusChip status={summary.lastRun.status} />
              </div>
              <p className="mb-3 text-xs text-slate-500">
                {periodText(summary.lastRun.period_start, summary.lastRun.period_end)} · paid {shortDate(summary.lastRun.pay_date)} ·{" "}
                {summary.lastRun.employee_count} employees
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ["Gross", summary.lastRun.total_gross],
                  ["Tax + NI", summary.lastRun.total_tax + summary.lastRun.total_employee_ni],
                  ["Net", summary.lastRun.total_net],
                  ["Employer cost", summary.lastRun.total_employer_cost],
                ].map(([label, value]) => (
                  <div key={label as string} className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-slate-800/60">
                    <p className="text-[11px] text-slate-500">{label}</p>
                    <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{money(value as number, currency)}</p>
                  </div>
                ))}
              </div>
            </Link>
          )}
        </section>

        <section className={`${cardClass} p-4`}>
          <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:checklist" className="text-xl text-emerald-700" />
            Ready to run payroll?
          </h3>
          {!summary ? (
            <div className="h-28 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : (
            <ul className="space-y-2">
              {checklist.map((c) => (
                <li key={c.text}>
                  <Link href={c.href} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <Icon
                      icon={c.done ? "tabler:circle-check-filled" : "tabler:circle-dashed"}
                      className={`shrink-0 text-lg ${c.done ? "text-emerald-600" : "text-amber-500"}`}
                    />
                    <span className={c.done ? "text-slate-600 dark:text-slate-400" : "font-medium text-slate-900 dark:text-slate-100"}>{c.text}</span>
                    <Icon icon="tabler:chevron-right" className="ml-auto text-slate-400" />
                  </Link>
                </li>
              ))}
              <li className="px-2 pt-1 text-xs text-slate-500">
                Year to date ({taxYear}): tax {money(summary.ytd.tax, currency)} · employee NI {money(summary.ytd.employee_ni, currency)} · employer NI{" "}
                {money(summary.ytd.employer_ni, currency)} · pension {money(summary.ytd.pension, currency)}
              </li>
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
