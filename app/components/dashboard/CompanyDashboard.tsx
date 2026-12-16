// app/components/dashboard/CompanyDashboard.tsx
// Company overview: finance KPIs, income vs expenses, cash flow,
// receivables & payables, recent transactions, operations and quick actions.
// Shown to company admins and roles with "Company Dashboard → View".

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Icon } from "@iconify/react";

import {
  periodRange,
  type PeriodKey,
} from "@/app/components/parties/dashboard/PartyDashboard";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { cn } from "@/lib/utils";
import type { PermissionCode } from "@/types/rbac";

import IncomeExpenseChart, { type TrendMonth } from "./IncomeExpenseChart";
import {
  CardTitle,
  KpiCard,
  StatTile,
  cardClass,
  makeMoney,
} from "./dashboardUi";

/* ------------------------------------------------------------------ */
/* Types                                                                */
/* ------------------------------------------------------------------ */

type RecentTransaction = {
  id: string;
  side: "customer" | "supplier";
  kind:
    | "sales_invoice"
    | "purchase_invoice"
    | "payment"
    | "credit"
    | "refund"
    | "other";
  documentType: string;
  documentNo: string | null;
  documentId: string | null;
  partyName: string;
  amount: number;
  date: string;
};

type CompanyData = {
  currencyCode: string;
  basis: "gl" | "ledger";
  kpis: {
    income: number;
    incomeChange: number | null;
    expenses: number;
    expensesChange: number | null;
    profit: number;
    profitChange: number | null;
    /** Debit − credit on the bank accounts in the chart of accounts, at the period end. */
    bankBalance: number;
    bankBalanceChange: number | null;
    bankAccounts: number;
  };
  balances: {
    receivables: number;
    receivablesOverdue: number;
    payables: number;
    payablesOverdue: number;
  };
  recent: RecentTransaction[];
  operations: {
    openOrders: number | null;
    lowStock: number | null;
    pendingReturns: number | null;
    openTickets: number | null;
    openPurchaseOrders: number | null;
  };
};

type TrendData = {
  year: number;
  basis: "gl" | "ledger";
  months: TrendMonth[];
  totals: { income: number; expenses: number };
};
type CashFlowData = { cashIn: number; cashOut: number; net: number };

async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new Error((json as { error?: string }).error || "Could not load");
  return json as T;
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                         */
/* ------------------------------------------------------------------ */

type CashKey = "this_month" | "last_month" | "this_quarter" | "this_year";

const CASH_OPTIONS: { key: CashKey; label: string }[] = [
  { key: "this_month", label: "This Month" },
  { key: "last_month", label: "Last Month" },
  { key: "this_quarter", label: "This Quarter" },
  { key: "this_year", label: "This Year" },
];

function cashRange(key: CashKey): { from: string; to: string } {
  if (key === "last_month") {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 0);
    const f = (d: Date) =>
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return { from: f(first), to: f(last) };
  }
  const { from, to } = periodRange(key as PeriodKey);
  return { from, to };
}

function MiniSelect<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { key: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="relative">
      <select
        aria-label={label}
        value={String(value)}
        onChange={(e) => {
          const picked = options.find((o) => String(o.key) === e.target.value);
          if (picked) onChange(picked.key);
        }}
        className="h-9 appearance-none rounded-xl border border-slate-200 bg-white pl-3 pr-8 text-[13px] font-medium text-slate-800 outline-none transition hover:bg-slate-50 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
      >
        {options.map((o) => (
          <option key={String(o.key)} value={String(o.key)}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon
        icon="tabler:chevron-down"
        className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-500"
      />
    </div>
  );
}

const TX_META: Record<
  RecentTransaction["kind"],
  { icon: string; tone: string; label: (side: string) => string }
> = {
  sales_invoice: {
    icon: "tabler:file-invoice",
    tone: "bg-emerald-50 text-emerald-700",
    label: () => "Sales Invoice",
  },
  purchase_invoice: {
    icon: "tabler:file-dollar",
    tone: "bg-rose-50 text-rose-600",
    label: () => "Supplier Bill",
  },
  payment: {
    icon: "tabler:building-bank",
    tone: "bg-emerald-50 text-emerald-800",
    label: (side) =>
      side === "supplier" ? "Payment Made" : "Payment Received",
  },
  credit: {
    icon: "tabler:receipt-refund",
    tone: "bg-sky-50 text-sky-600",
    label: (side) => (side === "supplier" ? "Debit Note" : "Credit Note"),
  },
  refund: {
    icon: "tabler:arrow-back-up",
    tone: "bg-amber-50 text-amber-600",
    label: () => "Refund",
  },
  other: {
    icon: "tabler:file-text",
    tone: "bg-slate-100 text-slate-600",
    label: () => "Entry",
  },
};

function shortDate(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, today)) return "Today";
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (sameDay(d, yesterday)) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                            */
/* ------------------------------------------------------------------ */

export default function CompanyDashboard({
  slug,
  period,
  hideAmounts = false,
}: {
  slug: string;
  /** Show every amount as "*****" (the eye button on the home page). */
  hideAmounts?: boolean;
  /** Chosen in the page header (DashboardHome), next to the view tabs. */
  period: PeriodKey;
}) {
  const { can, canOpen } = usePermissions();
  const thisYear = new Date().getFullYear();

  const [year, setYear] = useState<number>(thisYear);
  const [cashKey, setCashKey] = useState<CashKey>("this_month");

  const range = periodRange(period);
  const cash = cashRange(cashKey);

  const main = useSWR<CompanyData>(
    `/api/dashboard/company?from=${range.from}&to=${range.to}`,
    fetcher,
    {
      keepPreviousData: true,
    },
  );
  const trend = useSWR<TrendData>(
    `/api/dashboard/company/trend?year=${year}`,
    fetcher,
    { keepPreviousData: true },
  );
  const cashFlow = useSWR<CashFlowData>(
    `/api/dashboard/company/cash-flow?from=${cash.from}&to=${cash.to}`,
    fetcher,
    {
      keepPreviousData: true,
    },
  );

  const data = main.data;
  const money = useMemo(
    () => makeMoney(data?.currencyCode || "GBP", hideAmounts),
    [data?.currencyCode, hideAmounts],
  );
  const loading = !data && !main.error;

  const link = (path: string) =>
    canOpen(`/${slug}${path}`, slug) ? `/${slug}${path}` : undefined;

  const quickActions = [
    {
      label: "Create Sales Order",
      icon: "tabler:shopping-cart-plus",
      path: "/sales/orders/new",
      perm: "sales_order.create",
    },
    {
      label: "Create Purchase Order",
      icon: "tabler:package",
      path: "/purchases/purchase-orders/create",
      perm: "purchase_order.create",
    },
    {
      label: "Add New Customer",
      icon: "tabler:user-plus",
      path: "/sales/customer/new",
      perm: "customer.create",
    },
    {
      label: "Add New Supplier",
      icon: "tabler:users-plus",
      path: "/purchases/supplier/new",
      perm: "supplier.create",
    },
  ].filter((a) => can(a.perm as PermissionCode));

  if (main.error && !data) {
    return (
      <div
        className={cn(
          cardClass,
          "flex flex-col items-center gap-2 px-6 py-14 text-center",
        )}
      >
        <Icon icon="tabler:chart-bar-off" className="size-9 text-rose-500" />
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          {main.error.message}
        </p>
        <button
          type="button"
          onClick={() => void main.mutate()}
          className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900"
        >
          <Icon icon="tabler:refresh" className="size-4" />
          Try again
        </button>
      </div>
    );
  }

  const k = data?.kpis;
  const ops = data?.operations;
  const balances = data?.balances;
  const yearOptions = [thisYear, thisYear - 1, thisYear - 2].map((y) => ({
    key: y,
    label:
      y === thisYear
        ? `This Year (${y})`
        : y === thisYear - 1
          ? `Last Year (${y})`
          : String(y),
  }));

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon="tabler:trending-up"
          label="Total Income"
          tone="emerald"
          value={money.whole(k?.income ?? 0)}
          change={k?.incomeChange}
          loading={loading}
          href={link("/reports/fin_pl_stmt")}
        />
        <KpiCard
          icon="tabler:coins"
          label="Total Expenses"
          tone="sky"
          value={money.whole(k?.expenses ?? 0)}
          change={k?.expensesChange}
          goodWhenUp={false}
          loading={loading}
          href={link("/reports/fin_pl_stmt")}
        />
        <KpiCard
          icon="tabler:chart-bar"
          label="Net Profit"
          tone="violet"
          value={money.whole(k?.profit ?? 0)}
          change={k?.profitChange}
          loading={loading}
          href={link("/reports/fin_pl_stmt")}
        />
        <KpiCard
          icon="tabler:building-bank"
          label="Bank Balance"
          tone="rose"
          value={money.whole(k?.bankBalance ?? 0)}
          change={k?.bankBalanceChange}
          sub={k ? `${k.bankAccounts} ${k.bankAccounts === 1 ? "account" : "accounts"}` : undefined}
          changeLabel="vs. previous period end"
          title={`Debit − credit on bank accounts in the chart of accounts, as at ${new Date(`${range.to}T00:00:00`).toLocaleDateString("en-GB")}`}
          loading={loading}
          href={link("/finance/chart-of-accounts")}
        />
      </div>

      {/* Chart + side cards */}
      <div className="grid gap-4 xl:grid-cols-12">
        <section className={cn(cardClass, "p-5 xl:col-span-8")}>
          <CardTitle
            icon="tabler:chart-histogram"
            title="Income vs Expenses"
            subtitle={
              trend.data
                ? `${money.whole(trend.data.totals.income)} Income | ${money.whole(trend.data.totals.expenses)} Expenses | ${trend.data.year}`
                : undefined
            }
            right={
              <div className="flex items-center gap-4">
                <div className="hidden items-center gap-4 text-[12px] font-medium text-slate-700 sm:flex dark:text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <span className="size-3 rounded-sm bg-[#1b7a34]" />
                    Income
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-3 rounded-sm bg-[#a3e27a]" />
                    Expenses
                  </span>
                </div>
                <MiniSelect
                  label="Year"
                  value={year}
                  options={yearOptions}
                  onChange={setYear}
                />
              </div>
            }
          />
          {trend.data ? (
            <IncomeExpenseChart
              months={trend.data.months}
              format={money.compact}
              formatExact={money.whole}
            />
          ) : trend.error ? (
            <p className="py-24 text-center text-sm text-black">
              {trend.error.message}
            </p>
          ) : (
            <div className="h-[260px] animate-pulse rounded-xl bg-slate-50 dark:bg-slate-900" />
          )}
          {trend.data && (
            <p className="mt-1 flex items-center gap-1 text-[11px] text-black">
              <Icon icon="tabler:info-circle" className="size-3.5" />
              {trend.data.basis === "gl"
                ? "From posted general ledger entries (revenue, cost of sales and expense accounts)."
                : "From posted invoices: sales minus credit notes, purchases minus debit notes."}
            </p>
          )}
        </section>

        <div className="grid gap-4 xl:col-span-4">
          {/* Cash flow */}
          <section className={cn(cardClass, "p-5")}>
            <CardTitle
              icon="tabler:arrows-exchange"
              title="Cash Flow"
              right={
                <MiniSelect
                  label="Cash flow period"
                  value={cashKey}
                  options={CASH_OPTIONS}
                  onChange={setCashKey}
                />
              }
            />
            <div className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
                  <span className="size-2.5 rounded-full bg-[#7bd35a]" />
                  Cash In
                </span>
                <span className="font-bold text-slate-900 dark:text-white pr-3">
                  {cashFlow.data ? money.whole(cashFlow.data.cashIn) : "…"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
                  <span className="size-2.5 rounded-full bg-[#1b7a34]" />
                  Cash Out
                </span>
                <span className="font-bold text-slate-900 dark:text-white pr-3">
                  {cashFlow.data ? money.whole(cashFlow.data.cashOut) : "…"}
                </span>
              </div>
              <div
                className={cn(
                  "mt-1 flex items-center justify-between rounded-xl px-3 py-2.5 font-bold",
                  (cashFlow.data?.net ?? 0) >= 0
                    ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300",
                )}
              >
                <span>Net Cash Flow</span>
                <span>
                  {cashFlow.data ? money.whole(cashFlow.data.net) : "…"}
                </span>
              </div>
            </div>
          </section>

          {/* Receivables & payables */}
          <section className={cn(cardClass, "p-5")}>
            <CardTitle icon="tabler:coins" title="Receivables & Payables" />
            <div className="grid grid-cols-2 gap-3">
              {[
                {
                  label: "Receivables",
                  value: balances?.receivables ?? 0,
                  overdue: balances?.receivablesOverdue ?? 0,
                  href: link("/reports/sales_ageing"),
                  cls: "bg-emerald-50 dark:bg-emerald-950/30",
                  arrow: "text-emerald-700",
                },
                {
                  label: "Payables",
                  value: balances?.payables ?? 0,
                  overdue: balances?.payablesOverdue ?? 0,
                  href: link("/reports/pur_supp_ageing"),
                  cls: "bg-rose-50 dark:bg-rose-950/30",
                  arrow: "text-rose-600",
                },
              ].map((t) => {
                const inner = (
                  <>
                    <div className="min-w-0">
                      <p className="text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                        {t.label}
                      </p>
                      <p className="truncate text-lg font-extrabold text-slate-900 dark:text-white">
                        {loading ? "…" : money.whole(t.value)}
                      </p>
                      <p className="truncate text-[10px] text-slate-500">
                        {t.overdue > 0
                          ? `${money.whole(t.overdue)} overdue`
                          : "Nothing overdue"}
                      </p>
                    </div>
                    <Icon
                      icon="tabler:arrow-right"
                      className={cn(
                        "size-5 shrink-0 transition group-hover:translate-x-0.5",
                        t.arrow,
                      )}
                    />
                  </>
                );
                const cls = cn(
                  "group flex items-center justify-between gap-2 rounded-xl p-3.5",
                  t.cls,
                );
                return t.href ? (
                  <Link key={t.label} href={t.href} className={cls}>
                    {inner}
                  </Link>
                ) : (
                  <div key={t.label} className={cls}>
                    {inner}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* Bottom row */}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {/* Recent transactions */}
        <section className={cn(cardClass, "p-5")}>
          <CardTitle
            icon="tabler:file-text"
            title="Recent Transactions"
            right={
              link("/reports/sales_posted_inv") ? (
                <Link
                  href={link("/reports/sales_posted_inv")!}
                  className="text-[13px] font-bold text-emerald-700 underline-offset-2 hover:underline"
                >
                  View All
                </Link>
              ) : undefined
            }
          />
          {loading ? (
            <div className="space-y-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-8 animate-pulse rounded-lg bg-slate-50 dark:bg-slate-900"
                />
              ))}
            </div>
          ) : data?.recent.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recent.map((tx) => {
                const meta = TX_META[tx.kind];
                const href =
                  tx.documentId && tx.kind === "sales_invoice"
                    ? link(`/sales/invoices/${tx.documentId}`)
                    : tx.documentId && tx.kind === "purchase_invoice"
                      ? link(`/purchases/purchase-invoices/${tx.documentId}`)
                      : undefined;
                const row = (
                  <>
                    <span
                      className={cn(
                        "flex size-7 shrink-0 items-center justify-center rounded-lg",
                        meta.tone,
                      )}
                    >
                      <Icon icon={meta.icon} className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-bold text-slate-900 dark:text-white">
                        {tx.documentNo || "—"}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {meta.label(tx.side)}
                        {tx.partyName ? ` – ${tx.partyName}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[13px] font-bold text-slate-900 dark:text-white">
                        {money.exact(tx.amount)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {shortDate(tx.date)}
                      </p>
                    </div>
                  </>
                );
                return (
                  <li key={`${tx.side}-${tx.id}`}>
                    {href ? (
                      <Link
                        href={href}
                        className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-emerald-50/50"
                      >
                        {row}
                      </Link>
                    ) : (
                      <div className="flex items-center gap-3 py-2">{row}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-10 text-center text-sm text-slate-500">
              No posted transactions yet.
            </p>
          )}
        </section>

        {/* Operations */}
        <section className={cn(cardClass, "p-5")}>
          <CardTitle icon="tabler:box" title="Operations Overview" />
          <div className="grid grid-cols-2 gap-3">
            <StatTile
              icon="tabler:truck"
              label="Open Orders"
              value={ops?.openOrders ?? null}
              href={link("/sales/orders")}
            />
            <StatTile
              icon="tabler:package"
              label="Low Stock Items"
              value={ops?.lowStock ?? null}
              tone="amber"
              hint="At or below reorder qty"
              href={link("/reports/stock_availability")}
            />
            <StatTile
              icon="tabler:refresh"
              label="Pending Returns"
              value={ops?.pendingReturns ?? null}
              tone="rose"
              href={link("/sales/returns")}
            />
            <StatTile
              icon="tabler:tool"
              label="Service Tickets"
              value={ops?.openTickets ?? null}
              href={link("/sales/support-ticket")}
            />
          </div>
        </section>

        {/* Quick actions */}
        <section
          className={cn(
            cardClass,
            "overflow-hidden lg:col-span-2 xl:col-span-1",
          )}
        >
          {/* Header: same as the Quick Actions card on the module dashboards */}
          <div className="flex items-center gap-3 border-b border-emerald-200/80 bg-gradient-to-br from-emerald-100 to-white px-5 py-4 dark:border-emerald-900/60 dark:from-emerald-950/40 dark:to-[#11161D]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-300 text-emerald-950 shadow-[0_0_16px_rgba(110,231,183,0.45)]">
              <Icon icon="tabler:bolt" className="h-5.5 w-5.5" />
            </span>
            <div className="leading-tight">
              <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                Quick Actions
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-emerald-100/70">
                Shortcuts to common tasks
              </p>
            </div>
          </div>
          <div className="p-5">
            {quickActions.length ? (
              <div className="grid grid-cols-2 gap-3">
                {quickActions.map((a) => (
                  <Link
                    key={a.label}
                    href={`/${slug}${a.path}`}
                    className="group flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-4 text-center transition hover:-translate-y-0.5 hover:border-emerald-400 hover:bg-emerald-50/50 hover:shadow-sm dark:border-slate-700 dark:hover:bg-emerald-950/20"
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors bg-emerald-600 text-white`}
                    >
                      <Icon
                        icon={a.icon}
                        className="h-4.5 w-4.5 text-white transition group-hover:scale-110 dark:text-emerald-400"
                      />
                    </span>
                    <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                      {a.label}
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-slate-500">
                No quick actions for your roles.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
