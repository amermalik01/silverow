// app/components/fixed-assets/dashboard/FixedAssetDashboard.tsx
// Fixed Assets dashboard: KPIs, value trend (cost vs NBV), assets by category,
// recent assets and upcoming depreciation.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { Donut } from "@/app/components/parties/dashboard/PartyDashboard";
import type { FaDashboard } from "@/types/fixed-asset";

import { useFaAccess } from "../hooks/useFaAccess";
import { AssetStatusBadge, FA_BASE, SectionCard, btnPrimary, btnSecondary, faFetch, formatDate, makeFaMoney, type FaMoney } from "../faUi";

const DONUT_COLORS = ["#047857", "#0ea5e9", "#8b5cf6", "#f43f5e", "#f59e0b", "#64748b"];

export default function FixedAssetDashboard({ slug }: { slug: string }) {
  const router = useRouter();
  const access = useFaAccess();
  const [data, setData] = useState<FaDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await faFetch<{ data: FaDashboard }>("/api/fixed-assets/dashboard");
      setData(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const money = useMemo(() => makeFaMoney(data?.summary.currencyCode ?? "GBP"), [data?.summary.currencyCode]);
  const s = data?.summary;
  const registerHref = `/${slug}/${FA_BASE}/assets`;

  const kpis = [
    { label: "Total Assets", icon: "tabler:building-warehouse", value: s ? s.total.toLocaleString("en-GB") : "—" },
    { label: "Asset Cost", icon: "tabler:coins", value: s ? money.full(s.cost) : "—" },
    { label: "Net Book Value", icon: "tabler:scale", value: s ? money.full(s.nbv) : "—" },
    { label: "Accum. Depreciation", icon: "tabler:trending-down", value: s ? money.full(s.accumulated) : "—" },
    { label: "This Year Depreciation", icon: "tabler:calendar-stats", value: s ? money.full(s.thisYearDepreciation) : "—" },
  ];

  const categoryRows = useMemo(() => {
    const rows = data?.byCategory ?? [];
    const top = rows.slice(0, 5);
    const rest = rows.slice(5).reduce((sum, r) => sum + r.count, 0);
    const list = rest > 0 ? [...top.map((r) => ({ name: r.category, value: r.count })), { name: "Other", value: rest }] : top.map((r) => ({ name: r.category, value: r.count }));
    return list.map((r, i) => ({ ...r, color: DONUT_COLORS[i % DONUT_COLORS.length] }));
  }, [data]);
  const categoryTotal = categoryRows.reduce((sum, r) => sum + r.value, 0);

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Fixed Assets" }, { label: "Dashboard" }]} />

      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">Fixed Assets Dashboard</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Value, depreciation and movement of your company assets.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => router.push(`/${slug}/${FA_BASE}/depreciation`)} className={btnSecondary}>
            <Icon icon="tabler:trending-down" className="text-base text-emerald-600" />
            Depreciation
          </button>
          <button type="button" onClick={() => router.push(registerHref)} className={btnSecondary}>
            <Icon icon="tabler:list-details" className="text-base text-emerald-600" />
            Asset Register
          </button>
          {access.canCreate && (
            <button type="button" onClick={() => router.push(`${registerHref}/new`)} className={btnPrimary}>
              <Icon icon="tabler:plus" className="text-base" />
              Add Asset
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
          <button type="button" onClick={() => void load()} className="font-semibold underline">
            Retry
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((k, i) => (
          <KpiCard
            key={k.label}
            tone={KPI_TONE_ORDER[i % KPI_TONE_ORDER.length]}
            icon={k.icon}
            label={k.label}
            value={k.value}
            loading={!data}
            refreshing={Boolean(data) && loading}
            href={registerHref}
            title="Open the asset register"
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <SectionCard icon="tabler:chart-bar" title="Asset Value Trend" className="xl:col-span-7">
          <ValueTrend rows={data?.valueTrend ?? []} money={money} loading={loading && !data} />
        </SectionCard>

        <SectionCard icon="tabler:chart-donut-3" title="Assets by Category" className="xl:col-span-5">
          {categoryRows.length === 0 ? (
            <Empty icon="tabler:chart-donut-off" text={loading ? "Loading..." : "No assets registered yet."} />
          ) : (
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <Donut rows={categoryRows} centerValue={categoryTotal.toLocaleString("en-GB")} centerLabel="Assets" />
              <ul className="w-full flex-1 space-y-3">
                {categoryRows.map((row) => (
                  <li key={row.name} className="flex items-center gap-3 text-sm">
                    <span className="h-4 w-4 shrink-0 rounded-md" style={{ backgroundColor: row.color }} />
                    <span className="flex-1 truncate font-medium text-slate-800 dark:text-slate-200">{row.name}</span>
                    <span className="tabular-nums text-slate-500">{row.value}</span>
                    <span className="w-10 text-right font-semibold tabular-nums text-slate-950 dark:text-white">
                      {categoryTotal > 0 ? Math.round((row.value / categoryTotal) * 100) : 0}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SectionCard
          icon="tabler:clock-plus"
          title="Recent Assets"
          bodyClassName="p-0"
          right={
            <Link href={registerHref} className="text-xs font-semibold text-emerald-700 hover:underline">
              View all
            </Link>
          }
        >
          {(data?.recent ?? []).length === 0 ? (
            <Empty icon="tabler:box-off" text={loading ? "Loading..." : "No assets yet."} />
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2">Asset</th>
                  <th className="px-4 py-2">Category</th>
                  <th className="px-4 py-2 text-right">Cost</th>
                  <th className="px-4 py-2 text-right">NBV</th>
                  <th className="px-4 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data!.recent.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2">
                      <Link href={`${registerHref}/${a.id}`} className="block min-w-0">
                        <span className="block font-semibold text-emerald-800 hover:underline dark:text-emerald-400">{a.asset_no}</span>
                        <span className="block truncate text-xs text-slate-500">{a.name}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-slate-700 dark:text-slate-300">{a.category_name ?? "—"}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{money.precise(a.purchase_cost)}</td>
                    <td className="px-4 py-2 text-right font-semibold tabular-nums">{money.precise(a.net_book_value)}</td>
                    <td className="px-4 py-2">
                      <AssetStatusBadge status={a.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>

        <SectionCard
          icon="tabler:calendar-due"
          title="Upcoming Depreciation"
          bodyClassName="p-0"
          right={
            <Link href={`/${slug}/${FA_BASE}/depreciation`} className="text-xs font-semibold text-emerald-700 hover:underline">
              Run depreciation
            </Link>
          }
        >
          {(data?.upcoming ?? []).length === 0 ? (
            <Empty icon="tabler:calendar-off" text={loading ? "Loading..." : "Nothing due for depreciation."} />
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2">Asset</th>
                  <th className="px-4 py-2">Next Run</th>
                  <th className="px-4 py-2 text-right">Monthly Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data!.upcoming.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2">
                      <Link href={`${registerHref}/${u.id}`} className="block min-w-0">
                        <span className="block font-semibold text-emerald-800 hover:underline dark:text-emerald-400">{u.asset_no}</span>
                        <span className="block truncate text-xs text-slate-500">{u.name}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-slate-700 dark:text-slate-300">{formatDate(u.next_date)}</td>
                    <td className="px-4 py-2 text-right font-semibold tabular-nums">{money.precise(u.monthly)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

function Empty({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="flex h-48 flex-col items-center justify-center text-sm text-slate-400">
      <Icon icon={icon} className="mb-2 h-9 w-9 text-slate-300" />
      {text}
    </div>
  );
}

/** Grouped bars per year: cost (dark green) and net book value (light green). */
function ValueTrend({ rows, money, loading }: { rows: { year: number; cost: number; nbv: number }[]; money: FaMoney; loading: boolean }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.cost, r.nbv)));
  const hasValues = rows.some((r) => r.cost > 0);
  if (!hasValues) return <Empty icon="tabler:chart-bar-off" text={loading ? "Loading..." : "No asset values to show yet."} />;

  const ticks = [1, 0.75, 0.5, 0.25, 0];
  return (
    <div>
      <div className="mb-3 flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-emerald-800" /> Cost
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-emerald-400" /> Net Book Value
        </span>
      </div>
      <div className="flex h-60 gap-2">
        <div className="flex w-14 shrink-0 flex-col justify-between text-right text-[10px] tabular-nums text-slate-400">
          {ticks.map((t) => (
            <span key={t}>{money.compact(max * t)}</span>
          ))}
        </div>
        <div className="relative flex flex-1 items-end justify-around gap-3 border-b border-l border-slate-200 pb-0 dark:border-slate-700">
          {ticks.slice(0, -1).map((t) => (
            <div key={t} className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-slate-100 dark:border-slate-800" style={{ bottom: `${t * 100}%` }} />
          ))}
          {rows.map((r) => (
            <div key={r.year} className="relative flex h-full flex-1 flex-col items-center justify-end">
              <div className="flex h-full w-full items-end justify-center gap-1.5">
                <div
                  className="w-1/3 max-w-9 rounded-t-md bg-emerald-800 transition-all"
                  style={{ height: `${(r.cost / max) * 100}%` }}
                  title={`${r.year} cost: ${money.precise(r.cost)}`}
                />
                <div
                  className="w-1/3 max-w-9 rounded-t-md bg-emerald-400 transition-all"
                  style={{ height: `${(r.nbv / max) * 100}%` }}
                  title={`${r.year} net book value: ${money.precise(r.nbv)}`}
                />
              </div>
              <span className="absolute -bottom-6 text-xs font-semibold text-slate-600 dark:text-slate-300">{r.year}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="h-6" />
    </div>
  );
}
