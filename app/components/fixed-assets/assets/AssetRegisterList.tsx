// app/components/fixed-assets/assets/AssetRegisterList.tsx
// Asset Register: filters (search, category, location, status), summary KPIs and the asset table.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { DataTable } from "@/app/components/DataTable/DataTable";
import ExcelImportDialog from "@/app/components/shared/import/ExcelImportDialog";
import { apiImportRunner } from "@/lib/import/apiRunner";
import { FA_IMPORT_TARGET, faImportTemplate, type FaImportOptions } from "@/lib/import/templates/fixed-assets";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { fixedAssetsColumnsConfig } from "@/lib/constants/table-configs/fixed-assets";
import type { ColumnConfig, FetchParams, FetchResponse } from "@/types/table";
import type { FaAssetFilters, FaAssetListRow, FaAssetStatus, FaAssetSummary } from "@/types/fixed-asset";
import { FA_STATUS_LABELS } from "@/types/fixed-asset";

import { ConfirmModal, FA_BASE, FaSelect, btnPrimary, btnSecondary, faFetch, inputClass, labelClass, makeFaMoney } from "../faUi";
import { useFaLookups } from "../hooks/useFaLookups";
import { useFaAccess } from "../hooks/useFaAccess";
import { renderAssetCell } from "./assetCellRenderers";

const MODULE_KEY = "fixed_assets";
const EMPTY_FILTERS: FaAssetFilters = { search: "", categoryId: null, locationId: null, status: "ALL" };

export default function AssetRegisterList({ slug }: { slug: string }) {
  const router = useRouter();
  const { categories, locations } = useFaLookups();
  const access = useFaAccess();

  /* Draft filters in the bar; applied with Apply */
  const [draft, setDraft] = useState<FaAssetFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<FaAssetFilters>(EMPTY_FILTERS);
  const [reloadKey, setReloadKey] = useState(0);
  const [summary, setSummary] = useState<FaAssetSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [totalRecords, setTotalRecords] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<FaAssetListRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importOptions, setImportOptions] = useState<FaImportOptions>({});

  /* The template's dropdowns: the company's own categories, locations and departments */
  const openImport = async () => {
    try {
      const res = await fetch("/api/fixed-assets/assets/import", { cache: "no-store" });
      if (res.ok) setImportOptions((await res.json()) as FaImportOptions);
    } catch {
      /* the template still works without dropdowns */
    }
    setImportOpen(true);
  };
  const importTemplate = useMemo(() => faImportTemplate(importOptions), [importOptions]);
  const importRunner = useMemo(() => apiImportRunner("/api/fixed-assets/assets/import", FA_IMPORT_TARGET), []);

  const money = useMemo(() => makeFaMoney(summary?.currencyCode ?? "GBP"), [summary?.currencyCode]);

  const filterQuery = useMemo(() => {
    const q = new URLSearchParams();
    if (filters.search) q.set("search", filters.search);
    if (filters.categoryId) q.set("categoryId", filters.categoryId);
    if (filters.locationId) q.set("locationId", filters.locationId);
    if (filters.status && filters.status !== "ALL") q.set("status", filters.status);
    return q.toString();
  }, [filters]);

  useEffect(() => {
    let alive = true;
    setSummaryLoading(true);
    faFetch<{ data: FaAssetSummary }>(`/api/fixed-assets/assets${filterQuery ? `?${filterQuery}` : ""}`)
      .then((res) => alive && setSummary(res.data))
      .catch(() => alive && setSummary(null))
      .finally(() => alive && setSummaryLoading(false));
    return () => {
      alive = false;
    };
  }, [filterQuery, reloadKey]);

  const fetchAssets = useCallback(
    async (params: FetchParams): Promise<FetchResponse<FaAssetListRow>> => {
      void reloadKey;
      const result = await faFetch<FetchResponse<FaAssetListRow>>("/api/fixed-assets/assets/listing", {
        method: "POST",
        body: JSON.stringify({ ...params, register: filters }),
      });
      setTotalRecords(result.totalRecords ?? 0);
      return result;
    },
    [filters, reloadKey],
  );

  const columnsConfigApi = useMemo(() => {
    const read = async (key: string): Promise<ColumnConfig[]> => {
      try {
        const res = await fetch(`/api/table-config?moduleKey=${encodeURIComponent(key)}`, { cache: "no-store" });
        if (!res.ok) return fixedAssetsColumnsConfig;
        const body: unknown = await res.json();
        if (typeof body === "object" && body !== null && "configs" in body && Array.isArray((body as { configs: unknown }).configs)) {
          const configs = (body as { configs: ColumnConfig[] }).configs;
          return configs.length ? configs : fixedAssetsColumnsConfig;
        }
      } catch {
        /* defaults below */
      }
      return fixedAssetsColumnsConfig;
    };
    return {
      get: read,
      save: async (key: string, configs: ColumnConfig[]) => {
        const res = await fetch("/api/table-config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ moduleKey: key, configs }),
        });
        if (!res.ok) throw new Error("Unable to save table configuration.");
      },
      reset: async (key: string) => {
        const res = await fetch(`/api/table-config/reset?moduleKey=${encodeURIComponent(key)}`, { method: "POST" });
        if (!res.ok) throw new Error("Unable to reset table configuration.");
        return read(key);
      },
    };
  }, []);

  const renderRowCell = useCallback(
    (row: FaAssetListRow, columnKey: string) =>
      renderAssetCell(row, columnKey, { slug, money, onDelete: setDeleting, canEdit: access.canEdit, canDelete: access.canDelete }),
    [slug, money, access.canEdit, access.canDelete],
  );

  const apply = () => setFilters({ ...draft, search: (draft.search ?? "").trim() });
  const reset = () => {
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await faFetch(`/api/fixed-assets/assets/${deleting.id}`, { method: "DELETE" });
      setMessage({ tone: "ok", text: `${deleting.asset_no} deleted.` });
      setDeleting(null);
      setReloadKey((k) => k + 1);
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error ? e.message : "Could not delete the asset." });
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  /** Exports every asset matching the filters as CSV. */
  const exportCsv = async () => {
    setExporting(true);
    try {
      const rows: FaAssetListRow[] = [];
      for (let page = 1; page <= 50; page++) {
        const res = await faFetch<FetchResponse<FaAssetListRow>>("/api/fixed-assets/assets/listing", {
          method: "POST",
          body: JSON.stringify({ page, pageSize: 100, register: filters }),
        });
        rows.push(...res.data);
        if (rows.length >= res.totalRecords || res.data.length === 0) break;
      }
      const head = ["Asset No.", "Asset Name", "Category", "Sub Category", "Location", "Department", "Custodian", "Purchase Date", "Cost", "Accum. Dep.", "NBV", "Status"];
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? "" : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [
        head.join(","),
        ...rows.map((r) =>
          [
            r.asset_no,
            r.name,
            r.category_name,
            r.sub_category_name,
            r.location_name,
            r.department_name,
            r.custodian_name,
            r.purchase_date,
            Number(r.purchase_cost).toFixed(2),
            Number(r.accumulated_depreciation).toFixed(2),
            Number(r.net_book_value).toFixed(2),
            FA_STATUS_LABELS[r.status] ?? r.status,
          ]
            .map(esc)
            .join(","),
        ),
      ];
      const blob = new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `asset-register-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error ? e.message : "Export failed." });
    } finally {
      setExporting(false);
    }
  };

  const kpis = [
    { label: "Total Assets", icon: "tabler:building-warehouse", value: summary ? summary.total.toLocaleString("en-GB") : "—" },
    { label: "Asset Cost", icon: "tabler:coins", value: summary ? money.full(summary.cost) : "—" },
    { label: "Net Book Value", icon: "tabler:scale", value: summary ? money.full(summary.nbv) : "—" },
    { label: "Accum. Depreciation", icon: "tabler:trending-down", value: summary ? money.full(summary.accumulated) : "—" },
    { label: "This Year Depreciation", icon: "tabler:calendar-stats", value: summary ? money.full(summary.thisYearDepreciation) : "—" },
  ];

  const statusOptions = (Object.keys(FA_STATUS_LABELS) as FaAssetStatus[]).map((s) => ({ value: s, label: FA_STATUS_LABELS[s] }));

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Fixed Assets", href: `/${slug}/${FA_BASE}` }, { label: "Asset Register" }]} />

      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">Asset Register</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">All fixed assets with their cost, depreciation and book value.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {access.canCreate && (
            <button type="button" onClick={() => void openImport()} className={btnSecondary}>
              <Icon icon="tabler:file-import" className="text-base text-emerald-600" />
              Import
            </button>
          )}
          <button type="button" onClick={() => void exportCsv()} disabled={exporting} className={btnSecondary}>
            <Icon icon={exporting ? "tabler:loader-2" : "tabler:file-export"} className={`text-base text-emerald-600 ${exporting ? "animate-spin" : ""}`} />
            Export
          </button>
          <button type="button" onClick={() => window.print()} className={btnSecondary}>
            <Icon icon="tabler:printer" className="text-base text-emerald-600" />
            Print
          </button>
          <button type="button" onClick={() => router.push(`/${slug}/${FA_BASE}`)} className={btnSecondary}>
            <Icon icon="tabler:layout-dashboard" className="text-base text-emerald-600" />
            Dashboard
          </button>
          {access.canCreate && (
            <button type="button" onClick={() => router.push(`/${slug}/${FA_BASE}/assets/new`)} className={btnPrimary}>
              <Icon icon="tabler:plus" className="text-base" />
              Add Asset
            </button>
          )}
        </div>
      </div>

      {message && (
        <div
          className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm ${
            message.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {message.text}
          <button type="button" onClick={() => setMessage(null)} title="Dismiss">
            <Icon icon="tabler:x" />
          </button>
        </div>
      )}

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
        className="grid grid-cols-1 items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto] print:hidden"
      >
        <div>
          <label className={labelClass}>Search</label>
          <div className="relative">
            <Icon icon="tabler:search" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={draft.search ?? ""}
              onChange={(e) => setDraft((d) => ({ ...d, search: e.target.value }))}
              placeholder="Asset no., name, serial, registration..."
              className={`${inputClass} pl-8`}
            />
          </div>
        </div>
        <div>
          <label className={labelClass}>Category</label>
          <FaSelect
            value={draft.categoryId ?? ""}
            onChange={(v) => setDraft((d) => ({ ...d, categoryId: v || null }))}
            placeholder="All Categories"
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
          />
        </div>
        <div>
          <label className={labelClass}>Location</label>
          <FaSelect
            value={draft.locationId ?? ""}
            onChange={(v) => setDraft((d) => ({ ...d, locationId: v || null }))}
            placeholder="All Locations"
            options={locations.map((l) => ({ value: l.id, label: l.name }))}
          />
        </div>
        <div>
          <label className={labelClass}>Status</label>
          <FaSelect
            value={draft.status && draft.status !== "ALL" ? draft.status : ""}
            onChange={(v) => setDraft((d) => ({ ...d, status: (v || "ALL") as FaAssetFilters["status"] }))}
            placeholder="All Statuses"
            options={statusOptions}
          />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={`${btnPrimary} h-8`}>
            <Icon icon="tabler:filter" />
            Apply
          </button>
          <button type="button" onClick={reset} className={`${btnSecondary} h-8`}>
            <Icon icon="tabler:refresh" className="text-emerald-600" />
            Reset
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((k, i) => (
          <KpiCard
            key={k.label}
            tone={KPI_TONE_ORDER[i % KPI_TONE_ORDER.length]}
            icon={k.icon}
            label={k.label}
            value={k.value}
            loading={!summary && summaryLoading}
            refreshing={Boolean(summary) && summaryLoading}
          />
        ))}
      </div>

      <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:building-warehouse" className="text-xl text-emerald-700" />
            Assets
            {totalRecords !== null && <span className="font-semibold text-slate-500">({totalRecords.toLocaleString("en-GB")})</span>}
          </h3>
        </div>
        <DataTable<FaAssetListRow>
          moduleKey={MODULE_KEY}
          fetchApi={fetchAssets}
          columnsConfigApi={columnsConfigApi}
          renderRowCell={renderRowCell}
          enableRowSelection={true}
          rowKey="id"
        />
      </section>

      <ExcelImportDialog
        open={importOpen}
        onClose={() => {
          setImportOpen(false);
          // Show whatever was imported
          setReloadKey((k) => k + 1);
        }}
        title="Import Fixed Assets"
        subtitle="New assets are added; an Asset No. that already exists updates that asset."
        template={importTemplate}
        onImport={importRunner}
        maxRows={5000}
      />

      <ConfirmModal
        open={Boolean(deleting)}
        title="Delete asset?"
        message={
          <>
            <span className="font-semibold">{deleting?.asset_no}</span> {deleting?.name} will be removed from the register. Assets with posted
            depreciation, transfers or a disposal can&apos;t be deleted; mark them inactive instead.
          </>
        }
        confirmLabel="Delete"
        busy={busy}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
