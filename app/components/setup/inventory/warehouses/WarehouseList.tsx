// app/components/setup/inventory/warehouses/WarehouseList.tsx
//
// Warehouses: dashboard (default) and full list (?view=list), in the same
// layout as the parties module.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import { Icon } from "@iconify/react";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import WarehouseDashboard from "./WarehouseDashboard";
import { warehouseTypeMeta } from "./warehouseShared";
import type { Warehouse } from "@/types/warehouse";

export type WarehouseRow = Warehouse & { primary_location_name?: string | null };

type StatusFilter = "ALL" | "ACTIVE" | "INACTIVE";

export default function WarehouseList() {
  const params = useParams();
  const slug = (params?.slug as string) || "";
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const basePath = `/${slug}/setup/inventory/warehouses`;

  /* ?view=list shows the listing; otherwise the dashboard */
  const view = searchParams.get("view") === "list" ? "list" : "dashboard";
  const isList = view === "list";

  const changeView = useCallback(
    (next: "list" | "dashboard") => {
      const query = new URLSearchParams(searchParams.toString());
      if (next === "list") query.set("view", "list");
      else query.delete("view");
      const qs = query.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const [data, setData] = useState<WarehouseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");

  useEffect(() => {
    let cancelled = false;
    const loadData = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch("/api/setup/warehouses");
        if (!res.ok) throw new Error(`Request failed (${res.status})`);
        const result = await res.json();
        if (!cancelled) setData(Array.isArray(result) ? result : []);
      } catch (err) {
        console.error("Failed to fetch warehouses", err);
        if (!cancelled) setLoadError("Could not load warehouses.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadData();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const types = useMemo(
    () =>
      Array.from(new Set(data.map((w) => (w.type || "").toUpperCase()).filter(Boolean))),
    [data],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return data.filter((w) => {
      if (typeFilter !== "ALL" && (w.type || "").toUpperCase() !== typeFilter)
        return false;
      if (statusFilter === "ACTIVE" && Number(w.status) !== 1) return false;
      if (statusFilter === "INACTIVE" && Number(w.status) === 1) return false;
      if (!term) return true;
      return [w.code, w.name, w.city, w.country, w.contact_person, w.email]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term));
    });
  }, [data, search, typeFilter, statusFilter]);

  const primaryButton =
    "flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900";

  const pill = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-all duration-200 ${
      active
        ? "bg-[#d5e2d2] font-semibold text-[#36543b] shadow-sm dark:bg-[#45634a] dark:text-white"
        : "text-[#6b806c] hover:bg-[#e1eadf] hover:text-[#36543b] dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
    }`;

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          { label: "Warehouses", href: basePath },
          { label: isList ? "List" : "Dashboard" },
        ]}
      />

      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
            {isList ? "Warehouses List" : "Warehouses Dashboard"}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Storage locations, transit hubs and distribution centres.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => changeView(isList ? "dashboard" : "list")}
            className={primaryButton}
          >
            <Icon
              icon={isList ? "tabler:layout-dashboard" : "tabler:list-details"}
              className="h-4.5 w-4.5 text-white"
            />
            {isList ? "Dashboard" : "Warehouses List"}
          </button>
          <Link href={`${basePath}/new`} className={primaryButton}>
            <Icon icon="tabler:plus" className="text-base" />
            New Warehouse
          </Link>
        </div>
      </div>

      {!isList ? (
        <WarehouseDashboard
          warehouses={data}
          loading={loading}
          basePath={basePath}
          slug={slug}
          onShowList={() => changeView("list")}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 border-b border-slate-200/90 px-4 py-3 dark:border-slate-800 xl:flex-row xl:items-center xl:justify-between">
            <div className="relative w-full max-w-md">
              <Icon
                icon="tabler:search"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search code, name, city or contact…"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                  title="Clear search"
                >
                  <Icon icon="tabler:x" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex w-fit flex-wrap items-center gap-1 rounded-xl border border-[#d5e2d2] bg-[#eef3ec] p-1 dark:border-slate-700 dark:bg-slate-800">
                <button type="button" onClick={() => setTypeFilter("ALL")} className={pill(typeFilter === "ALL")}>
                  All types
                </button>
                {types.map((type) => {
                  const meta = warehouseTypeMeta(type);
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setTypeFilter(type)}
                      className={pill(typeFilter === type)}
                    >
                      <Icon icon={meta.icon} className="h-3.5 w-3.5" />
                      {meta.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex w-fit items-center gap-1 rounded-xl border border-[#d5e2d2] bg-[#eef3ec] p-1 dark:border-slate-700 dark:bg-slate-800">
                {(["ALL", "ACTIVE", "INACTIVE"] as StatusFilter[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={pill(statusFilter === s)}
                  >
                    {s === "ALL" ? "Any status" : s === "ACTIVE" ? "Active" : "Inactive"}
                  </button>
                ))}
              </div>

              <span className="tabular-nums text-slate-500 dark:text-slate-400">
                {filtered.length} of {data.length}
              </span>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] table-fixed border-collapse text-left text-sm">
              <thead>
                <tr className="bg-emerald-800 text-emerald-50 dark:bg-emerald-900">
                  {[
                    ["Code", "w-[10%]"],
                    ["Warehouse", "w-[24%]"],
                    ["Type", "w-[13%]"],
                    ["Location", "w-[17%]"],
                    ["Contact", "w-[18%]"],
                    ["Status", "w-[9%]"],
                    ["Actions", "w-[9%] text-center"],
                  ].map(([label, cls]) => (
                    <th
                      key={label}
                      className={`${cls} border-r border-emerald-700/60 px-4 py-3 text-[12px] font-semibold tracking-wide last:border-r-0`}
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {loading && data.length === 0 ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={`sk-${i}`} className="animate-pulse">
                      {Array.from({ length: 7 }).map((__, j) => (
                        <td key={j} className="px-4 py-4">
                          <div className="h-3 rounded bg-slate-200/80 dark:bg-slate-800" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : loadError ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center">
                      <div className="flex flex-col items-center gap-2 text-sm text-red-600 dark:text-red-400">
                        <Icon icon="tabler:alert-triangle" className="h-6 w-6" />
                        {loadError}
                        <button
                          type="button"
                          onClick={() => setReloadKey((k) => k + 1)}
                          className="mt-1 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900"
                        >
                          Try again
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-14 text-center">
                      <div className="flex flex-col items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                        <Icon icon="tabler:building-warehouse" className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                        {data.length === 0
                          ? "No warehouses yet."
                          : "No warehouses match your search or filters."}
                        {data.length === 0 && (
                          <Link
                            href={`${basePath}/new`}
                            className="mt-1 inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900"
                          >
                            <Icon icon="tabler:plus" className="h-3.5 w-3.5" />
                            New Warehouse
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  filtered.map((w) => {
                    const meta = warehouseTypeMeta(w.type);
                    const active = Number(w.status) === 1;
                    const place = [w.city, w.country].filter(Boolean).join(", ");
                    return (
                      <tr
                        key={w.id}
                        className="group transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20"
                      >
                        <td className="truncate px-4 py-3 font-mono text-xs font-semibold text-slate-600 dark:text-slate-400">
                          {w.code || "—"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                              <Icon icon={meta.icon} className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <Link
                                href={`${basePath}/${w.id}`}
                                className="block truncate font-semibold text-slate-900 hover:text-emerald-700 hover:underline dark:text-slate-100 dark:hover:text-emerald-400"
                              >
                                {w.name}
                              </Link>
                              {w.is_default && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600">
                                  <Icon icon="tabler:star-filled" className="h-3 w-3" />
                                  Default warehouse
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badge}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                          <span className="block truncate">{place || "—"}</span>
                          {w.postcode && (
                            <span className="block truncate text-[11px] text-slate-400">{w.postcode}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className="block truncate text-slate-800 dark:text-slate-200">
                            {w.contact_person || "—"}
                          </span>
                          {(w.email || w.telephone) && (
                            <span className="block truncate text-[11px] text-slate-400">
                              {w.email || w.telephone}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              active
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
                                : "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400"}`} />
                            {active ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-center gap-1">
                            <Link
                              href={`${basePath}/${w.id}`}
                              title="View"
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-emerald-500 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                            >
                              <Icon icon="tabler:eye" className="h-3.5 w-3.5" />
                            </Link>
                            <Link
                              href={`${basePath}/${w.id}/edit`}
                              title="Edit"
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-emerald-500 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                            >
                              <Icon icon="tabler:edit" className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
