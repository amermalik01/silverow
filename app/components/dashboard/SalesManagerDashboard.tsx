// app/components/dashboard/SalesManagerDashboard.tsx
// Home › Sales Manager: sales this month, orders, active and new customers, the sales trend
// against last year, sales by product and by customer group, and the top customers.
// Shown to roles with "Sales Manager Dashboard → View" (and company admins).

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Icon } from "@iconify/react";

import { KpiCard, cardClass, makeMoney } from "./dashboardUi";
import { ComparisonBars, Donut, EmptyNote, Growth, HBars, ManagerHeader, Panel, currentMonthKey } from "./managerUi";

type Slice = { label: string; value: number; pct: number };
type SalesData = {
  month: string;
  label: string;
  prevLabel: string;
  currencyCode: string;
  kpis: {
    sales: number;
    salesChange: number | null;
    ytdSales: number;
    orders: number;
    ordersChange: number | null;
    activeCustomers: number;
    newCustomers: number;
    newCustomersMonth: number;
  };
  trend: { label: string; current: number; previous: number }[];
  products: { total: number; slices: Slice[] };
  groups: { total: number; slices: Slice[] };
  topCustomers: { id: string; name: string; code: string | null; sales: number; orders: number; growth: number | null }[];
};

async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || "Could not load the dashboard");
  return json as T;
}

export default function SalesManagerDashboard({ slug }: { slug: string }) {
  const [month, setMonth] = useState(currentMonthKey());
  const { data, error, isLoading } = useSWR<SalesData>(`/api/dashboard/sales?month=${month}`, fetcher, { keepPreviousData: true });
  const money = useMemo(() => makeMoney(data?.currencyCode || "GBP"), [data?.currencyCode]);
  const k = data?.kpis;
  const year = month.slice(0, 4);

  return (
    <div className="space-y-4">
      <ManagerHeader
        icon="tabler:chart-bar"
        title="Sales Manager Dashboard"
        subtitle="Overall sales performance, orders and key customer insights."
        month={month}
        onMonth={setMonth}
        loading={isLoading}
      />

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <Icon icon="tabler:alert-circle" className="size-5" />
          {error instanceof Error ? error.message : "Could not load the dashboard"}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          tone="emerald"
          icon="tabler:stack-2"
          label={`Total Sales (${data?.label ?? ""})`}
          value={money.whole(k?.sales ?? 0)}
          change={k ? k.salesChange : undefined}
          changeLabel={`vs. ${data?.prevLabel ?? "last month"}`}
          loading={!k}
          refreshing={Boolean(k) && isLoading}
          title={k ? `Year to date: ${money.exact(k.ytdSales)}` : undefined}
          href={`/${slug}/reports/sales_posted_inv`}
        />
        <KpiCard
          tone="sky"
          icon="tabler:shopping-cart"
          label="Total Orders"
          value={(k?.orders ?? 0).toLocaleString("en-GB")}
          change={k ? k.ordersChange : undefined}
          changeLabel={`vs. ${data?.prevLabel ?? "last month"}`}
          loading={!k}
          refreshing={Boolean(k) && isLoading}
          href={`/${slug}/sales/orders`}
        />
        <KpiCard
          tone="violet"
          icon="tabler:heart-handshake"
          label="Active Customers"
          value={(k?.activeCustomers ?? 0).toLocaleString("en-GB")}
          aside={{ text: "12 months", hint: "Invoiced in the last 12 months" }}
          loading={!k}
          refreshing={Boolean(k) && isLoading}
          href={`/${slug}/sales/customer`}
        />
        <KpiCard
          tone="rose"
          icon="tabler:target-arrow"
          label={`New Customers (${year})`}
          value={(k?.newCustomers ?? 0).toLocaleString("en-GB")}
          aside={k ? { text: `+${k.newCustomersMonth} in ${data?.label.slice(0, 3)}`, tone: k.newCustomersMonth ? "good" : "neutral" } : undefined}
          loading={!k}
          refreshing={Boolean(k) && isLoading}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel icon="tabler:chart-bar" title="Sales Trend">
          {data && data.trend.some((t) => t.current || t.previous) ? (
            <ComparisonBars data={data.trend} format={money.compact} formatExact={money.exact} currentLabel={year} previousLabel={String(Number(year) - 1)} />
          ) : (
            <EmptyNote text={isLoading ? "Loading..." : "No posted sales in these months."} />
          )}
        </Panel>
        <Panel icon="tabler:chart-donut-3" title="Sales by Product" right={<span className="text-[11px] font-medium text-slate-500">Year to date</span>}>
          {data?.products.slices.length ? (
            <Donut slices={data.products.slices} total={data.products.total} centerLabel="Total Sales" format={money.whole} formatExact={money.exact} />
          ) : (
            <EmptyNote text={isLoading ? "Loading..." : "No item sales this year yet."} />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel icon="tabler:users-group" title="Sales by Customer Group" right={<span className="text-[11px] font-medium text-slate-500">Year to date</span>}>
          {data?.groups.slices.length ? (
            <HBars rows={data.groups.slices} title={(r) => `${r.label}: ${money.exact(data.groups.slices.find((s) => s.label === r.label)?.value ?? 0)}`} />
          ) : (
            <EmptyNote text={isLoading ? "Loading..." : "No sales this year yet."} />
          )}
        </Panel>

        <Panel icon="tabler:trophy" title={`Top Customers (${year})`}>
          {data?.topCustomers.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px]">
                <thead>
                  <tr className="bg-slate-50 text-[13px] text-black dark:bg-slate-900/60 dark:text-white">
                    <th className="rounded-l-lg px-3 py-2.5 font-bold">Customer</th>
                    <th className="px-3 py-2.5 text-right font-bold">Total Sales</th>
                    <th className="px-3 py-2.5 text-right font-bold">Orders</th>
                    <th className="rounded-r-lg px-3 py-2.5 text-right font-bold">Growth vs. {data.prevLabel}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.topCustomers.map((c) => (
                    <tr key={c.id}>
                      <td className="max-w-[220px] px-3 py-2.5">
                        <Link href={`/${slug}/sales/customer/${c.id}`} className="block truncate font-semibold text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400" title={c.code ? `${c.code} – ${c.name}` : c.name}>
                          {c.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-black dark:text-white">{money.whole(c.sales)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-black dark:text-white">{c.orders}</td>
                      <td className="px-3 py-2.5 text-right">
                        <Growth value={c.growth} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyNote text={isLoading ? "Loading..." : "No customer sales this year yet."} />
          )}
        </Panel>
      </div>

      <p className={`${cardClass} px-4 py-2.5 text-[11px] text-slate-500`}>
        Sales are posted invoices less credit notes, before VAT, in {data?.currencyCode ?? "the base currency"}. Orders are sales orders dated in the month. Growth compares {data?.label ?? "this month"} with {data?.prevLabel ?? "last month"}.
      </p>
    </div>
  );
}
