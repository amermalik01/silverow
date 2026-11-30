// app/components/inventory/items/dashboard/ItemDashboard.tsx

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import {
  Change,
  Donut,
  periodRange,
  useMoney,
  type PeriodKey,
} from "@/app/components/parties/dashboard/PartyDashboard";

type DashboardData = {
  currencyCode: string;
  kpis: {
    total: number;
    totalChange: number | null;
    active: number;
    activeChange: number | null;
    newInPeriod: number;
    services: number;
    stockValue: number;
    stockQty: number;
    inStock: number;
    lowStock: number;
    outOfStock: number;
  };
  categories: { name: string; value: number }[];
  movements: { month: string; in: number; out: number }[];
  recentItems: {
    id: string;
    code: string | null;
    name: string;
    category: string | null;
    active: boolean;
    isService: boolean;
    createdAt: string | null;
  }[];
  reorderItems: {
    id: string;
    code: string | null;
    name: string;
    onHand: number;
    reorderQty: number;
  }[];
};

const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";

const CATEGORY_COLORS = ["#14532d", "#4ade80", "#bbf7d0", "#e7f8ec", "#166534", "#86efac"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const qty = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });

const shortDate = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

/* Grouped bars: stock in vs out per month */
function MovementBars({ rows }: { rows: { label: string; in: number; out: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 220;
  const padL = 44;
  const padR = 10;
  const padT = 12;
  const padB = 28;

  const max = Math.max(1, ...rows.flatMap((r) => [r.in, r.out]));
  const niceMax = (() => {
    const pow = 10 ** Math.floor(Math.log10(max));
    const step = [1, 2, 2.5, 5, 10].find((s) => s * pow * 5 >= max) ?? 10;
    return step * pow * 5;
  })();
  const ticks = [0, 1, 2, 3, 4, 5].map((i) => (niceMax / 5) * i);
  const plotW = W - padL - padR;
  const slot = plotW / Math.max(rows.length, 1);
  const barW = Math.min(18, slot / 3);
  const y = (v: number) => padT + (1 - v / niceMax) * (H - padT - padB);
  const compact = (v: number) =>
    v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${Math.round(v / 1_000)}K` : `${Math.round(v)}`;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full" preserveAspectRatio="none">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeDasharray="3 4" />
            <text x={padL - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-500 text-[11px]">
              {compact(t)}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cx = padL + slot * i + slot / 2;
          return (
            <g key={r.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={padL + slot * i} y={padT} width={slot} height={H - padT - padB} fill={hover === i ? "#f0fdf4" : "transparent"} />
              <rect x={cx - barW - 1.5} y={y(r.in)} width={barW} height={Math.max(0, y(0) - y(r.in))} rx="3" fill="#15803d" />
              <rect x={cx + 1.5} y={y(r.out)} width={barW} height={Math.max(0, y(0) - y(r.out))} rx="3" fill="#86efac" />
              <text x={cx} y={H - 8} textAnchor="middle" className="fill-slate-600 text-[11px]">
                {r.label}
              </text>
            </g>
          );
        })}
      </svg>
      {hover !== null && rows[hover] && (
        <div
          className="pointer-events-none absolute top-2 -translate-x-1/2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg"
          style={{ left: `${((padL + slot * hover + slot / 2) / W) * 100}%` }}
        >
          <p className="font-semibold">{rows[hover].label}</p>
          <p>In: {qty(rows[hover].in)}</p>
          <p>Out: {qty(rows[hover].out)}</p>
        </div>
      )}
    </div>
  );
}

type Props = {
  slug: string;
  period: PeriodKey;
  onViewAll: () => void;
};

export default function ItemDashboard({ slug, period, onViewAll }: Props) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loadedKey, setLoadedKey] = useState("");

  const range = periodRange(period);
  const requestKey = `${range.from}|${range.to}`;
  const loading = loadedKey !== requestKey;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ from: range.from, to: range.to });

    fetch(`/api/inventory/items/dashboard?${params.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load dashboard.");
        setData(body as DashboardData);
        setError("");
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load dashboard.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadedKey(requestKey);
      });

    return () => controller.abort();
  }, [range.from, range.to, requestKey]);

  const money = useMoney(data?.currencyCode || "GBP");
  const kpis = data?.kpis;
  const itemHref = (id: string) => `/${slug}/inventory/items/${id}/edit`;

  const kpiCards = [
    {
      label: "Total Items",
      value: kpis ? kpis.total.toLocaleString("en-GB") : "—",
      footer: kpis ? <Change value={kpis.totalChange} suffix=" vs. start" /> : null,
      icon: "tabler:packages",
    },
    {
      label: "Active Items",
      value: kpis ? kpis.active.toLocaleString("en-GB") : "—",
      footer: kpis ? <Change value={kpis.activeChange} /> : null,
      icon: "tabler:circle-check",
    },
    {
      label: "Stock Value",
      value: kpis ? money.full(kpis.stockValue) : "—",
      footer: kpis ? (
        <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
          {qty(kpis.stockQty)} units on hand
        </span>
      ) : null,
      icon: "tabler:coins",
    },
    {
      label: "Low Stock",
      value: kpis ? kpis.lowStock.toLocaleString("en-GB") : "—",
      footer: kpis ? (
        <span
          className={`text-sm font-semibold ${
            kpis.outOfStock > 0 ? "text-red-600 dark:text-red-400" : "text-slate-600 dark:text-slate-400"
          }`}
        >
          {kpis.outOfStock} out of stock
        </span>
      ) : null,
      icon: "tabler:alert-triangle",
      warn: Boolean(kpis && (kpis.lowStock > 0 || kpis.outOfStock > 0)),
    },
  ];

  const categoryRows = useMemo(() => {
    const rows = data?.categories ?? [];
    const top = rows.slice(0, 3);
    const otherValue = rows.slice(3).reduce((s, r) => s + r.value, 0);
    const list = otherValue > 0 ? [...top, { name: "Other", value: otherValue }] : top;
    return list.map((r, i) => ({ ...r, color: CATEGORY_COLORS[i % CATEGORY_COLORS.length] }));
  }, [data]);
  const categoryTotal = categoryRows.reduce((s, r) => s + r.value, 0);

  const movementRows = useMemo(() => {
    const rows = data?.movements ?? [];
    const multiYear = new Set(rows.map((r) => r.month.slice(0, 4))).size > 1;
    return rows.map((r) => {
      const [yy, mm] = r.month.split("-").map(Number);
      return {
        label: `${MONTHS[(mm || 1) - 1]}${multiYear ? ` ${String(yy).slice(2)}` : ""}`,
        in: r.in,
        out: r.out,
      };
    });
  }, [data]);
  const hasMovements = movementRows.some((r) => r.in > 0 || r.out > 0);

  const quickActions = [
    { label: "Add New Item", icon: "tabler:plus", href: `/${slug}/inventory/items/new` },
    { label: "Create Purchase Order", icon: "tabler:shopping-cart", href: `/${slug}/purchases/purchase-orders/create` },
    { label: "Item Categories", icon: "tabler:category", href: `/${slug}/setup/inventory/categories` },
    { label: "Warehouses", icon: "tabler:building-warehouse", href: `/${slug}/setup/inventory/warehouses` },
  ];

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400">
          <Icon icon="tabler:alert-circle" className="h-5 w-5" />
          {error}
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => (
          <div key={card.label} className={`${cardClass} flex items-center gap-4 p-5`}>
            <div
              className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full ${
                card.warn ? "bg-amber-50 dark:bg-amber-950/40" : "bg-emerald-50 dark:bg-emerald-950/40"
              }`}
            >
              <Icon
                icon={card.icon}
                className={`h-8 w-8 ${
                  card.warn ? "text-amber-600 dark:text-amber-400" : "text-emerald-800 dark:text-emerald-400"
                }`}
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{card.label}</p>
              <p className={`truncate text-2xl font-bold text-slate-950 dark:text-white ${loading ? "animate-pulse opacity-60" : ""}`}>
                {card.value}
              </p>
              {card.footer}
            </div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={`${cardClass} p-5 xl:col-span-5`}>
          <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <Icon icon="tabler:category" className="h-6 w-6 text-emerald-700" />
            Items by Category
          </h3>
          {categoryRows.length === 0 ? (
            <div className="flex h-52 flex-col items-center justify-center text-sm text-slate-400">
              <Icon icon="tabler:chart-donut-off" className="mb-2 h-9 w-9 text-slate-300" />
              {loading ? "Loading..." : "No active items yet."}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <Donut rows={categoryRows} centerValue={categoryTotal.toLocaleString("en-GB")} centerLabel="Active Items" />
              <ul className="w-full flex-1 space-y-3">
                {categoryRows.map((row) => (
                  <li key={row.name} className="flex items-center gap-3 text-sm">
                    <span className="h-4 w-4 shrink-0 rounded-md border border-slate-200/60" style={{ backgroundColor: row.color }} />
                    <span className="flex-1 truncate font-medium text-slate-800 dark:text-slate-200">{row.name}</span>
                    <span className="font-semibold tabular-nums text-slate-950 dark:text-white">
                      {categoryTotal > 0 ? Math.round((row.value / categoryTotal) * 100) : 0}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className={`${cardClass} p-5 xl:col-span-7`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
              <Icon icon="tabler:arrows-transfer-up-down" className="h-6 w-6 text-emerald-700" />
              Monthly Stock Movements
            </h3>
            <div className="flex items-center gap-3 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm bg-[#15803d]" /> Stock in
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm bg-[#86efac]" /> Stock out
              </span>
            </div>
          </div>
          {!hasMovements ? (
            <div className="flex h-56 items-center justify-center text-sm text-slate-400">
              {loading ? "Loading..." : "No stock movements in this period."}
            </div>
          ) : (
            <MovementBars rows={movementRows} />
          )}
        </section>
      </div>

      {/* Recent / reorder / quick actions */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={`${cardClass} p-5 xl:col-span-5`}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
              <Icon icon="tabler:package" className="h-6 w-6 text-emerald-700" />
              Recent Items
            </h3>
            <button type="button" onClick={onViewAll} className="text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400">
              View All
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-semibold text-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
                  <th className="rounded-l-lg px-3 py-2">Item</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Added</th>
                  <th className="rounded-r-lg px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.recentItems ?? []).map((item) => (
                  <tr key={item.id}>
                    <td className="max-w-[190px] px-3 py-2.5">
                      <Link href={itemHref(item.id)} className="block truncate font-medium text-emerald-800 hover:underline dark:text-emerald-400" title={item.name}>
                        {item.name}
                      </Link>
                      <span className="font-mono text-[11px] text-slate-400">
                        {item.code || "—"}
                        {item.isService ? " · Service" : ""}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">{item.category || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-700 dark:text-slate-300">{shortDate(item.createdAt)}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                          item.active
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400"
                            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        {item.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                  </tr>
                ))}
                {!loading && (data?.recentItems ?? []).length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-slate-400">
                      No items yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className={`${cardClass} p-5 xl:col-span-4`}>
          <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <Icon icon="tabler:alert-triangle" className="h-6 w-6 text-amber-600" />
            Reorder Needed
          </h3>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.reorderItems ?? []).map((item) => {
              const out = item.onHand <= 0;
              const pct = item.reorderQty > 0 ? Math.min(100, (item.onHand / item.reorderQty) * 100) : 0;
              return (
                <li key={item.id}>
                  <Link href={itemHref(item.id)} className="block rounded-lg py-2.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">{item.name}</p>
                        <p className="font-mono text-[11px] text-slate-400">{item.code || "—"}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${
                          out
                            ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400"
                            : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                        }`}
                      >
                        {out ? "Out of stock" : `${qty(item.onHand)} left`}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className={`h-full rounded-full ${out ? "bg-red-500" : "bg-amber-500"}`} style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-[10px] text-slate-500">Reorder at {qty(item.reorderQty)}</span>
                    </div>
                  </Link>
                </li>
              );
            })}
            {!loading && (data?.reorderItems ?? []).length === 0 && (
              <li className="flex flex-col items-center py-8 text-center text-sm text-slate-400">
                <Icon icon="tabler:circle-check" className="mb-1.5 h-8 w-8 text-emerald-300" />
                All items are above their reorder point.
              </li>
            )}
          </ul>
        </section>

        <section className={`${cardClass} p-5 xl:col-span-3`}>
          <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <Icon icon="tabler:bolt" className="h-6 w-6 text-emerald-700" />
            Quick Actions
          </h3>
          <div className="space-y-2.5">
            {quickActions.map((action) => (
              <Link
                key={action.label}
                href={action.href}
                className="group flex items-center gap-3 rounded-xl border border-slate-200 px-3.5 py-3 text-sm font-medium text-slate-800 transition-colors hover:border-emerald-300 hover:bg-emerald-50/50 dark:border-slate-700 dark:text-slate-200 dark:hover:border-emerald-800 dark:hover:bg-emerald-950/20"
              >
                <Icon icon={action.icon} className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                <span className="flex-1">{action.label}</span>
                <Icon icon="tabler:chevron-right" className="h-4 w-4 text-slate-500 transition-transform group-hover:translate-x-0.5" />
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
