// app/components/energy/sites/dashboard/SiteDashboard.tsx
// Energy Sites dashboard: same layout and theme as the Items dashboard.

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import QuickActionsCard from "@/app/components/shared/QuickActionsCard";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";

import {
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
    inactive: number;
    newInPeriod: number;
    approvedKw: number;
    requestedKw: number;
    bessKw: number;
    bessUnits: number;
    meters: number;
    outstanding: number;
    overdue: number;
    overdueCount: number;
    revenue: number;
    revenueChange: number | null;
    revenueSites: number;
  };
  functions: { name: string; value: number }[];
  paymentReminders: {
    id: string;
    siteId: string;
    siteNo: string | null;
    siteName: string | null;
    description: string | null;
    reference: string | null;
    dueDate: string | null;
    amount: number;
    paid: number;
    outstanding: number;
    daysLeft: number;
    currency: string;
  }[];
  recentSites: {
    id: string;
    siteNo: string | null;
    siteName?: string | null;
    dno: string | null;
    mpan: string | null;
    active: boolean;
    createdAt: string | null;
  }[];
  servicesDue: {
    id: string;
    siteNo: string | null;
    serviceType: string | null;
    lastService: string | null;
    nextService: string | null;
    daysLeft: number;
  }[];
};

const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";

const FUNCTION_COLORS = ["#14532d", "#4ade80", "#bbf7d0", "#e7f8ec", "#166534", "#86efac"];

const FUNCTION_LABELS: Record<string, string> = {
  TRADING: "Energy Trading",
  UPS: "UPS",
  PEAK_SHAVING: "Peak Shaving",
  BACKUP: "Backup Power",
  OTHER: "Other",
};
const SERVICE_LABELS: Record<string, string> = {
  PREVENTIVE: "Preventive",
  MAINTENANCE: "Maintenance",
  REPAIR: "Repair",
  INSPECTION: "Inspection",
  OTHER: "Other",
};
const nice = (map: Record<string, string>, v: string | null) =>
  v
    ? map[v.toUpperCase()] ??
      // Codes (PEAK_SHAVING) are tidied; names from the setup lists are shown as entered
      (/^[A-Z0-9_]+$/.test(v) && v.includes("_")
        ? v.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
        : v)
    : "—";

/** Connection capacity in kWh (MWh from 1,000 kWh). */
const power = (kwh: number) =>
  kwh >= 1000
    ? `${(kwh / 1000).toLocaleString("en-GB", { maximumFractionDigits: 2 })} MWh`
    : `${kwh.toLocaleString("en-GB", { maximumFractionDigits: 1 })} kWh`;

const shortDate = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

type Props = {
  slug: string;
  period: PeriodKey;
  onViewAll: () => void;
};

export default function SiteDashboard({ slug, period, onViewAll }: Props) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loadedKey, setLoadedKey] = useState("");

  const range = periodRange(period);
  const requestKey = `${range.from}|${range.to}`;
  const loading = loadedKey !== requestKey;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ from: range.from, to: range.to });

    fetch(`/api/energy/site/dashboard?${params.toString()}`, {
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
  const siteHref = (id: string) => `/${slug}/energy/sites/${id}`;

  const kpiCards: {
    label: string;
    value: string;
    icon: string;
    change?: number | null;
    changeLabel?: string;
    aside?: { text: string; hint?: string; tone?: "neutral" | "warn" | "bad" | "good" };
  }[] = [
    {
      label: "Total Sites",
      value: kpis ? kpis.total.toLocaleString("en-GB") : "—",
      change: kpis?.totalChange ?? null,
      changeLabel: "vs. start of period",
      icon: "tabler:building-factory-2",
    },
    {
      label: "Active Sites",
      value: kpis ? kpis.active.toLocaleString("en-GB") : "—",
      change: kpis?.activeChange ?? null,
      icon: "tabler:circle-check",
    },
    {
      label: "Approved Capacity",
      value: kpis ? power(kpis.approvedKw) : "—",
      aside: kpis ? { text: `${kpis.bessUnits} BESS`, hint: `${kpis.meters} meters` } : undefined,
      icon: "tabler:bolt",
    },
    {
      label: "Revenue",
      value: kpis ? money.full(kpis.revenue) : "—",
      change: kpis?.revenueChange ?? null,
      changeLabel: "vs. previous period",
      icon: "tabler:trending-up",
    },
  ];

  const functionRows = useMemo(() => {
    const rows = (data?.functions ?? []).map((r) => ({ name: nice(FUNCTION_LABELS, r.name), value: r.value }));
    const top = rows.slice(0, 3);
    const otherValue = rows.slice(3).reduce((s, r) => s + r.value, 0);
    const list = otherValue > 0 ? [...top, { name: "Other", value: otherValue }] : top;
    return list.map((r, i) => ({ ...r, color: FUNCTION_COLORS[i % FUNCTION_COLORS.length] }));
  }, [data]);
  const functionTotal = functionRows.reduce((s, r) => s + r.value, 0);

  const quickActions = [
    { label: "Add New Site", icon: "tabler:plus", href: `/${slug}/energy/sites/new` },
    { label: "All Sites", icon: "tabler:list-details", href: `/${slug}/energy/sites?view=list` },
    { label: "Reports", icon: "tabler:report-analytics", href: `/${slug}/reports` },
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
        {kpiCards.map((card, index) => (
          <KpiCard
            key={card.label}
            tone={KPI_TONE_ORDER[index % KPI_TONE_ORDER.length]}
            icon={card.icon}
            label={card.label}
            value={card.value}
            change={kpis && card.change !== undefined ? card.change : undefined}
            changeLabel={card.changeLabel}
            aside={card.aside}
            loading={!kpis}
            refreshing={Boolean(kpis) && loading}
          />
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={`${cardClass} p-5 xl:col-span-5`}>
          <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <Icon icon="tabler:battery-charging" className="h-6 w-6 text-emerald-700" />
            Sites by BESS Function
          </h3>
          {functionRows.length === 0 ? (
            <div className="flex h-52 flex-col items-center justify-center text-sm text-slate-400">
              <Icon icon="tabler:chart-donut-off" className="mb-2 h-9 w-9 text-slate-300" />
              {loading ? "Loading..." : "No active sites yet."}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <Donut rows={functionRows} centerValue={functionTotal.toLocaleString("en-GB")} centerLabel="Active Sites" />
              <ul className="w-full flex-1 space-y-3">
                {functionRows.map((row) => (
                  <li key={row.name} className="flex items-center gap-3 text-sm">
                    <span className="h-4 w-4 shrink-0 rounded-md border border-slate-200/60" style={{ backgroundColor: row.color }} />
                    <span className="flex-1 truncate font-medium text-slate-800 dark:text-slate-200">{row.name}</span>
                    <span className="font-semibold tabular-nums text-slate-950 dark:text-white">
                      {functionTotal > 0 ? Math.round((row.value / functionTotal) * 100) : 0}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className={`${cardClass} p-5 xl:col-span-7`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
              <Icon icon="tabler:bell-ringing" className="h-6 w-6 text-amber-600" />
              Payment Reminders
              {(data?.paymentReminders ?? []).length > 0 && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                  {(data?.paymentReminders ?? []).length}
                </span>
              )}
            </h3>
            {kpis && (
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {money.full(kpis.outstanding)} outstanding
                </span>
                {kpis.overdue > 0.004 && (
                  <span className="rounded-md bg-red-50 px-2 py-0.5 text-red-700 dark:bg-red-950/40 dark:text-red-400">
                    {money.full(kpis.overdue)} overdue · {kpis.overdueCount}
                  </span>
                )}
              </div>
            )}
          </div>
          {/* About four reminders tall; the rest scroll */}
          <ul className="max-h-[240px] divide-y divide-slate-100 overflow-y-auto pr-1 dark:divide-slate-800">
            {(data?.paymentReminders ?? []).map((p) => {
              const overdue = p.daysLeft < 0;
              const paidPct = p.amount > 0 ? Math.min(100, (p.paid / p.amount) * 100) : 0;
              return (
                <li key={p.id}>
                  <Link href={siteHref(p.siteId)} className="block rounded-lg px-1 py-2.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                          <span className="font-mono text-emerald-800 dark:text-emerald-400">{p.siteNo || "—"}</span>
                          {p.siteName ? <span className="ml-1.5 font-medium text-slate-700 dark:text-slate-300">{p.siteName}</span> : null}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          Due {shortDate(p.dueDate)}
                          {p.description ? ` · ${p.description}` : ""}
                          {p.reference ? ` · Ref ${p.reference}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-sm font-bold tabular-nums text-slate-950 dark:text-white">{money.full(p.outstanding)}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                            overdue
                              ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400"
                              : p.daysLeft <= 7
                                ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                          }`}
                        >
                          {overdue ? `${-p.daysLeft}d overdue` : p.daysLeft === 0 ? "Due today" : `In ${p.daysLeft}d`}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${paidPct}%` }} />
                      </div>
                      <span className="text-[10px] text-slate-500">
                        Paid {money.full(p.paid)} of {money.full(p.amount)}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
            {!loading && (data?.paymentReminders ?? []).length === 0 && (
              <li className="flex flex-col items-center py-10 text-center text-sm text-slate-400">
                <Icon icon="tabler:circle-check" className="mb-1.5 h-8 w-8 text-emerald-300" />
                No site payments overdue or due in the next 30 days.
              </li>
            )}
            {loading && !data && (
              <li className="py-10 text-center text-sm text-slate-400">Loading...</li>
            )}
          </ul>
        </section>
      </div>

      {/* Recent / services due / quick actions */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={`${cardClass} p-5 xl:col-span-5`}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
              <Icon icon="tabler:building-factory-2" className="h-6 w-6 text-emerald-700" />
              Recent Sites
            </h3>
            <button type="button" onClick={onViewAll} className="text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400">
              View All
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-semibold text-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
                  <th className="rounded-l-lg px-3 py-2">Site</th>
                  <th className="px-3 py-2">DNO</th>
                  <th className="px-3 py-2">Added</th>
                  <th className="rounded-r-lg px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.recentSites ?? []).map((site) => (
                  <tr key={site.id}>
                    <td className="max-w-[190px] px-3 py-2.5">
                      <Link href={siteHref(site.id)} className="block truncate font-medium text-emerald-800 hover:underline dark:text-emerald-400" title={site.siteNo ?? ""}>
                        {site.siteNo || "—"}
                      </Link>
                      <span className="block truncate text-[11px] text-slate-500" title={site.siteName ?? ""}>
                        {site.siteName || (site.mpan ? `MPAN ${site.mpan}` : "No meter")}
                      </span>
                    </td>
                    <td className="max-w-[140px] truncate px-3 py-2.5 text-slate-700 dark:text-slate-300">{site.dno || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-700 dark:text-slate-300">{shortDate(site.createdAt)}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                          site.active
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400"
                            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        {site.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                  </tr>
                ))}
                {!loading && (data?.recentSites ?? []).length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-slate-400">
                      No sites yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className={`${cardClass} p-5 xl:col-span-4`}>
          <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <Icon icon="tabler:tool" className="h-6 w-6 text-amber-600" />
            Services Due
          </h3>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.servicesDue ?? []).map((s) => {
              const overdue = s.daysLeft < 0;
              const pct = overdue ? 100 : Math.max(4, Math.min(100, ((60 - s.daysLeft) / 60) * 100));
              return (
                <li key={s.id}>
                  <Link href={siteHref(s.id)} className="block rounded-lg py-2.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">{s.siteNo || "—"}</p>
                        <p className="text-[11px] text-slate-400">
                          {nice(SERVICE_LABELS, s.serviceType)} · last {shortDate(s.lastService)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${
                          overdue
                            ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400"
                            : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                        }`}
                      >
                        {overdue ? `${-s.daysLeft}d overdue` : s.daysLeft === 0 ? "Due today" : `In ${s.daysLeft}d`}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className={`h-full rounded-full ${overdue ? "bg-red-500" : "bg-amber-500"}`} style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-[10px] text-slate-500">Next {shortDate(s.nextService)}</span>
                    </div>
                  </Link>
                </li>
              );
            })}
            {!loading && (data?.servicesDue ?? []).length === 0 && (
              <li className="flex flex-col items-center py-8 text-center text-sm text-slate-400">
                <Icon icon="tabler:circle-check" className="mb-1.5 h-8 w-8 text-emerald-300" />
                No services due in the next 60 days.
              </li>
            )}
          </ul>
        </section>

        <QuickActionsCard actions={quickActions} className="xl:col-span-3" />
      </div>
    </div>
  );
}
