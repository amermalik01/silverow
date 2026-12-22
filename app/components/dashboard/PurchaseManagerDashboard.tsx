// app/components/dashboard/PurchaseManagerDashboard.tsx
// Home › Purchase Manager (Procurement Head): purchases this month, purchase orders, open POs,
// active suppliers, the purchase trend against last year, purchases by category, supplier
// on-time delivery and the next purchase deliveries.
// Shown to roles with "Purchase Manager Dashboard → View" (and company admins).

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";

import { KpiCard, cardClass, makeMoney } from "./dashboardUi";
import { ComparisonBars, Donut, EmptyNote, HBars, ManagerHeader, Panel, currentMonthKey } from "./managerUi";

type Slice = { label: string; value: number; pct: number };
type PurchaseData = {
  month: string;
  label: string;
  prevLabel: string;
  currencyCode: string;
  kpis: {
    purchases: number;
    purchasesChange: number | null;
    ytdPurchases: number;
    orders: number;
    ordersChange: number | null;
    openOrders: number;
    overdueOrders: number;
    activeSuppliers: number;
  };
  trend: { label: string; current: number; previous: number }[];
  categories: { total: number; slices: Slice[] };
  suppliers: { overall: number | null; deliveries: number; suppliers: { label: string; deliveries: number; pct: number }[] };
  deliveries: { id: string; orderNo: string; supplier: string; items: string; expected: string; status: string }[];
};

async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || "Could not load the dashboard");
  return json as T;
}

const showDate = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : s;
};

const STATUS_STYLE: Record<string, string> = {
  Overdue: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900",
  "Part Received": "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
  Confirmed: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900",
};

export default function PurchaseManagerDashboard({ slug }: { slug: string }) {
  const [month, setMonth] = useState(currentMonthKey());
  const { data, error, isLoading } = useSWR<PurchaseData>(`/api/dashboard/purchase?month=${month}`, fetcher, { keepPreviousData: true });
  const money = useMemo(() => makeMoney(data?.currencyCode || "GBP"), [data?.currencyCode]);
  const k = data?.kpis;
  const year = month.slice(0, 4);

  return (
    <div className="space-y-4">
      <ManagerHeader
        icon="tabler:shopping-cart"
        title="Purchase Manager Dashboard"
        subtitle="Overall purchase performance, supplier status and incoming stock."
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
          label={`Total Purchases (${data?.label ?? ""})`}
          value={money.whole(k?.purchases ?? 0)}
          change={k ? k.purchasesChange : undefined}
          changeLabel={`vs. ${data?.prevLabel ?? "last month"}`}
          goodWhenUp={false}
          loading={!k}
          refreshing={Boolean(k) && isLoading}
          title={k ? `Year to date: ${money.exact(k.ytdPurchases)}` : undefined}
          href={`/${slug}/reports/pur_posted_inv`}
        />
        <KpiCard
          tone="sky"
          icon="tabler:shopping-cart"
          label="Purchase Orders"
          value={(k?.orders ?? 0).toLocaleString("en-GB")}
          change={k ? k.ordersChange : undefined}
          changeLabel={`vs. ${data?.prevLabel ?? "last month"}`}
          loading={!k}
          refreshing={Boolean(k) && isLoading}
          href={`/${slug}/purchases/purchase-orders`}
        />
        <KpiCard
          tone="violet"
          icon="tabler:box"
          label="Open POs"
          value={(k?.openOrders ?? 0).toLocaleString("en-GB")}
          aside={k ? (k.overdueOrders ? { text: `${k.overdueOrders} overdue`, tone: "warn" } : { text: "On schedule", tone: "good" }) : undefined}
          loading={!k}
          refreshing={Boolean(k) && isLoading}
          href={`/${slug}/purchases/purchase-orders`}
        />
        <KpiCard
          tone="rose"
          icon="tabler:users-group"
          label="Active Suppliers"
          value={(k?.activeSuppliers ?? 0).toLocaleString("en-GB")}
          aside={{ text: "12 months", hint: "Invoiced in the last 12 months" }}
          loading={!k}
          refreshing={Boolean(k) && isLoading}
          href={`/${slug}/purchases/supplier`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel icon="tabler:chart-bar" title="Purchase Trend">
          {data && data.trend.some((t) => t.current || t.previous) ? (
            <ComparisonBars data={data.trend} format={money.compact} formatExact={money.exact} currentLabel={year} previousLabel={String(Number(year) - 1)} />
          ) : (
            <EmptyNote text={isLoading ? "Loading..." : "No posted purchases in these months."} />
          )}
        </Panel>
        <Panel icon="tabler:stack-2" title="Purchases by Category" right={<span className="text-[11px] font-medium text-slate-500">Year to date</span>}>
          {data?.categories.slices.length ? (
            <Donut slices={data.categories.slices} total={data.categories.total} centerLabel="Total Purchase" format={money.whole} formatExact={money.exact} />
          ) : (
            <EmptyNote text={isLoading ? "Loading..." : "No purchase invoices this year yet."} />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel
          icon="tabler:truck-delivery"
          title="Supplier Performance (On-time Delivery)"
          right={data?.suppliers.overall !== null && data?.suppliers.overall !== undefined ? <span className="text-[12px] font-semibold text-emerald-700">{data.suppliers.overall}% overall</span> : undefined}
        >
          {data?.suppliers.suppliers.length ? (
            <HBars rows={data.suppliers.suppliers} title={(r) => `${r.label}: ${r.pct}% on time`} />
          ) : (
            <EmptyNote text={isLoading ? "Loading..." : "No received purchase orders with an expected date this year."} />
          )}
        </Panel>

        <Panel
          icon="tabler:calendar-event"
          title="Upcoming Purchase Deliveries"
          right={
            <Link href={`/${slug}/purchases/purchase-orders`} className="text-[13px] font-bold text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
              View All
            </Link>
          }
        >
          {data?.deliveries.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px]">
                <thead>
                  <tr className="bg-slate-50 text-[13px] text-black dark:bg-slate-900/60 dark:text-white">
                    <th className="rounded-l-lg px-3 py-2.5 font-bold">PO No.</th>
                    <th className="px-3 py-2.5 font-bold">Supplier</th>
                    <th className="px-3 py-2.5 font-bold">Item / Category</th>
                    <th className="px-3 py-2.5 font-bold">Expected Date</th>
                    <th className="rounded-r-lg px-3 py-2.5 font-bold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.deliveries.map((d) => (
                    <tr key={d.id}>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <Link href={`/${slug}/purchases/purchase-orders/${d.id}`} className="font-semibold text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
                          {d.orderNo}
                        </Link>
                      </td>
                      <td className="max-w-[140px] truncate px-3 py-2.5 text-black dark:text-white" title={d.supplier}>
                        {d.supplier}
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-2.5 text-black dark:text-white" title={d.items}>
                        {d.items}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-black dark:text-white">{showDate(d.expected)}</td>
                      <td className="px-3 py-2.5">
                        <span className={cn("inline-flex whitespace-nowrap rounded-lg px-2.5 py-1 text-[12px] font-bold ring-1 ring-inset", STATUS_STYLE[d.status] ?? STATUS_STYLE.Confirmed)}>
                          {d.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyNote text={isLoading ? "Loading..." : "No open purchase orders with an expected date."} />
          )}
        </Panel>
      </div>

      <p className={`${cardClass} px-4 py-2.5 text-[11px] text-slate-500`}>
        Purchases are posted purchase invoices less debit notes, before VAT, in {data?.currencyCode ?? "the base currency"}. On-time delivery compares each purchase order&apos;s first posted receipt with its expected date (year to date).
      </p>
    </div>
  );
}
