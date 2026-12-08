// app/[slug]/reports/sales_ageing/page.tsx

"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import {
  Search,
  RotateCcw,
  FileText,
  Download,
  FileSpreadsheet,
} from "lucide-react";

import { Icon } from "@iconify/react";

import CustomerLookupModal, {
  CustomerLookupItem,
} from "@/app/components/shared/modals/CustomerLookupModal";

import { DatePicker } from "@/components/ui/date-picker";
import { format, startOfDay } from "date-fns";
import { Button } from "@/components/ui/button";
import * as XLSX from "xlsx";
import { useLoader } from "@/app/context/LoaderContext";
import {
  ReportHero,
  ReportFilterTitle,
  reportFilterCardClass,
} from "@/app/components/reports/ReportTheme";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

type SummaryRow = {
  vendor_id: string;
  vendor_no: string;
  vendor_name: string;
  currency_code: string;
  total: number;
  total_fcy: number;
  fcy_b0_30: number;
  fcy_b31_60: number;
  fcy_b61_90: number;
  fcy_b91_120: number;
  fcy_b_over_120: number;
};

type DetailedEntry = {
  id: string;
  posting_date: string;
  due_date: string | null;
  document_type: string;
  document_no: string;
  description: string;
  currency_code: string;
  outstanding_fcy: number;
  outstanding_lcy: number;
  running_balance_fcy: number;
};

type DetailedGroup = {
  vendor_id: string;
  vendor_no: string;
  vendor_name: string;
  currency_code: string;
  total_fcy: number;
  total_lcy: number;
  entries: DetailedEntry[];
};

type SummaryTotals = {
  lcy?: {
    total: number;
    b0_30: number;
    b31_60: number;
    b61_90: number;
    b91_120: number;
    b_over_120: number;
  };
  total_lcy?: number;
  currencies: Array<{
    currency_code: string;
    total: number;
    b0_30?: number;
    b31_60?: number;
    b61_90?: number;
    b91_120?: number;
    b_over_120?: number;
  }>;
};

type DetailedExportRow = {
  Customer: string;
  "Posting Date": string;
  "Document Type": string;
  "Document No": string;
  Currency: string;
  "Outstanding Amount": number;
  "Outstanding Amount (LCY)": number;
  "Due Date": string;
  Balance: number;
};

export default function CustomerAgeingReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [loading, setLoading] = useState(false);
  const { show, hide } = useLoader();
  const [validationError, setValidationError] = useState<string | null>(null);

  // Filter State Hooks
  const [asOfDate, setAsOfDate] = useState<Date | undefined>(
    startOfDay(new Date()),
  );
  const [viewMode, setViewMode] = useState<"Summary" | "Detailed">("Summary");

  // Report Data States
  const [summaryData, setSummaryData] = useState<SummaryRow[]>([]);
  const [detailedData, setDetailedData] = useState<DetailedGroup[]>([]);
  const [summaryTotals, setSummaryTotals] = useState<SummaryTotals | null>(
    null,
  );

  // Selection Arrays for Lookup Modal
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<string[]>([]);
  const [selectedCustomers, setSelectedCustomers] = useState<
    CustomerLookupItem[]
  >([]);

  // Modals / Export Menu
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);

  const handleGenerateReport = async () => {
    if (!asOfDate) {
      setValidationError("'Date as at' parameter is mandatory.");
      return;
    }
    setValidationError(null);

    try {
      setLoading(true);
      const params = new URLSearchParams();
      params.append("asOfDate", format(asOfDate, "yyyy-MM-dd"));
      params.append("viewMode", viewMode);

      if (selectedCustomerIds.length > 0) {
        params.append("customerIds", selectedCustomerIds.join(","));
      }

      const res = await fetch(
        `/api/reports/customer-ageing?${params.toString()}`,
      );
      if (!res.ok) throw new Error("Failed fetching ageing data");

      const json = await res.json();
      setSummaryTotals(json.summaryTotals || null);

      if (viewMode === "Summary") {
        setSummaryData(json.data || []);
        setDetailedData([]);
      } else {
        setDetailedData(json.data || []);
        setSummaryData([]);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setAsOfDate(startOfDay(new Date()));
    setViewMode("Summary");
    setSelectedCustomerIds([]);
    setSelectedCustomers([]);
    setSummaryData([]);
    setDetailedData([]);
    setSummaryTotals(null);
    setValidationError(null);
  };

  const formatCurrency = (val: number | string) => {
    const num = Number(val || 0);
    if (num === 0) return "-";
    const formatted = Math.abs(num).toLocaleString("en-GB", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return num < 0 ? `(${formatted})` : formatted;
  };

  const formatDate = (date: Date | string | null | undefined) => {
    if (!date) return "";
    try {
      return format(new Date(date), "dd/MM/yyyy");
    } catch {
      return "";
    }
  };

  const exportToExcel = () => {
    const workbook = XLSX.utils.book_new();

    if (viewMode === "Summary") {
      const rows = summaryData.map((r) => ({
        "Customer No": r.vendor_no,
        Name: r.vendor_name,
        Currency: r.currency_code,
        Total: r.total_fcy,
        "0 - 30 Days": r.fcy_b0_30,
        "31 - 60 Days": r.fcy_b31_60,
        "61 - 90 Days": r.fcy_b61_90,
        "91 - 120 Days": r.fcy_b91_120,
        "Over 120 Days": r.fcy_b_over_120,
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(workbook, ws, "Ageing Summary");
    } else {
      const rows: DetailedExportRow[] = [];
      detailedData.forEach((group) => {
        group.entries.forEach((e) => {
          rows.push({
            Customer: `${group.vendor_name} (${group.vendor_no})`,
            "Posting Date": formatDate(e.posting_date),
            "Document Type": e.document_type,
            "Document No": e.document_no,
            Currency: e.currency_code,
            "Outstanding Amount": e.outstanding_fcy,
            "Outstanding Amount (LCY)": e.outstanding_lcy,
            "Due Date": formatDate(e.due_date),
            Balance: e.running_balance_fcy,
          });
        });
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(workbook, ws, "Ageing Detailed");
    }

    XLSX.writeFile(
      workbook,
      `Customer_Ageing_${viewMode}_${format(new Date(), "yyyyMMdd")}.xlsx`,
    );
    setExportMenuOpen(false);
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Customer Ageing Report" },
        ]}
      />

      <ReportHero
        title="Customer Ageing Report"
        subtitle="Outstanding customer balances grouped by age."
        icon="tabler:hourglass"
      />
      {/* Search Filter Board */}
      <div className={reportFilterCardClass}>
        <ReportFilterTitle />

        {validationError && (
          <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 px-3 py-1.5 rounded text-xs font-medium">
            ⚠️ {validationError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs items-center">
          {/* Mandatory Date Filter */}
          <div className="flex flex-col gap-1">
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Date as at <span className="text-red-500">*</span>
            </label>
            <DatePicker
              value={asOfDate}
              onChange={(d) => {
                setAsOfDate(d);
                if (d) setValidationError(null);
              }}
              className="w-full bg-white text-slate-900 border border-slate-300 px-3 py-1.5 rounded-lg focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
            />
            {/* <DatePicker
              value={asOfDate}
              onChange={(d) => {
                setAsOfDate(d);
                if (d) setValidationError(null);
              }}
              maxDate={new Date()}
              className="w-full bg-white text-slate-900 border border-slate-300 px-3 py-1.5 rounded-lg focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
            /> */}
          </div>

          {/* Customer Multi-select */}
          <div className="flex flex-col gap-1">
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Select Customer(s)
            </label>
            <div
              className="relative cursor-pointer"
              onClick={() => setCustomerModalOpen(true)}
            >
              <input
                readOnly
                placeholder="All Customers Selected"
                value={
                  selectedCustomerIds.length
                    ? `${selectedCustomerIds.length} Customer(s) selected`
                    : ""
                }
                className="w-full bg-white text-slate-800 rounded px-2 py-1.5 pr-8 focus:outline-none cursor-pointer border border-slate-300 dark:border-slate-700"
              />
              <Icon
                icon="tabler:external-link"
                className="absolute right-2.5 top-1.5 w-4 h-4 text-slate-400 pointer-events-none"
              />
              {/* <span className="absolute right-2.5 top-1.5 text-slate-400 pointer-events-none">
                ❐
              </span> */}
            </div>
          </div>

          {/* Radio View Mode Selector */}
          <div className="flex flex-col gap-1">
            <label className="font-semibold text-slate-700 dark:text-slate-300">Report Type</label>
            <div className="flex items-center gap-4 pt-1 text-slate-700 dark:text-slate-300 font-medium">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="viewMode"
                  checked={viewMode === "Summary"}
                  onChange={() => setViewMode("Summary")}
                  className="accent-emerald-500"
                />
                Summary
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="viewMode"
                  checked={viewMode === "Detailed"}
                  onChange={() => setViewMode("Detailed")}
                  className="accent-emerald-500"
                />
                Detailed
              </label>
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-2 justify-end pt-4">
            <Button
              onClick={handleGenerateReport}
              disabled={loading}
              variant="save"
            >
              <Search className="h-3.5 w-3.5" />{" "}
              {loading ? "Generating..." : "Generate Report"}
            </Button>
            <Button onClick={handleClearFilters} variant="cancel">
              <RotateCcw className="h-3.5 w-3.5" /> Clear Filter
            </Button>
          </div>
          {/* <div className="flex gap-2 justify-end pt-4">
            <Button
              onClick={handleGenerateReport}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-1.5 rounded flex items-center gap-1.5 transition text-xs shadow"
            >
              <Search className="h-3.5 w-3.5" /> Generate Report
            </Button>
            <Button
              onClick={handleClearFilters}
              className="bg-emerald-800 hover:bg-emerald-900 text-white font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition text-xs shadow"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Clear Filter
            </Button>
          </div> */}
        </div>
      </div>

      {/* Presentation Container */}
      <div className="bg-white rounded-lg shadow border border-slate-200 overflow-hidden flex flex-col">
        {/* Header Metadata */}
        <div className="p-6 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <FileText className="text-emerald-700 h-5 w-5" /> Customer Ageing
              Report ({viewMode})
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              As at{" "}
              <span className="font-semibold">{formatDate(asOfDate)}</span>
            </p>
          </div>

          {/* Export Menu */}
          <div className="relative">
            <Button
              disabled={summaryData.length === 0 && detailedData.length === 0}
              onClick={() => setExportMenuOpen(!exportMenuOpen)}
              className="border border-slate-200 text-slate-700 font-semibold px-3 py-1.5 rounded text-xs bg-white hover:bg-slate-50 flex items-center gap-1.5 transition shadow-sm disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> Export As ▾
            </Button>

            {exportMenuOpen && (
              <div className="absolute right-0 mt-1 w-40 bg-white border border-slate-200 rounded-md shadow-lg z-20 py-1 text-xs">
                <button
                  onClick={exportToExcel}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-slate-700"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Excel
                  (.xlsx)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Data Display Tables */}
        <div className="overflow-x-auto w-full">
          {viewMode === "Summary" ? (
            /* SUMMARY TABLE PRESENTATION */
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-emerald-800 text-emerald-50 dark:bg-emerald-900 font-bold sticky top-0 z-10">
                <tr>
                  <th className="p-3">Customer No.</th>
                  <th className="p-3">Name</th>
                  <th className="p-3 text-center">Currency</th>
                  <th className="p-3 text-right">Total</th>
                  <th className="p-3 text-right">0 - 30 Days</th>
                  <th className="p-3 text-right">31 - 60 Days</th>
                  <th className="p-3 text-right">61 - 90 Days</th>
                  <th className="p-3 text-right">91 - 120 Days</th>
                  <th className="p-3 text-right">Over 120 Days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px] text-slate-700 font-mono">
                {loading ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="p-12 text-center font-sans text-xs text-slate-400 italic"
                    >
                      Calculating aged buckets...
                    </td>
                  </tr>
                ) : summaryData.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="p-12 text-center font-sans text-xs text-slate-400 italic"
                    >
                      No customer ageing balances found as at{" "}
                      {formatDate(asOfDate)}.
                    </td>
                  </tr>
                ) : (
                  <>
                    {summaryData.map((row) => (
                      <tr
                        key={row.vendor_id}
                        className="hover:bg-slate-50 transition-colors"
                      >
                        <td className="p-3 whitespace-nowrap font-sans font-semibold text-emerald-800">
                          {row.vendor_no}
                        </td>
                        <td className="p-3 font-sans font-medium text-slate-900">
                          {row.vendor_name}
                        </td>
                        <td className="p-3 text-center font-bold text-slate-600">
                          {row.currency_code}
                        </td>
                        <td className="p-3 text-right font-bold tabular-nums text-slate-900">
                          {formatCurrency(row.total_fcy)}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {formatCurrency(row.fcy_b0_30)}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {formatCurrency(row.fcy_b31_60)}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {formatCurrency(row.fcy_b61_90)}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {formatCurrency(row.fcy_b91_120)}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {formatCurrency(row.fcy_b_over_120)}
                        </td>
                      </tr>
                    ))}

                    {/* Summary Footer Section with Multi-Currencies */}
                    {summaryTotals && summaryTotals.lcy && (
                      <>
                        <tr className="bg-slate-100/80 font-bold border-t-2 border-slate-300">
                          <td colSpan={2} className="p-3"></td>
                          <td className="p-3 text-center font-sans">
                            Total (LCY)
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatCurrency(summaryTotals.lcy.total)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatCurrency(summaryTotals.lcy.b0_30)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatCurrency(summaryTotals.lcy.b31_60)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatCurrency(summaryTotals.lcy.b61_90)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatCurrency(summaryTotals.lcy.b91_120)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatCurrency(summaryTotals.lcy.b_over_120)}
                          </td>
                        </tr>

                        {summaryTotals.currencies.map((curr) => (
                          <tr
                            key={curr.currency_code}
                            className="bg-slate-50 font-bold border-t border-slate-200"
                          >
                            <td colSpan={2} className="p-3"></td>
                            <td className="p-3 text-center font-sans">
                              Total ({curr.currency_code})
                            </td>
                            <td className="p-3 text-right tabular-nums">
                              {formatCurrency(curr.total)}
                            </td>
                            <td className="p-3 text-right tabular-nums">
                              {formatCurrency(curr.b0_30 ?? 0)}
                            </td>
                            <td className="p-3 text-right tabular-nums">
                              {formatCurrency(curr.b31_60 ?? 0)}
                            </td>
                            <td className="p-3 text-right tabular-nums">
                              {formatCurrency(curr.b61_90 ?? 0)}
                            </td>
                            <td className="p-3 text-right tabular-nums">
                              {formatCurrency(curr.b91_120 ?? 0)}
                            </td>
                            <td className="p-3 text-right tabular-nums">
                              {formatCurrency(curr.b_over_120 ?? 0)}
                            </td>
                          </tr>
                        ))}
                      </>
                    )}
                  </>
                )}
              </tbody>
            </table>
          ) : (
            /* DETAILED TABLE PRESENTATION */
            <div className="p-4 space-y-6">
              {loading ? (
                <div className="p-12 text-center font-sans text-xs text-slate-400 italic">
                  Compiling detailed unapplied transactions...
                </div>
              ) : detailedData.length === 0 ? (
                <div className="p-12 text-center font-sans text-xs text-slate-400 italic">
                  No detailed ageing entries found.
                </div>
              ) : (
                <>
                  {detailedData.map((group) => (
                    <div key={group.vendor_id} className="space-y-2">
                      <h3 className="text-xs font-bold text-slate-800 font-sans">
                        {group.vendor_name} ({group.vendor_no})
                      </h3>
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-emerald-800 text-emerald-50 dark:bg-emerald-900 font-bold">
                          <tr>
                            <th className="p-2.5">Posting Date</th>
                            <th className="p-2.5">Document Type</th>
                            <th className="p-2.5">Document No</th>
                            <th className="p-2.5 text-center">Currency</th>
                            <th className="p-2.5 text-right">
                              Outstanding Amount
                            </th>
                            <th className="p-2.5 text-right">
                              Outstanding Amount (LCY)
                            </th>
                            <th className="p-2.5">Due Date</th>
                            <th className="p-2.5 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-[11px] font-mono text-slate-700">
                          {group.entries.map((entry) => (
                            <tr key={entry.id} className="hover:bg-slate-50">
                              <td className="p-2.5">
                                {formatDate(entry.posting_date)}
                              </td>
                              <td className="p-2.5 font-sans">
                                {entry.document_type
                                  .replace(/_/g, " ")
                                  .toLowerCase()
                                  .replace(/\b\w/g, (s) => s.toUpperCase())}
                              </td>
                              <td className="p-2.5 font-semibold text-emerald-800">
                                {entry.document_no || "—"}
                              </td>
                              <td className="p-2.5 text-center font-bold text-slate-600">
                                {entry.currency_code}
                              </td>
                              <td className="p-2.5 text-right tabular-nums">
                                {formatCurrency(entry.outstanding_fcy)}
                              </td>
                              <td className="p-2.5 text-right tabular-nums">
                                {formatCurrency(entry.outstanding_lcy)}
                              </td>
                              <td className="p-2.5">
                                {formatDate(entry.due_date) || "—"}
                              </td>
                              <td className="p-2.5 text-right font-bold tabular-nums">
                                {formatCurrency(entry.running_balance_fcy)}
                              </td>
                            </tr>
                          ))}
                          <tr className="bg-slate-50 font-bold border-t border-slate-300">
                            <td
                              colSpan={4}
                              className="p-2.5 text-right font-sans"
                            >
                              Total
                            </td>
                            <td className="p-2.5 text-right tabular-nums">
                              {formatCurrency(group.total_fcy)}
                            </td>
                            <td className="p-2.5 text-right tabular-nums">
                              {formatCurrency(group.total_lcy)}
                            </td>
                            <td colSpan={2}></td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  ))}
                  {/* Detailed Multi-Currency Summary Footer Section */}
                  {summaryTotals && (
                    <div className="pt-4 border-t border-slate-200 text-xs font-bold font-mono w-full max-w-sm space-y-1.5 justify-end">
                      {summaryTotals.total_lcy !== undefined && (
                        <div className="flex justify-between items-center px-2 py-1 bg-slate-100 rounded">
                          <span className="font-sans text-slate-800">
                            Total (LCY)
                          </span>
                          <span>{formatCurrency(summaryTotals.total_lcy)}</span>
                        </div>
                      )}
                      {summaryTotals.currencies.map((curr) => (
                        <div
                          key={curr.currency_code}
                          className="flex justify-between items-center px-2 py-1 bg-slate-50 rounded"
                        >
                          <span className="font-sans text-slate-800">
                            Total ({curr.currency_code})
                          </span>
                          <span>{formatCurrency(curr.total)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <CustomerLookupModal
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        multiple={true}
        // onSelect={() => {}}
        onSelect={(customer) => setSelectedCustomers([customer])}
        onSelectMultiple={(customers) => {
          setSelectedCustomers(customers);
          setSelectedCustomerIds(customers.map((s) => s.id));
        }}
      />
    </div>
  );
}
