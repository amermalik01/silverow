// app/components/finance/bank-feed/BankFeedDashboard.tsx
// Finance › Bank Feed dashboard: what is left to match, approve and reconcile, money in and out
// by month, the accounts and the latest statement imports. Same layout as the Payroll dashboard.

"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import type { ApexOptions } from "apexcharts";
import useSWR from "swr";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { formatMoney } from "@/lib/hr/expense-policy";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { BankFeedSummary } from "@/types/finance/bank-feed";
import type { FilterValue } from "@/types/table";

import { LineTable, linesByStatus } from "./BankFeedTables";
import {
  AccountFilter,
  BANK_FEED_API,
  ErrorNote,
  LINE_STATUS,
  ModuleHeading,
  TableTabs,
  cardClass,
  fetchData,
  money,
  primaryButtonClass,
  secondaryButtonClass,
  shortDate,
} from "./bankFeedUi";

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

const STATUS_COLORS: Record<string, string> = {
  unmatched: "#f59e0b",
  proposed: "#8b5cf6",
  matched: "#0ea5e9",
  reconciled: "#15803d",
  ignored: "#94a3b8",
};

const shortMoney = (amount: number, currency: string) =>
  Math.abs(amount) >= 1000 ? `${formatMoney(amount / 1000, currency, 1)}k` : formatMoney(amount, currency, 0);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const TABS = [
  { key: "open", label: "To match" },
  { key: "all", label: "All transactions" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default function BankFeedDashboard() {
  const { slug } = useParams<{ slug: string }>();
  const { can } = usePermissions();
  const [accountId, setAccountId] = useState("");
  const [tab, setTab] = useState<Tab>("open");
  const [filters, setFilters] = useState<FilterValue>({});

  const { data, error } = useSWR<BankFeedSummary, Error>(
    `${BANK_FEED_API}/summary${accountId ? `?account_id=${accountId}` : ""}`,
    fetchData<BankFeedSummary>,
    { keepPreviousData: true },
  );
  const currency = data?.accounts.find((a) => a.id === accountId)?.currency ?? data?.accounts[0]?.currency ?? "GBP";
  const base = `/${slug}/finance/bank-feed`;

  const show = (next: FilterValue) => {
    setTab("all");
    setFilters(next);
    document.getElementById("bank-lines")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const k = data?.kpis;
  const kpis = [
    {
      label: "Transactions to match",
      icon: "tabler:link",
      value: k && String(k.to_match),
      sub: k && `${money(k.to_match_amount, currency)} in and out`,
      onClick: () => (setTab("open"), setFilters({})),
      title: "Show bank lines to match",
    },
    {
      label: "Waiting for approval",
      icon: "tabler:hourglass",
      value: k && String(k.waiting_approval),
      sub: "receipts, payments and journals",
      href: `${base}/approvals`,
      title: "Open the approvals",
    },
    {
      label: "Accounts to import",
      icon: "tabler:cloud-upload",
      value: k && String(k.stale_accounts),
      sub: k && `no statement for ${data?.stale_after_days} days · ${k.active_accounts} active`,
      href: `${base}/accounts`,
      title: "Accounts without a recent statement",
    },
    {
      label: "Last reconciled",
      icon: "tabler:scale",
      value: k && (k.last_reconciled ? shortDate(k.last_reconciled) : "Never"),
      sub: k && (k.unreconciled_accounts ? `${k.unreconciled_accounts} account(s) never reconciled` : "every account reconciled once"),
      href: `${base}/reconciliations`,
      title: "Open the reconciliations",
    },
  ];

  const months = data?.monthly.map((m) => `${MONTHS[Number(m.month.slice(5, 7)) - 1]} ${m.month.slice(2, 4)}`) ?? [];
  const barOptions: ApexOptions = {
    chart: { type: "bar", fontFamily: "inherit", foreColor: "#64748b", toolbar: { show: false }, zoom: { enabled: false } },
    colors: ["#15803d", "#94a3b8"],
    plotOptions: { bar: { columnWidth: "58%", borderRadius: 3, borderRadiusApplication: "end" } },
    dataLabels: { enabled: false },
    stroke: { show: true, width: 2, colors: ["transparent"] },
    legend: { show: false },
    grid: { borderColor: "rgba(148,163,184,0.25)", strokeDashArray: 4 },
    xaxis: { categories: months, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v: number) => shortMoney(v, currency) } },
    tooltip: { theme: "dark", y: { formatter: (v: number) => formatMoney(v, currency) } },
  };
  const statusCounts = data?.status_counts ?? [];
  const totalLines = statusCounts.reduce((s, c) => s + c.count, 0);
  const donutOptions: ApexOptions = {
    chart: { type: "donut", fontFamily: "inherit" },
    labels: statusCounts.map((s) => LINE_STATUS[s.status].label),
    colors: statusCounts.map((s) => STATUS_COLORS[s.status]),
    legend: { show: false },
    dataLabels: { enabled: false },
    stroke: { width: 2 },
    plotOptions: {
      pie: {
        donut: {
          size: "70%",
          labels: { show: true, total: { show: true, label: "Lines", formatter: () => String(totalLines) } },
        },
      },
    },
    tooltip: { theme: "dark" },
  };

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Finance" }, { label: "Bank Feed" }]} />

      <ModuleHeading
        icon="tabler:building-bank"
        title="Bank Feed"
        subtitle="Import bank and credit card statements, match them to the ledger and reconcile."
        actions={
          <>
            <AccountFilter accounts={data?.accounts ?? []} value={accountId} onChange={setAccountId} />
            <Link href={`${base}/reconciliations`} className={secondaryButtonClass}>
              <Icon icon="tabler:scale" className="text-base" />
              Reconcile
            </Link>
            {can("bank_feed.edit") && (
              <Link href={`${base}/settings`} className={secondaryButtonClass}>
                <Icon icon="tabler:settings" className="text-base" />
                Settings
              </Link>
            )}
            {can("bank_feed.create") && (
              <Link href={`${base}/imports/new${accountId ? `?account=${accountId}` : ""}`} className={primaryButtonClass}>
                <Icon icon="tabler:upload" className="text-base" />
                Import statement
              </Link>
            )}
          </>
        }
      />

      <ErrorNote message={error?.message} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi, i) => (
          <KpiCard
            key={kpi.label}
            tone={KPI_TONE_ORDER[i]}
            icon={kpi.icon}
            label={kpi.label}
            value={kpi.value ?? ""}
            sub={kpi.sub}
            href={kpi.href}
            onClick={kpi.onClick}
            title={kpi.title}
            loading={!kpi.value}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={`${cardClass} min-w-0 p-4 xl:col-span-8`}>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Money In and Out</h3>
              <p className="text-xs text-slate-500">Imported bank lines, last 12 months</p>
            </div>
            {data && (
              <div className="flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
                {[
                  { label: "In", color: "#15803d", total: data.monthly.reduce((s, m) => s + m.money_in, 0) },
                  { label: "Out", color: "#94a3b8", total: data.monthly.reduce((s, m) => s + m.money_out, 0) },
                ].map((s) => (
                  <span key={s.label} className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                    {s.label} · {shortMoney(s.total, currency)}
                  </span>
                ))}
              </div>
            )}
          </div>
          {data ? (
            <Chart
              type="bar"
              height={260}
              options={barOptions}
              series={[
                { name: "Money in", data: data.monthly.map((m) => m.money_in) },
                { name: "Money out", data: data.monthly.map((m) => m.money_out) },
              ]}
            />
          ) : (
            <div className="mt-2 h-[260px] animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          )}
        </section>
        <section className={`${cardClass} min-w-0 p-4 xl:col-span-4`}>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Where the Lines Are</h3>
          <p className="text-xs text-slate-500">Bank lines by status</p>
          {data ? (
            totalLines ? (
              <>
                <Chart type="donut" height={200} options={donutOptions} series={statusCounts.map((s) => s.count)} />
                <ul className="mt-2 space-y-1">
                  {statusCounts.map((s) => (
                    <li key={s.status}>
                      <button
                        type="button"
                        onClick={() => show(linesByStatus(s.status))}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLORS[s.status] }} />
                        <span className="text-slate-700 dark:text-slate-300">{LINE_STATUS[s.status].label}</span>
                        <span className="ml-auto font-semibold tabular-nums text-slate-900 dark:text-slate-100">{s.count}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="py-16 text-center text-sm text-slate-500">No statements imported yet.</p>
            )
          ) : (
            <div className="mt-2 h-[260px] animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          )}
        </section>
      </div>

      <section id="bank-lines" className={`${cardClass} min-w-0 scroll-mt-24`}>
        <TableTabs
          tabs={TABS.map((t) => ({ ...t, count: t.key === "open" ? k?.to_match : undefined }))}
          active={tab}
          onChange={(t) => (setTab(t), setFilters({}))}
        />
        <LineTable
          key={`${tab}-${accountId}`}
          slug={slug}
          accountId={accountId || undefined}
          status={tab === "open" ? "unmatched" : undefined}
          filters={filters}
          onFiltersChange={setFilters}
        />
      </section>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <section className={`${cardClass} p-4`}>
          <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:building-bank" className="text-xl text-emerald-700" />
            Accounts
          </h3>
          {!data ? (
            <div className="h-28 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : !data.accounts.length ? (
            <div className="flex flex-col items-center gap-2 py-6 text-center">
              <p className="text-sm text-slate-500">Set up a company bank or credit card account to start importing statements.</p>
              {can("bank_feed.create") && (
                <Link href={`${base}/accounts/new`} className={primaryButtonClass}>
                  <Icon icon="tabler:plus" className="text-base" />
                  Set up an account
                </Link>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.accounts
                .filter((a) => a.is_active)
                .map((a) => {
                  const diff = a.statement_balance === null ? null : Math.round((a.statement_balance - a.ledger_balance) * 100) / 100;
                  return (
                    <li key={a.id}>
                      <Link href={`${base}/accounts/${a.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <Icon icon={a.account_type === "credit_card" ? "tabler:credit-card" : "tabler:building-bank"} className="shrink-0 text-xl text-emerald-700" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {a.name} {a.account_mask && <span className="font-mono text-xs font-normal text-slate-500">{a.account_mask}</span>}
                          </p>
                          <p className="truncate text-xs text-slate-500">
                            Ledger {money(a.ledger_balance, a.currency)} · statement {money(a.statement_balance, a.currency)}
                            {a.statement_date ? ` (${shortDate(a.statement_date)})` : ""}
                            {diff !== null && diff !== 0 && <span className="text-amber-700"> · difference {money(diff, a.currency)}</span>}
                          </p>
                        </div>
                        {a.unmatched_count > 0 && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                            {a.unmatched_count} to match
                          </span>
                        )}
                        <Icon icon="tabler:chevron-right" className="text-slate-400" />
                      </Link>
                    </li>
                  );
                })}
            </ul>
          )}
        </section>

        <section className={`${cardClass} p-4`}>
          <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:file-import" className="text-xl text-emerald-700" />
            Latest Statement Imports
          </h3>
          {!data ? (
            <div className="h-28 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : !data.recent_imports.length ? (
            <p className="py-8 text-center text-sm text-slate-500">No statements imported yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recent_imports.map((i) => (
                <li key={i.id}>
                  <Link href={`${base}/imports/${i.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <span className="font-mono text-xs font-semibold text-emerald-800 dark:text-emerald-400">{i.import_no}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-slate-800 dark:text-slate-200">
                        {i.account_name} · {shortDate(i.statement_from)} – {shortDate(i.statement_to)}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {i.line_count} lines · {i.matched_count} matched · in {money(i.total_in, i.currency)} · out {money(i.total_out, i.currency)}
                      </p>
                    </div>
                    <span className="text-xs text-slate-500">{shortDate(i.created_at.slice(0, 10))}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
