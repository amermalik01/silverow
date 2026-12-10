// app/[slug]/reports/stock_availability/page.tsx

"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Icon } from "@iconify/react";
import { format, startOfDay } from "date-fns";
import * as XLSX from "xlsx";

import ItemLookupModal, {
  ItemLookupRecord,
} from "@/app/components/shared/modals/ItemLookupModal";
import WarehouseLookupModal, {
  WarehouseLookupRecord,
} from "@/app/components/shared/modals/WarehouseLookupModal";
import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type StockDetailEntry = {
  id: string;
  item_code: string;
  description: string;
  uom: string;
  consignment_no: string | null;
  ref_no: string | null;
  frame_no: string | null;
  doc_type: string;
  received_qty: number;
  sold_qty: number;
  allocated_qty: number;
  available_qty: number;
  date_received: string | null;
  expiry_date: string | null;
  unit_cost?: number;
  total_value?: number;
};

type StockSummaryEntry = {
  item_code: string;
  description: string;
  uom: string;
  warehouse_name?: string;
  available_qty: number;
  allocated_qty: number;
  current_qty: number;
  unit_cost?: number;
  total_value?: number;
};

type StockGroup = {
  warehouse_id: string;
  warehouse_name: string;
  entries: (StockDetailEntry | StockSummaryEntry)[];
  total_stock_qty: number;
  total_allocated_qty: number;
  total_available_qty: number;
  total_stock_value?: number;
};

type ReportMode = "summary" | "detailed";

/** Settings the shown report was generated with (the table follows these, not the live filters). */
type Generated = {
  mode: ReportMode;
  byValue: boolean;
  asOf: Date;
  showResultsBy: string;
};

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";
const inputClass =
  "h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-black outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
const labelClass = "mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300";
const outlineButton =
  "flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
const heroButton =
  "flex h-10 items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-3.5 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/20";
const primaryButton =
  "flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:opacity-60";
const thClass = "whitespace-nowrap px-3 py-2.5";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const formatNumber = (val: number | string | undefined, decimals = 0) => {
  const num = Number(val || 0);
  if (num === 0) return "–";
  return num.toLocaleString("en-GB", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

const formatDate = (date: Date | string | null | undefined) => {
  if (!date) return "—";
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? "—" : format(d, "dd/MM/yyyy");
};

const docTypeLabel = (value?: string) =>
  value
    ? value
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, (s) => s.toUpperCase())
    : "—";

/* Picker field that opens a lookup modal */
function LookupField({
  value,
  placeholder,
  count,
  onOpen,
  onClear,
}: {
  value: string;
  placeholder: string;
  count: number;
  onOpen: () => void;
  onClear: () => void;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onOpen}
        className={`${inputClass} flex items-center gap-2 pr-16 text-left`}
        title={value || placeholder}
      >
        <span className={`truncate ${value ? "" : "text-slate-400"}`}>{value || placeholder}</span>
      </button>
      <div className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {count > 0 && (
          <span className="rounded-full bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
            {count}
          </span>
        )}
        <Icon icon="tabler:external-link" className="h-4 w-4 text-slate-400" />
      </div>
      {count > 0 && (
        <button
          type="button"
          onClick={onClear}
          className="absolute right-12 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-red-600"
          title="Clear selection"
        >
          <Icon icon="tabler:x" className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function StockAvailabilityReport() {
  const params = useParams<{ slug: string }>();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState("");

  // Filters
  const [asOfDate, setAsOfDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [selectedItemsText, setSelectedItemsText] = useState("");
  const [selectedWarehouseIds, setSelectedWarehouseIds] = useState<string[]>([]);
  const [selectedWarehousesText, setSelectedWarehousesText] = useState("");
  const [purchasesDateType, setPurchasesDateType] = useState("Invoice Date");
  const [salesDateType, setSalesDateType] = useState("Invoice Date");
  const [showResultsBy, setShowResultsBy] = useState("By Item");
  const [reportMode, setReportMode] = useState<ReportMode>("detailed");
  const [byValue, setByValue] = useState(false);
  const [showMoreFilters, setShowMoreFilters] = useState(true);

  // Modals / menus
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [isWarehouseModalOpen, setIsWarehouseModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  // Results
  const [reportData, setReportData] = useState<StockGroup[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  /* Company name for the report header */
  useEffect(() => {
    fetch("/api/setup/general/company/branding", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { name?: string } | null) => {
        if (data?.name) setCompanyName(data.name);
      })
      .catch(() => {});
  }, []);

  const handleGenerateReport = async () => {
    if (!asOfDate) {
      setValidationError("Please choose the 'As at' date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const query = new URLSearchParams();
      query.append("asOfDate", format(asOfDate, "yyyy-MM-dd"));
      if (selectedItemIds.length > 0) query.append("itemIds", selectedItemIds.join(","));
      if (selectedWarehouseIds.length > 0) query.append("warehouseIds", selectedWarehouseIds.join(","));
      query.append("purchasesDateType", purchasesDateType);
      query.append("salesDateType", salesDateType);
      query.append("showResultsBy", showResultsBy);
      query.append("mode", reportMode);
      query.append("byValue", String(byValue));

      const res = await fetch(`/api/reports/stock-availability?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the stock availability report.");

      setReportData(json.data || []);
      setGenerated({ mode: reportMode, byValue, asOf: asOfDate, showResultsBy });
      setCollapsed({});
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setAsOfDate(startOfDay(new Date()));
    setSelectedItemIds([]);
    setSelectedItemsText("");
    setSelectedWarehouseIds([]);
    setSelectedWarehousesText("");
    setPurchasesDateType("Invoice Date");
    setSalesDateType("Invoice Date");
    setShowResultsBy("By Item");
    setReportMode("detailed");
    setByValue(false);
    setReportData([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  /* Grand totals */
  const totals = useMemo(
    () =>
      reportData.reduce(
        (acc, g) => ({
          stock: acc.stock + Number(g.total_stock_qty || 0),
          allocated: acc.allocated + Number(g.total_allocated_qty || 0),
          available: acc.available + Number(g.total_available_qty || 0),
          value:
            acc.value +
            Number(
              g.total_stock_value ??
                g.entries.reduce((s, e) => s + Number(e.total_value || 0), 0),
            ),
          lines: acc.lines + g.entries.length,
        }),
        { stock: 0, allocated: 0, available: 0, value: 0, lines: 0 },
      ),
    [reportData],
  );

  const mode = generated?.mode ?? reportMode;
  const showValue = generated?.byValue ?? false;
  const detailed = mode === "detailed";

  const exportToExcel = () => {
    const workbook = XLSX.utils.book_new();
    const rows: Record<string, string | number>[] = [];

    reportData.forEach((group) => {
      group.entries.forEach((e) => {
        const d = e as StockDetailEntry;
        const s = e as StockSummaryEntry;
        rows.push({
          Warehouse: group.warehouse_name,
          "Item No": e.item_code,
          Description: e.description,
          "U.O.M": e.uom,
          ...(detailed
            ? {
                "Consignment No": d.consignment_no || "",
                "Ref. No": d.ref_no || "",
                "Frame No": d.frame_no || "",
                "Doc. Type": docTypeLabel(d.doc_type),
                "Received Qty": d.received_qty,
                "Sold Qty": d.sold_qty,
                "Date Received": formatDate(d.date_received),
                "Expiry Date": formatDate(d.expiry_date),
              }
            : {}),
          "Allocated Qty": e.allocated_qty,
          "Available Qty": e.available_qty,
          ...(!detailed ? { "Current Qty": s.current_qty } : {}),
          ...(showValue ? { "Unit Cost": e.unit_cost || 0, "Total Value": e.total_value || 0 } : {}),
        });
      });
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(workbook, ws, "Stock Availability");
    XLSX.writeFile(workbook, `Stock_Availability_${format(new Date(), "yyyyMMdd")}.xlsx`);
    setExportMenuOpen(false);
  };

  const printReport = () => {
    setExportMenuOpen(false);
    window.setTimeout(() => window.print(), 50);
  };

  const hasData = reportData.length > 0;

  const kpis = [
    {
      label: "Total Stock Qty.",
      value: formatNumber(totals.stock, 2),
      icon: "tabler:packages",
      tile: "from-emerald-50 to-white border-emerald-200 dark:from-emerald-950/40 dark:border-emerald-900/60",
      iconBox: "bg-emerald-700 text-white",
      valueTone: "text-emerald-900 dark:text-emerald-200",
    },
    {
      label: "Allocated Qty.",
      value: formatNumber(totals.allocated, 2),
      icon: "tabler:lock",
      tile: "from-amber-50 to-white border-amber-200 dark:from-amber-950/30 dark:border-amber-900/60",
      iconBox: "bg-amber-500 text-white",
      valueTone: "text-amber-800 dark:text-amber-300",
    },
    {
      label: "Available Qty.",
      value: formatNumber(totals.available, 2),
      icon: "tabler:circle-check",
      tile: "from-teal-50 to-white border-teal-200 dark:from-teal-950/30 dark:border-teal-900/60",
      iconBox: "bg-teal-600 text-white",
      valueTone: "text-teal-800 dark:text-teal-300",
    },
    showValue
      ? {
          label: "Stock Value",
          value: formatNumber(totals.value, 2),
          icon: "tabler:coins",
          tile: "from-lime-50 to-white border-lime-200 dark:from-lime-950/30 dark:border-lime-900/60",
          iconBox: "bg-lime-600 text-white",
          valueTone: "text-lime-800 dark:text-lime-300",
        }
      : {
          label: "Warehouses / Lines",
          value: `${reportData.length} / ${totals.lines}`,
          icon: "tabler:building-warehouse",
          tile: "from-green-50 to-white border-green-200 dark:from-green-950/30 dark:border-green-900/60",
          iconBox: "bg-green-700 text-white",
          valueTone: "text-green-900 dark:text-green-300",
        },
  ];

  return (
    <div className="w-full space-y-5">
      {/* ---------------- Header ---------------- */}
      <Breadcrumbs
            items={[
              { label: "All Reports", href: `/${params.slug}/reports` },
              { label: "Stock Availability" },
            ]}
          />

      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-700 px-6 py-5 text-white shadow-md print:hidden">
        <span className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/10" />
        <span className="pointer-events-none absolute right-40 -bottom-20 h-40 w-40 rounded-full bg-emerald-400/20" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
              <Icon icon="tabler:packages" className="h-8 w-8 text-white" />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl  text-emerald-100">Stock Availability Report</h1>
              <p className="mt-0.5 text-sm text-emerald-100">
                Stock on hand, allocated and available per warehouse as at a date.
              </p>
            </div>
          </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link href={`/${params.slug}/reports`} className={heroButton}>
            <Icon icon="tabler:layout-grid" className="h-4.5 w-4.5" />
            All Reports
          </Link>

          <div className="relative">
            <button
              type="button"
              disabled={!hasData}
              onClick={() => setExportMenuOpen((v) => !v)}
              className="flex h-10 items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-semibold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-50 disabled:opacity-60"
            >
              <Icon icon="tabler:download" className="h-4.5 w-4.5" />
              Export
              <Icon icon="tabler:chevron-down" className="h-4 w-4" />
            </button>
            {exportMenuOpen && (
              <>
                <button type="button" aria-label="Close menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setExportMenuOpen(false)} />
                <div className="absolute right-0 z-20 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <button type="button" onClick={exportToExcel} className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-emerald-950/30">
                    <Icon icon="tabler:file-spreadsheet" className="h-4.5 w-4.5 text-emerald-600" />
                    Excel (.xlsx)
                  </button>
                  <button type="button" onClick={printReport} className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-emerald-950/30">
                    <Icon icon="tabler:printer" className="h-4.5 w-4.5 text-emerald-600" />
                    Print / PDF
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* ---------------- Filters ---------------- */}
      <section className={`${cardClass} overflow-hidden print:hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 to-teal-50/60 px-5 py-3 dark:border-emerald-900/50 dark:from-emerald-950/40 dark:to-teal-950/20">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white shadow-sm">
              <Icon icon="tabler:adjustments-horizontal" className="h-5 w-5" />
            </span>
            Report Filters
          </h2>
          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            className="flex items-center gap-1 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
          >
            {showMoreFilters ? "Fewer filters" : "More filters"}
            <Icon icon={showMoreFilters ? "tabler:chevron-up" : "tabler:chevron-down"} className="h-4 w-4" />
          </button>
        </div>

        <div className="bg-gradient-to-b from-emerald-50/40 to-white p-5 dark:from-emerald-950/10 dark:to-transparent">

        {validationError && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400">
            <Icon icon="tabler:alert-circle" className="h-4 w-4 shrink-0" />
            {validationError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <label className={labelClass}>
              As at Date <span className="text-red-500">*</span>
            </label>
            <DatePicker
              value={asOfDate}
              onChange={(d) => {
                setAsOfDate(d);
                if (d) setValidationError(null);
              }}
              className={inputClass}
            />
          </div>

          <div>
            <label className={labelClass}>Item(s)</label>
            <LookupField
              value={selectedItemsText}
              placeholder="All items"
              count={selectedItemIds.length}
              onOpen={() => setIsItemModalOpen(true)}
              onClear={() => {
                setSelectedItemIds([]);
                setSelectedItemsText("");
              }}
            />
          </div>

          <div>
            <label className={labelClass}>Warehouse(s)</label>
            <LookupField
              value={selectedWarehousesText}
              placeholder="All warehouses"
              count={selectedWarehouseIds.length}
              onOpen={() => setIsWarehouseModalOpen(true)}
              onClear={() => {
                setSelectedWarehouseIds([]);
                setSelectedWarehousesText("");
              }}
            />
          </div>

          <div>
            <label className={labelClass}>Report Type</label>
            <div className="grid h-9 grid-cols-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-0.5 dark:border-emerald-900 dark:bg-emerald-950/30">
              {(["summary", "detailed"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setReportMode(m)}
                  className={`rounded-md text-sm font-semibold capitalize transition-colors ${
                    reportMode === m
                      ? "bg-emerald-700 text-white shadow-sm"
                      : "text-emerald-800 hover:bg-white dark:text-emerald-300 dark:hover:bg-emerald-950/50"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {showMoreFilters && (
            <>
              <div>
                <label className={labelClass}>Purchases Date</label>
                <select value={purchasesDateType} onChange={(e) => setPurchasesDateType(e.target.value)} className={inputClass}>
                  <option value="Invoice Date">Invoice Date</option>
                  <option value="Receipt Date">Receipt Date</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Sales Date</label>
                <select value={salesDateType} onChange={(e) => setSalesDateType(e.target.value)} className={inputClass}>
                  <option value="Invoice Date">Invoice Date</option>
                  <option value="Delivery Date">Delivery Date</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Show Results By</label>
                <select value={showResultsBy} onChange={(e) => setShowResultsBy(e.target.value)} className={inputClass}>
                  <option value="By Item">By Item</option>
                  <option value="By Warehouse">By Warehouse</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Stock Value</label>
                <button
                  type="button"
                  role="switch"
                  aria-checked={byValue}
                  onClick={() => setByValue((v) => !v)}
                  className="inline-flex h-9 items-center gap-2 text-sm font-medium"
                >
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                      byValue ? "border-emerald-600 bg-emerald-600" : "border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800"
                    }`}
                  >
                    <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-2xs transition-transform ${byValue ? "translate-x-4.5" : "translate-x-0.5"}`} />
                  </span>
                  <span className="text-slate-700 dark:text-slate-200">Show unit cost &amp; value</span>
                </button>
              </div>
            </>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-emerald-100 pt-4 dark:border-emerald-900/40">
          <button type="button" onClick={handleClearFilters} className={outlineButton}>
            <Icon icon="tabler:rotate" className="h-4.5 w-4.5" />
            Clear Filters
          </button>
          <button type="button" onClick={() => void handleGenerateReport()} disabled={loading} className={primaryButton}>
            <Icon icon={loading ? "svg-spinners:180-ring-with-bg" : "tabler:report-search"} className="h-4.5 w-4.5" />
            {loading ? "Generating..." : "Generate Report"}
          </button>
        </div>
        </div>
      </section>

      {loadError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400 print:hidden">
          <Icon icon="tabler:alert-circle" className="h-5 w-5 shrink-0" />
          {loadError}
        </div>
      )}

      {/* ---------------- Print header ---------------- */}
      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Stock Availability Report – {detailed ? "Detailed" : "Summary"}</h1>
          <p className="text-sm">
            {companyName} · As at {formatDate(generated.asOf)}
          </p>
        </div>
      )}

      {/* ---------------- KPIs ---------------- */}
      {hasData && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map((k) => (
            <div
              key={k.label}
              className={`relative flex items-center gap-4 overflow-hidden rounded-2xl border bg-gradient-to-br p-5 shadow-2xs dark:to-[#11161D] ${k.tile}`}
            >
              <span className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-white/60 dark:bg-white/5" />
              <div className={`relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-sm ${k.iconBox}`}>
                <Icon icon={k.icon} className="h-7 w-7" />
              </div>
              <div className="relative min-w-0">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{k.label}</p>
                <p className={`truncate text-2xl font-bold tabular-nums ${k.valueTone}`}>{k.value}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ---------------- Results ---------------- */}
      {loading ? (
        <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/50 text-sm text-emerald-700 dark:border-emerald-900/60 dark:from-emerald-950/30 dark:to-transparent">
          <Icon icon="svg-spinners:180-ring-with-bg" className="mb-2 h-7 w-7 text-emerald-600" />
          Generating stock availability...
        </div>
      ) : !hasData ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-emerald-300 bg-[radial-gradient(circle_at_1px_1px,rgb(16_185_129/0.12)_1px,transparent_0)] bg-[length:18px_18px] px-4 py-14 text-center dark:border-emerald-800 print:hidden">
          <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-md">
            <Icon icon="tabler:report-analytics" className="h-7 w-7" />
          </span>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {generated ? "No stock found for these filters." : "Set your filters and generate the report."}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {generated
              ? `Nothing on hand as at ${formatDate(generated.asOf)}. Try another date or fewer filters.`
              : "Results are grouped by warehouse with totals for each one."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {reportData.map((group, idx) => {
            const key = group.warehouse_id || String(idx);
            const isCollapsed = Boolean(collapsed[key]);
            const groupValue = Number(
              group.total_stock_value ?? group.entries.reduce((s, e) => s + Number(e.total_value || 0), 0),
            );

            return (
              <section key={key} className={`${cardClass} overflow-hidden break-inside-avoid`}>
                {/* Group header */}
                <button
                  type="button"
                  onClick={() => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className="flex w-full flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 via-emerald-50/50 to-teal-50/40 px-5 py-3.5 text-left transition-colors hover:from-emerald-100/70 dark:border-emerald-900/50 dark:from-emerald-950/40 dark:via-emerald-950/20 dark:to-transparent"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
                      <Icon icon="tabler:building-warehouse" className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-slate-950 dark:text-white">{group.warehouse_name}</h3>
                      <p className="text-xs text-slate-500">
                        As at {formatDate(generated?.asOf)} · {group.entries.length}{" "}
                        {group.entries.length === 1 ? "line" : "lines"}
                        {companyName ? ` · ${companyName}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                      Stock {formatNumber(group.total_stock_qty, 2)}
                    </span>
                    <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400">
                      Allocated {formatNumber(group.total_allocated_qty, 2)}
                    </span>
                    <span className="rounded-lg bg-emerald-700 px-2.5 py-1 font-semibold text-white shadow-sm">
                      Available {formatNumber(group.total_available_qty, 2)}
                    </span>
                    <Icon
                      icon="tabler:chevron-down"
                      className={`h-4 w-4 text-slate-400 transition-transform print:hidden ${isCollapsed ? "-rotate-90" : ""}`}
                    />
                  </div>
                </button>

                {!isCollapsed && (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="bg-emerald-800 text-[11px] font-semibold text-emerald-50 dark:bg-emerald-900">
                          <th className={`${thClass} pl-5`}>Item No.</th>
                          <th className={thClass}>Description</th>
                          <th className={thClass}>U.O.M</th>
                          {detailed && (
                            <>
                              <th className={thClass}>Consignment No.</th>
                              <th className={thClass}>Ref. No</th>
                              <th className={thClass}>Frame No</th>
                              <th className={thClass}>Doc. Type</th>
                              <th className={`${thClass} text-right`}>Received</th>
                              <th className={`${thClass} text-right`}>Sold</th>
                            </>
                          )}
                          <th className={`${thClass} text-right`}>Allocated</th>
                          <th className={`${thClass} bg-emerald-950/40 text-right text-white`}>Available</th>
                          {!detailed && <th className={`${thClass} text-right`}>Current</th>}
                          {detailed && (
                            <>
                              <th className={thClass}>Received On</th>
                              <th className={thClass}>Expiry</th>
                            </>
                          )}
                          {showValue && (
                            <>
                              <th className={`${thClass} text-right`}>Unit Cost</th>
                              <th className={`${thClass} pr-5 text-right`}>Total Value</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-emerald-100/70 text-slate-700 dark:divide-emerald-900/30 dark:text-slate-300">
                        {group.entries.map((e, eIdx) => {
                          const d = e as StockDetailEntry;
                          const s = e as StockSummaryEntry;
                          return (
                            <tr key={eIdx} className="even:bg-emerald-50/30 hover:bg-emerald-50/70 dark:even:bg-emerald-950/10 dark:hover:bg-emerald-950/30">
                              <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">{e.item_code}</td>
                              <td className="min-w-[180px] px-3 py-2 text-slate-900 dark:text-slate-100">{e.description}</td>
                              <td className="px-3 py-2">{e.uom}</td>
                              {detailed && (
                                <>
                                  <td className="px-3 py-2 text-slate-500">{d.consignment_no || "—"}</td>
                                  <td className="px-3 py-2 text-slate-500">{d.ref_no || "—"}</td>
                                  <td className="px-3 py-2 text-slate-500">{d.frame_no || "—"}</td>
                                  <td className="whitespace-nowrap px-3 py-2">
                                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                      {docTypeLabel(d.doc_type)}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(d.received_qty)}</td>
                                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(d.sold_qty)}</td>
                                </>
                              )}
                              <td className="px-3 py-2 text-right tabular-nums text-amber-700 dark:text-amber-400">{formatNumber(e.allocated_qty)}</td>
                              <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                                {formatNumber(e.available_qty)}
                              </td>
                              {!detailed && <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatNumber(s.current_qty)}</td>}
                              {detailed && (
                                <>
                                  <td className="whitespace-nowrap px-3 py-2">{formatDate(d.date_received)}</td>
                                  <td className="whitespace-nowrap px-3 py-2">{formatDate(d.expiry_date)}</td>
                                </>
                              )}
                              {showValue && (
                                <>
                                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(e.unit_cost || 0, 2)}</td>
                                  <td className="px-3 py-2 pr-5 text-right font-semibold tabular-nums">{formatNumber(e.total_value || 0, 2)}</td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-emerald-300 bg-emerald-50 text-xs font-bold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
                          <td colSpan={detailed ? 7 : 3} className="px-3 py-2.5 pl-5 text-right">
                            Warehouse Total
                          </td>
                          {detailed && (
                            <>
                              <td className="px-3 py-2.5" />
                              <td className="px-3 py-2.5" />
                            </>
                          )}
                          <td className="px-3 py-2.5 text-right tabular-nums text-amber-700 dark:text-amber-400">
                            {formatNumber(group.total_allocated_qty, 2)}
                          </td>
                          <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">
                            {formatNumber(group.total_available_qty, 2)}
                          </td>
                          {!detailed && (
                            <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(group.total_stock_qty, 2)}</td>
                          )}
                          {detailed && <td colSpan={2} className="px-3 py-2.5" />}
                          {showValue && (
                            <>
                              <td className="px-3 py-2.5" />
                              <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{formatNumber(groupValue, 2)}</td>
                            </>
                          )}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </section>
            );
          })}

          {/* Grand total */}
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-700 p-5 text-white shadow-md">
            <span className="pointer-events-none absolute -right-12 -bottom-16 h-48 w-48 rounded-full bg-white/10" />
            <h3 className="relative mb-3 flex items-center gap-2 text-base font-bold text-white">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25">
                <Icon icon="tabler:sum" className="h-5 w-5" />
              </span>
              Grand Total as at {formatDate(generated?.asOf)}
            </h3>
            <div className="relative grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { label: "Total Stock Qty.", value: totals.stock, tone: "text-white" },
                { label: "Total Allocated Qty.", value: totals.allocated, tone: "text-amber-200" },
                { label: "Total Available Qty.", value: totals.available, tone: "text-emerald-100" },
              ].map((t) => (
                <div key={t.label} className="rounded-xl bg-white/10 px-4 py-3 ring-1 ring-white/20 backdrop-blur-sm">
                  <p className="text-xs font-medium text-emerald-100">{t.label}</p>
                  <p className={`text-xl font-bold tabular-nums ${t.tone}`}>{formatNumber(t.value, 2)}</p>
                </div>
              ))}
            </div>
            {showValue && (
              <p className="relative mt-3 text-right text-sm font-semibold text-emerald-100">
                Total stock value: <span className="tabular-nums text-white">{formatNumber(totals.value, 2)}</span>
              </p>
            )}
          </section>
        </div>
      )}

      {/* ---------------- Modals ---------------- */}
      {isItemModalOpen && (
        <ItemLookupModal
          open={isItemModalOpen}
          multiple={true}
          onClose={() => setIsItemModalOpen(false)}
          onSelectMultiple={(items: ItemLookupRecord[]) => {
            setSelectedItemIds(items.map((i) => i.id));
            setSelectedItemsText(items.map((i) => `${i.item_code} - ${i.description}`).join("; "));
          }}
        />
      )}

      {isWarehouseModalOpen && (
        <WarehouseLookupModal
          open={isWarehouseModalOpen}
          multiple={true}
          onClose={() => setIsWarehouseModalOpen(false)}
          onSelectMultiple={(warehouses: WarehouseLookupRecord[]) => {
            setSelectedWarehouseIds(warehouses.map((w) => w.id));
            setSelectedWarehousesText(warehouses.map((w) => w.name).join("; "));
          }}
        />
      )}
    </div>
  );
}
