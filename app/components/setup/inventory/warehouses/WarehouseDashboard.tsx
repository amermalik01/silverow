// app/components/setup/inventory/warehouses/WarehouseDashboard.tsx
//
// Warehouses dashboard: KPI cards, warehouses by type and by location,
// recently added warehouses, the default warehouse and quick actions.
// Built from the warehouse list (no extra API calls).

"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Icon } from "@iconify/react";

import QuickActionsCard from "@/app/components/shared/QuickActionsCard";
import { warehouseTypeMeta } from "./warehouseShared";
import type { WarehouseRow } from "./WarehouseList";

type Props = {
  warehouses: WarehouseRow[];
  loading: boolean;
  basePath: string;
  slug: string;
  onShowList: () => void;
};

const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";

const formatDate = (value?: string) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

export default function WarehouseDashboard({
  warehouses,
  loading,
  basePath,
  slug,
  onShowList,
}: Props) {
  const stats = useMemo(() => {
    const active = warehouses.filter((w) => Number(w.status) === 1).length;
    const byType = new Map<string, number>();
    const byPlace = new Map<string, number>();
    warehouses.forEach((w) => {
      const type = (w.type || "OTHER").toUpperCase();
      byType.set(type, (byType.get(type) ?? 0) + 1);
      const place = w.city || w.country || "Not set";
      byPlace.set(place, (byPlace.get(place) ?? 0) + 1);
    });
    const countries = new Set(warehouses.map((w) => w.country).filter(Boolean));
    return {
      total: warehouses.length,
      active,
      inactive: warehouses.length - active,
      countries: countries.size,
      byType: Array.from(byType.entries()).sort((a, b) => b[1] - a[1]),
      byPlace: Array.from(byPlace.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6),
      recent: [...warehouses]
        .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
        .slice(0, 6),
      defaultWarehouse: warehouses.find((w) => w.is_default) ?? null,
    };
  }, [warehouses]);

  const kpis = [
    { label: "Total Warehouses", value: stats.total, icon: "tabler:building-warehouse", tone: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-300" },
    { label: "Active", value: stats.active, icon: "tabler:circle-check", tone: "bg-teal-600/15 text-teal-700 dark:text-teal-300" },
    { label: "Inactive", value: stats.inactive, icon: "tabler:player-pause", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
    { label: "Countries", value: stats.countries, icon: "tabler:world", tone: "bg-sky-600/15 text-sky-700 dark:text-sky-300" },
  ];

  const maxType = Math.max(1, ...stats.byType.map(([, n]) => n));
  const maxPlace = Math.max(1, ...stats.byPlace.map(([, n]) => n));
  const dw = stats.defaultWarehouse;

  return (
    <div className="space-y-5">
      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className={`${cardClass} flex items-center gap-4 p-5`}>
            <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${kpi.tone}`}>
              <Icon icon={kpi.icon} className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm text-slate-600 dark:text-slate-400">{kpi.label}</p>
              <p className="text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                {loading ? "—" : kpi.value.toLocaleString("en-GB")}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {/* Left: charts + recent */}
        <div className="space-y-5 xl:col-span-2">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* By type */}
            <section className={`${cardClass} p-5`}>
              <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <Icon icon="tabler:category" className="h-5 w-5 text-emerald-700" />
                Warehouses by Type
              </h3>
              {stats.byType.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-400">{loading ? "Loading…" : "No data yet."}</p>
              ) : (
                <ul className="space-y-3">
                  {stats.byType.map(([type, count]) => {
                    const meta = warehouseTypeMeta(type);
                    return (
                      <li key={type}>
                        <div className="mb-1 flex items-center justify-between text-sm">
                          <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                            <Icon icon={meta.icon} className="h-4 w-4 text-slate-400" />
                            {meta.label}
                          </span>
                          <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{count}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div className={`h-full rounded-full ${meta.bar}`} style={{ width: `${(count / maxType) * 100}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* By location */}
            <section className={`${cardClass} p-5`}>
              <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <Icon icon="tabler:map-pin" className="h-5 w-5 text-emerald-700" />
                Top Locations
              </h3>
              {stats.byPlace.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-400">{loading ? "Loading…" : "No data yet."}</p>
              ) : (
                <ul className="space-y-3">
                  {stats.byPlace.map(([place, count]) => (
                    <li key={place}>
                      <div className="mb-1 flex items-center justify-between text-sm">
                        <span className="truncate text-slate-700 dark:text-slate-300">{place}</span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-teal-500" style={{ width: `${(count / maxPlace) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Recently added */}
          <section className={`${cardClass} overflow-hidden`}>
            <div className="flex items-center justify-between px-5 py-4">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <Icon icon="tabler:clock-plus" className="h-5 w-5 text-emerald-700" />
                Recently Added
              </h3>
              <button
                type="button"
                onClick={onShowList}
                className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 hover:text-emerald-900 dark:text-emerald-400"
              >
                View all
                <Icon icon="tabler:arrow-right" className="h-4 w-4" />
              </button>
            </div>
            <table className="w-full table-fixed text-left text-sm">
              <thead>
                <tr className="bg-emerald-800 text-emerald-50 dark:bg-emerald-900">
                  <th className="w-[38%] px-5 py-2.5 text-[12px] font-semibold">Warehouse</th>
                  <th className="w-[20%] px-3 py-2.5 text-[12px] font-semibold">Type</th>
                  <th className="w-[22%] px-3 py-2.5 text-[12px] font-semibold">City</th>
                  <th className="w-[20%] px-3 py-2.5 text-[12px] font-semibold">Added</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {stats.recent.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-sm text-slate-400">
                      {loading ? "Loading…" : "No warehouses yet."}
                    </td>
                  </tr>
                ) : (
                  stats.recent.map((w) => {
                    const meta = warehouseTypeMeta(w.type);
                    return (
                      <tr key={w.id} className="hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20">
                        <td className="px-5 py-2.5">
                          <Link href={`${basePath}/${w.id}`} className="block truncate font-semibold text-slate-900 hover:text-emerald-700 hover:underline dark:text-slate-100">
                            {w.name}
                          </Link>
                          <span className="font-mono text-[11px] text-slate-400">{w.code}</span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badge}`}>{meta.label}</span>
                        </td>
                        <td className="truncate px-3 py-2.5 text-slate-600 dark:text-slate-400">{w.city || "—"}</td>
                        <td className="px-3 py-2.5 tabular-nums text-slate-600 dark:text-slate-400">{formatDate(w.created_at)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </section>
        </div>

        {/* Right: quick actions + default warehouse */}
        <div className="space-y-5">
          <QuickActionsCard
            actions={[
              { label: "New Warehouse", icon: "tabler:building-plus", href: `${basePath}/new`, description: "Add a storage site" },
              { label: "Warehouses List", icon: "tabler:list-details", href: `${basePath}?view=list`, description: "Browse and filter all warehouses" },
              { label: "Inventory Setup", icon: "tabler:settings", href: `/${slug}/setup/inventory`, description: "Storage types, UoMs and more" },
            ]}
          />

          <section className={`${cardClass} p-5`}>
            <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <Icon icon="tabler:star" className="h-5 w-5 text-amber-500" />
              Default Warehouse
            </h3>
            {dw ? (
              <Link
                href={`${basePath}/${dw.id}`}
                className="block rounded-xl border border-amber-200 bg-amber-50/50 p-4 transition-colors hover:border-amber-300 hover:bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/20"
              >
                <p className="font-semibold text-slate-900 dark:text-slate-100">{dw.name}</p>
                <p className="font-mono text-xs text-slate-500">{dw.code}</p>
                <div className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                  {(dw.address_line_1 || dw.city) && (
                    <p className="flex items-start gap-1.5">
                      <Icon icon="tabler:map-pin" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {[dw.address_line_1, dw.city, dw.postcode, dw.country].filter(Boolean).join(", ")}
                    </p>
                  )}
                  {dw.contact_person && (
                    <p className="flex items-center gap-1.5">
                      <Icon icon="tabler:user" className="h-3.5 w-3.5" />
                      {dw.contact_person}
                    </p>
                  )}
                  {dw.primary_location_name && (
                    <p className="flex items-center gap-1.5">
                      <Icon icon="tabler:stack-2" className="h-3.5 w-3.5" />
                      Primary location: {dw.primary_location_name}
                    </p>
                  )}
                </div>
              </Link>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-400 dark:border-slate-700">
                {loading ? "Loading…" : "No default warehouse set."}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
