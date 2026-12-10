// app/[slug]/reports/inv_pur_supp/page.tsx

"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Icon } from "@iconify/react";
import { format, startOfMonth, endOfMonth } from "date-fns";
import * as XLSX from "xlsx";

import ItemLookupModal, {
  ItemLookupRecord,
} from "@/app/components/shared/modals/ItemLookupModal";
import SupplierLookupModal, {
  SupplierLookupItem,
} from "@/app/components/shared/modals/SupplierLookupModal";
import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type PurchaseEntry = {
  id: string;
  posting_date?: string;
  invoice_no: string;
  supplier_invoice_no?: string;
  supplier_no: string;
  supplier_name: string;
  uom: string;
  quantity: number;
  amount_lcy: number;
  amount_incl_vat: number;
};

type PurchaseGroup = {
  item_id: string;
  item_no: string;
  description: string;
  entries: PurchaseEntry[];
  total_qty: number;
  total_amount_lcy: number;
  total_amount_incl_vat: number;
};

type ReportMode = "summary" | "detailed";

/** Settings the shown report was generated with (results follow these, not the live filters). */
type Generated = {
  mode: ReportMode;
  from: Date;
  to: Date;
};

/** One supplier's totals for an item. */
type SupplierLine = {
  supplier_no: string;
  supplier_name: string;
  uom: string;
  quantity: number;
  amount_lcy: number;
  amount_incl_vat: number;
  receipts: number;
};

/* ------------------------------------------------------------------ */
/* Theme (same as the Stock Availability report)                       */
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

const formatNumber = (val: number | string | undefined, decimals = 2) => {
  const num = Number(val || 0);
  if (num === 0) return decimals ? "0.00" : "0";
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

/** Purchases of one item, added up per supplier (largest first). */
const bySupplier = (group: PurchaseGroup): SupplierLine[] => {
  const map = new Map<string, SupplierLine>();
  group.entries.forEach((e) => {
    const key = e.supplier_no || e.supplier_name;
    const line = map.get(key) ?? {
      supplier_no: e.supplier_no,
      supplier_name: e.supplier_name,
      uom: e.uom,
      quantity: 0,
      amount_lcy: 0,
      amount_incl_vat: 0,
      receipts: 0,
    };
    line.quantity += Number(e.quantity || 0);
    line.amount_lcy += Number(e.amount_lcy || 0);
    line.amount_incl_vat += Number(e.amount_incl_vat || 0);
    line.receipts += 1;
    map.set(key, line);
  });
  return [...map.values()].sort((a, b) => b.amount_lcy - a.amount_lcy);
};

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function ItemPurchasesBySupplierReport() {
  const params = useParams<{ slug: string }>();
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState("");

  // Filters
  const [startDate, setStartDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [endDate, setEndDate] = useState<Date | undefined>(endOfMonth(new Date()));
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [selectedItemsText, setSelectedItemsText] = useState("");
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>([]);
  const [selectedSuppliersText, setSelectedSuppliersText] = useState("");
  const [reportMode, setReportMode] = useState<ReportMode>("detailed");
  const [showMoreFilters, setShowMoreFilters] = useState(true);

  // Modals / menus
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  // Results
  const [reportData, setReportData] = useState<PurchaseGroup[]>([]);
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
    if (!startDate || !endDate) {
      setValidationError("Please choose both the From and To dates.");
      return;
    }
    if (startDate > endDate) {
      setValidationError("The From date must be on or before the To date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const query = new URLSearchParams();
      query.append("startDate", format(startDate, "yyyy-MM-dd"));
      query.append("endDate", format(endDate, "yyyy-MM-dd"));
      if (selectedItemIds.length > 0) query.append("itemIds", selectedItemIds.join(","));
      if (selectedSupplierIds.length > 0) query.append("supplierIds", selectedSupplierIds.join(","));
      // Always load the lines: the summary view adds them up per supplier here.
      query.append("reportType", "Detailed");

      const res = await fetch(`/api/reports/inv-pur-supp?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the item purchases report.");

      setReportData(json.data || []);
      setGenerated({ mode: reportMode, from: startDate, to: endDate });
      setCollapsed({});
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setStartDate(startOfMonth(new Date()));
    setEndDate(endOfMonth(new Date()));
    setSelectedItemIds([]);
    setSelectedItemsText("");
    setSelectedSupplierIds([]);
    setSelectedSuppliersText("");
    setReportMode("detailed");
    setReportData([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  /* Grand totals */
  const totals = useMemo(() => {
    const suppliers = new Set<string>();
    const t = reportData.reduce(
      (acc, g) => {
        g.entries.forEach((e) => suppliers.add(e.supplier_no || e.supplier_name));
        return {
          qty: acc.qty + Number(g.total_qty || 0),
          excl: acc.excl + Number(g.total_amount_lcy || 0),
          incl: acc.incl + Number(g.total_amount_incl_vat || 0),
          lines: acc.lines + g.entries.length,
        };
      },
      { qty: 0, excl: 0, incl: 0, lines: 0 },
    );
    return { ...t, suppliers: suppliers.size };
  }, [reportData]);

  /* Items ranked by purchase value (summary view) */
  const ranked = useMemo(
    () =>
      [...reportData]
        .sort((a, b) => Number(b.total_amount_lcy || 0) - Number(a.total_amount_lcy || 0))
        .map((g) => ({ group: g, suppliers: bySupplier(g) })),
    [reportData],
  );

  const mode = generated?.mode ?? reportMode;
  const detailed = mode === "detailed";
  const hasData = reportData.length > 0;
  const periodText = generated ? `${formatDate(generated.from)} – ${formatDate(generated.to)}` : "";

  const exportToExcel = () => {
    const workbook = XLSX.utils.book_new();
    const rows: Record<string, string | number>[] = [];

    reportData.forEach((group) => {
      if (detailed) {
        group.entries.forEach((e) => {
          rows.push({
            "Item No": group.item_no,
            "Item Description": group.description,
            "Invoice No.": e.invoice_no,
            "Invoice Date": formatDate(e.posting_date),
            "Supplier Invoice No.": e.supplier_invoice_no || "",
            "Supplier No.": e.supplier_no,
            "Supplier Name": e.supplier_name,
            "U.O.M": e.uom,
            Quantity: e.quantity,
            "Amount (LCY)": e.amount_lcy,
            "Amount Incl. VAT (LCY)": e.amount_incl_vat,
          });
        });
      } else {
        bySupplier(group).forEach((s) => {
          rows.push({
            "Item No": group.item_no,
            "Item Description": group.description,
            "Supplier No.": s.supplier_no,
            "Supplier Name": s.supplier_name,
            "U.O.M": s.uom,
            Receipts: s.receipts,
            Quantity: s.quantity,
            "Amount (LCY)": s.amount_lcy,
            "Amount Incl. VAT (LCY)": s.amount_incl_vat,
          });
        });
      }
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(workbook, ws, "Item Purchases By Supplier");
    XLSX.writeFile(workbook, `Item_Purchases_By_Supplier_${format(new Date(), "yyyyMMdd")}.xlsx`);
    setExportMenuOpen(false);
  };

  const printReport = () => {
    setExportMenuOpen(false);
    window.setTimeout(() => window.print(), 50);
  };

  const kpis = [
    {
      label: "Items Purchased",
      value: `${reportData.length.toLocaleString("en-GB")} / ${totals.lines.toLocaleString("en-GB")} lines`,
      icon: "tabler:packages",
      tile: "from-emerald-50 to-white border-emerald-200 dark:from-emerald-950/40 dark:border-emerald-900/60",
      iconBox: "bg-emerald-700 text-white",
      valueTone: "text-emerald-900 dark:text-emerald-200",
    },
    {
      label: "Suppliers",
      value: totals.suppliers.toLocaleString("en-GB"),
      icon: "tabler:building-store",
      tile: "from-teal-50 to-white border-teal-200 dark:from-teal-950/30 dark:border-teal-900/60",
      iconBox: "bg-teal-600 text-white",
      valueTone: "text-teal-800 dark:text-teal-300",
    },
    {
      label: "Total Quantity",
      value: formatNumber(totals.qty, 0),
      icon: "tabler:stack-2",
      tile: "from-amber-50 to-white border-amber-200 dark:from-amber-950/30 dark:border-amber-900/60",
      iconBox: "bg-amber-500 text-white",
      valueTone: "text-amber-800 dark:text-amber-300",
    },
    {
      label: "Purchases Excl. VAT",
      value: formatNumber(totals.excl),
      icon: "tabler:coins",
      tile: "from-lime-50 to-white border-lime-200 dark:from-lime-950/30 dark:border-lime-900/60",
      iconBox: "bg-lime-600 text-white",
      valueTone: "text-lime-800 dark:text-lime-300",
    },
  ];

  return (
    <div className="w-full space-y-5">
      {/* ---------------- Header ---------------- */}
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${params.slug}/reports` },
          { label: "Item Purchases By Supplier(s)" },
        ]}
      />

      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-700 px-6 py-5 text-white shadow-md print:hidden">
        <span className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/10" />
        <span className="pointer-events-none absolute right-40 -bottom-20 h-40 w-40 rounded-full bg-emerald-400/20" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
              <Icon icon="tabler:shopping-cart" className="h-8 w-8 text-white" />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl  text-emerald-100">Item Purchases By Supplier(s)</h1>
              <p className="mt-0.5 text-sm text-emerald-100">
                Items invoiced by each supplier over a period (posted purchase invoices).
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
                className="flex h-10 items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-semibold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-50 disabled:opacity-50"
              >
                <Icon icon="tabler:download" className="h-4.5 w-4.5" />
                Export
                <Icon icon="tabler:chevron-down" className="h-4 w-4" />
              </button>
              {exportMenuOpen && (
                <>
                  <button
                    type="button"
                    aria-label="Close menu"
                    className="fixed inset-0 z-10 cursor-default"
                    onClick={() => setExportMenuOpen(false)}
                  />
                  <div className="absolute right-0 z-20 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={exportToExcel}
                      className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Icon icon="tabler:file-spreadsheet" className="h-4.5 w-4.5 text-emerald-600" />
                      Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={printReport}
                      className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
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

      <section className={`${cardClass} overflow-hidden print:hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 to-teal-50/60 px-5 py-3 dark:border-emerald-900/40 dark:from-emerald-950/30 dark:to-teal-950/20">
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
                From Date <span className="text-red-500">*</span>
              </label>
              <DatePicker
                value={startDate}
                onChange={(d) => {
                  setStartDate(d);
                  if (d) setValidationError(null);
                }}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                To Date <span className="text-red-500">*</span>
              </label>
              <DatePicker
                value={endDate}
                onChange={(d) => {
                  setEndDate(d);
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
              <div className="sm:col-span-2">
                <label className={labelClass}>Supplier(s)</label>
                <LookupField
                  value={selectedSuppliersText}
                  placeholder="All suppliers"
                  count={selectedSupplierIds.length}
                  onOpen={() => setIsSupplierModalOpen(true)}
                  onClear={() => {
                    setSelectedSupplierIds([]);
                    setSelectedSuppliersText("");
                  }}
                />
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-emerald-100 pt-4 dark:border-emerald-900/40">
            <button type="button" onClick={handleClearFilters} className={outlineButton}>
              <Icon icon="tabler:rotate" className="h-4.5 w-4.5" />
              Clear Filters
            </button>
            <button
              type="button"
              onClick={() => void handleGenerateReport()}
              disabled={loading}
              className={primaryButton}
            >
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
          <h1 className="text-xl font-bold">Item Purchases By Supplier(s) – {detailed ? "Detailed" : "Summary"}</h1>
          <p className="text-sm">
            {companyName} · {periodText}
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

      {loading ? (
        <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/50 text-sm text-emerald-700 dark:border-emerald-900/50 dark:from-emerald-950/20 dark:to-transparent dark:text-emerald-400">
          <Icon icon="svg-spinners:180-ring-with-bg" className="mb-2 h-7 w-7 text-emerald-600" />
          Generating item purchases...
        </div>
      ) : !hasData ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-emerald-300 bg-[radial-gradient(circle_at_1px_1px,rgb(16_185_129/0.12)_1px,transparent_0)] bg-[length:18px_18px] px-6 py-14 text-center dark:border-emerald-900/60">
          <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-md">
            <Icon icon="tabler:report-analytics" className="h-7 w-7" />
          </span>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {generated ? "No purchases found for these filters." : "Set your filters and generate the report."}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {generated
              ? `Nothing invoiced between ${periodText}. Try another period or fewer filters.`
              : "Results are grouped by item with the suppliers and totals for each one."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {detailed ? (
            /* ---------- Detailed: one card per item ---------- */
            reportData.map((group, idx) => {
              const key = group.item_id || String(idx);
              const isCollapsed = Boolean(collapsed[key]);
              const supplierCount = new Set(group.entries.map((e) => e.supplier_no || e.supplier_name)).size;

              return (
                <section key={key} className={`${cardClass} overflow-hidden break-inside-avoid`}>
                  <button
                    type="button"
                    onClick={() => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))}
                    className="flex w-full flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 via-emerald-50/50 to-teal-50/40 px-5 py-3.5 text-left dark:border-emerald-900/40 dark:from-emerald-950/30 dark:via-emerald-950/10 dark:to-teal-950/20"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
                        <Icon icon="tabler:package" className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-slate-950 dark:text-white">
                          <span className="font-mono text-emerald-800 dark:text-emerald-400">{group.item_no}</span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          {group.description}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {periodText} · {group.entries.length} {group.entries.length === 1 ? "line" : "lines"}
                          {companyName ? ` · ${companyName}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 font-semibold text-teal-800 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-300">
                        {supplierCount} {supplierCount === 1 ? "supplier" : "suppliers"}
                      </span>
                      <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400">
                        Qty {formatNumber(group.total_qty, 0)}
                      </span>
                      <span className="rounded-lg bg-emerald-700 px-2.5 py-1 font-semibold text-white shadow-sm">
                        Amount {formatNumber(group.total_amount_lcy)}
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
                            <th className={`${thClass} pl-5`}>Invoice No.</th>
                            <th className={thClass}>Invoice Date</th>
                            <th className={thClass}>Supplier No.</th>
                            <th className={thClass}>Supplier Name</th>
                            <th className={thClass}>U.O.M</th>
                            <th className={`${thClass} text-right`}>Quantity</th>
                            <th className={`${thClass} bg-emerald-950/40 text-right text-white`}>Amount (LCY)</th>
                            <th className={`${thClass} pr-5 text-right`}>Incl. VAT (LCY)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-emerald-100/70 text-slate-700 dark:divide-emerald-900/30 dark:text-slate-300">
                          {group.entries.map((e, eIdx) => (
                            <tr
                              key={e.id || eIdx}
                              className="even:bg-emerald-50/30 hover:bg-emerald-50/70 dark:even:bg-emerald-950/10 dark:hover:bg-emerald-950/30"
                            >
                              <td className="whitespace-nowrap px-3 py-2 pl-5">
                                <span className="block font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                                  {e.invoice_no || "—"}
                                </span>
                                {e.supplier_invoice_no && (
                                  <span className="block text-[10px] text-slate-400">Supp. inv. {e.supplier_invoice_no}</span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2">{formatDate(e.posting_date)}</td>
                              <td className="whitespace-nowrap px-3 py-2 font-mono">{e.supplier_no}</td>
                              <td className="min-w-[180px] px-3 py-2 text-slate-900 dark:text-slate-100">{e.supplier_name}</td>
                              <td className="px-3 py-2">{e.uom}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatNumber(e.quantity, 0)}</td>
                              <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                                {formatNumber(e.amount_lcy)}
                              </td>
                              <td className="px-3 py-2 pr-5 text-right font-semibold tabular-nums">
                                {formatNumber(e.amount_incl_vat)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 border-emerald-300 bg-emerald-50 text-xs font-bold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
                            <td colSpan={5} className="px-3 py-2.5 pl-5 text-right">
                              Item Total
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(group.total_qty, 0)}</td>
                            <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">
                              {formatNumber(group.total_amount_lcy)}
                            </td>
                            <td className="px-3 py-2.5 pr-5 text-right tabular-nums">
                              {formatNumber(group.total_amount_incl_vat)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </section>
              );
            })
          ) : (
            /* ---------- Summary: items ranked, with supplier split ---------- */
            <section className={`${cardClass} overflow-hidden`}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 via-emerald-50/50 to-teal-50/40 px-5 py-3.5 dark:border-emerald-900/40 dark:from-emerald-950/30 dark:via-emerald-950/10 dark:to-teal-950/20">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
                    <Icon icon="tabler:list-numbers" className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-slate-950 dark:text-white">Purchases by item and supplier</h3>
                    <p className="text-xs text-slate-500">
                      {periodText} · ranked by amount
                      {companyName ? ` · ${companyName}` : ""}
                    </p>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-emerald-800 text-[11px] font-semibold text-emerald-50 dark:bg-emerald-900">
                      <th className={`${thClass} w-12 pl-5 text-center`}>#</th>
                      <th className={thClass}>Item / Supplier</th>
                      <th className={`${thClass} text-right`}>Receipts</th>
                      <th className={`${thClass} text-right`}>Quantity</th>
                      <th className={`${thClass} w-[200px]`}>Share of Purchases</th>
                      <th className={`${thClass} bg-emerald-950/40 text-right text-white`}>Amount (LCY)</th>
                      <th className={`${thClass} pr-5 text-right`}>Incl. VAT (LCY)</th>
                    </tr>
                  </thead>
                  {ranked.map(({ group, suppliers }, i) => {
                    const share = totals.excl > 0 ? (Number(group.total_amount_lcy || 0) / totals.excl) * 100 : 0;
                    return (
                      <tbody
                        key={group.item_id || i}
                        className="border-b border-emerald-100 text-slate-700 dark:border-emerald-900/40 dark:text-slate-300"
                      >
                        <tr className="bg-emerald-50/50 dark:bg-emerald-950/20">
                          <td className="px-3 py-2 pl-5 text-center">
                            <span
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ${
                                i < 3
                                  ? "bg-emerald-700 text-white"
                                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                              }`}
                            >
                              {i + 1}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-400">{group.item_no}</span>
                            <span className="ml-2 font-semibold text-slate-900 dark:text-slate-100">{group.description}</span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{group.entries.length}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatNumber(group.total_qty, 0)}</td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-950/50">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-teal-500"
                                  style={{ width: `${Math.min(100, Math.max(0, share))}%` }}
                                />
                              </div>
                              <span className="w-12 text-right text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                                {share.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="bg-emerald-100/50 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-400">
                            {formatNumber(group.total_amount_lcy)}
                          </td>
                          <td className="px-3 py-2 pr-5 text-right font-semibold tabular-nums">
                            {formatNumber(group.total_amount_incl_vat)}
                          </td>
                        </tr>
                        {suppliers.map((s) => (
                          <tr key={s.supplier_no || s.supplier_name} className="hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20">
                            <td className="px-3 py-1.5 pl-5" />
                            <td className="px-3 py-1.5">
                              <span className="inline-flex items-center gap-1.5 pl-4 text-slate-700 dark:text-slate-300">
                                <Icon icon="tabler:corner-down-right" className="h-3.5 w-3.5 text-slate-400" />
                                <span className="font-mono text-[11px] text-slate-500">{s.supplier_no}</span>
                                {s.supplier_name}
                              </span>
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">{s.receipts}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">
                              {formatNumber(s.quantity, 0)} <span className="text-[10px] text-slate-400">{s.uom}</span>
                            </td>
                            <td className="px-3 py-1.5" />
                            <td className="px-3 py-1.5 text-right tabular-nums">{formatNumber(s.amount_lcy)}</td>
                            <td className="px-3 py-1.5 pr-5 text-right tabular-nums text-slate-500">
                              {formatNumber(s.amount_incl_vat)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    );
                  })}
                  <tfoot>
                    <tr className="border-t-2 border-emerald-300 bg-emerald-50 text-xs font-bold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
                      <td colSpan={2} className="px-3 py-2.5 pl-5 text-right">
                        Total
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{totals.lines}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(totals.qty, 0)}</td>
                      <td className="px-3 py-2.5" />
                      <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">
                        {formatNumber(totals.excl)}
                      </td>
                      <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{formatNumber(totals.incl)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          )}

          {/* Grand total */}
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-700 p-5 text-white shadow-md">
            <span className="pointer-events-none absolute -right-12 -bottom-16 h-48 w-48 rounded-full bg-white/10" />
            <h3 className="relative mb-3 flex items-center gap-2 text-base font-bold text-white">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25">
                <Icon icon="tabler:sum" className="h-5 w-5" />
              </span>
              Grand Total · {periodText}
            </h3>
            <div className="relative grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { label: "Total Quantity", value: formatNumber(totals.qty, 0), tone: "text-white" },
                { label: "Amount (Incl. VAT)", value: formatNumber(totals.incl), tone: "text-amber-200" },
                { label: "Amount (Excl. VAT)", value: formatNumber(totals.excl), tone: "text-emerald-100" },
              ].map((t) => (
                <div key={t.label} className="rounded-xl bg-white/10 px-4 py-3 ring-1 ring-white/20 backdrop-blur-sm">
                  <p className="text-xs font-medium text-emerald-100">{t.label}</p>
                  <p className={`text-xl font-bold tabular-nums ${t.tone}`}>{t.value}</p>
                </div>
              ))}
            </div>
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
            setSelectedItemsText(items.map((i) => `${i.item_code} - ${i.name}`).join("; "));
          }}
        />
      )}

      {isSupplierModalOpen && (
        <SupplierLookupModal
          open={isSupplierModalOpen}
          multiple={true}
          onClose={() => setIsSupplierModalOpen(false)}
          onSelectMultiple={(suppliers: SupplierLookupItem[]) => {
            setSelectedSupplierIds(suppliers.map((s) => s.id));
            setSelectedSuppliersText(
              suppliers.map((s) => [s.supplier_code, s.name].filter(Boolean).join(" - ")).join("; "),
            );
          }}
        />
      )}
    </div>
  );
}
