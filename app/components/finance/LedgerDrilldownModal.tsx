// app/components/finance/LedgerDrilldownModal.tsx
"use client";

import { useEffect, useState, useCallback } from "react";
import { format, parseISO } from "date-fns";
import { Icon } from "@iconify/react";
import { useDebounce } from "@/lib/hooks/useDebounce";

interface LedgerRow {
  id: string;
  posting_date: string;
  document_type: string;
  document_no: string;
  gl_no: string;
  source_no: string;
  name: string;
  posting_group: string;
  currency_code: string;
  exchange_rate: string | number;
  debit_lcy: string | number;
  credit_lcy: string | number;
  amount_lcy: string | number;
  debit_fcy: string | number;
  credit_fcy: string | number;
  amount_fcy: string | number;
  balancing_account_type: string;
  balancing_account_no: string;
  balancing_account_name: string;
  entry_no: string;
  posted_by: string;
}

interface ModalProps {
  accountId: string;
  accountName: string;
  accountCode: string;
  onClose: () => void;
}

export default function LedgerDrilldownModal({
  accountId,
  accountName,
  accountCode,
  onClose,
}: ModalProps) {
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [data, setData] = useState<LedgerRow[]>([]);

  // Search & Debounce
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 300);

  // Pagination State
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });

  // Per-Column Filter State
  const [filters, setFilters] = useState<Record<string, string>>({
    posting_date: "",
    document_type: "",
    document_no: "",
    source_no: "",
    name: "",
    currency_code: "",
    balancing_account_type: "",
    balancing_account_no: "",
    balancing_account_name: "",
    entry_no: "",
    posted_by: "",
  });
  const debouncedFilters = useDebounce(filters, 400);

  const fetchLedger = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (debouncedSearch) params.append("q", debouncedSearch);
      params.append("page", page.toString());
      params.append("limit", limit.toString());

      Object.entries(debouncedFilters).forEach(([key, val]) => {
        if (val) params.append(key, val);
      });

      const res = await fetch(
        `/api/finance/accounts/${accountId}/ledger?${params.toString()}`,
      );
      if (!res.ok) throw new Error("Failed to load ledger records");

      const json = await res.json();
      setData(json.data || []);
      if (json.pagination) {
        setPagination({
          total: json.pagination.total || 0,
          totalPages: json.pagination.totalPages || 1,
        });
      }
    } catch (err) {
      console.error("Ledger Drilldown Fetch Error:", err);
    } finally {
      setLoading(false);
    }
  }, [accountId, debouncedSearch, page, limit, debouncedFilters]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, debouncedFilters]);

  useEffect(() => {
    fetchLedger();
  }, [fetchLedger]);

  const handleFilterChange = (col: string, val: string) => {
    setFilters((prev) => ({ ...prev, [col]: val }));
  };

  // Export Filtered CSV Directly via API
  const handleCSVExport = async () => {
    try {
      setExporting(true);
      const params = new URLSearchParams();
      params.append("export", "csv");
      if (debouncedSearch) params.append("q", debouncedSearch);
      Object.entries(filters).forEach(([key, val]) => {
        if (val) params.append(key, val);
      });

      const res = await fetch(
        `/api/finance/accounts/${accountId}/ledger?${params.toString()}`,
      );
      if (!res.ok) throw new Error("Export failed");

      const json = await res.json();
      const exportRows: LedgerRow[] = json.data || [];

      if (exportRows.length === 0) return;

      const headers = [
        "Posting Date",
        "Document Type",
        "Document No",
        "G/L No",
        "Source No",
        "Description",
        "Currency",
        "Exchange Rate",
        "Debit (LCY)",
        "Credit (LCY)",
        "Net LCY",
        "Debit (FCY)",
        "Credit (FCY)",
        "Net FCY",
        "Bal. Type",
        "Bal. No",
        "Bal. Name",
        "Entry No",
        "Posted By",
      ];

      const csvContent = [
        headers.join(","),
        ...exportRows.map((r) =>
          [
            `"${r.posting_date ? format(parseISO(r.posting_date), "yyyy-MM-dd") : ""}"`,
            `"${
              r.document_type
                .replace(/_/g, " ")
                .toLowerCase()
                .replace(/\b\w/g, (s) => s.toUpperCase()) || ""
            }"`,
            `"${r.document_no || ""}"`,
            `"${r.gl_no || ""}"`,
            `"${r.source_no || ""}"`,
            `"${(r.name || "").replace(/"/g, '""')}"`,
            `"${r.currency_code || "GBP"}"`,
            r.exchange_rate || 1,
            r.debit_lcy || 0,
            r.credit_lcy || 0,
            r.amount_lcy || 0,
            r.debit_fcy || 0,
            r.credit_fcy || 0,
            r.amount_fcy || 0,
            `"${r.balancing_account_type || ""}"`,
            `"${r.balancing_account_no || ""}"`,
            `"${(r.balancing_account_name || "").replace(/"/g, '""')}"`,
            `"${r.entry_no || ""}"`,
            `"${r.posted_by || ""}"`,
          ].join(","),
        ),
      ].join("\n");

      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `Ledger_${accountCode}_${format(new Date(), "yyyyMMdd_HHmmss")}.csv`,
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error(err);
    } finally {
      setExporting(false);
    }
  };

  // Page Calculated Totals
  const pageDebitLCY = data.reduce((s, r) => s + Number(r.debit_lcy || 0), 0);
  const pageCreditLCY = data.reduce((s, r) => s + Number(r.credit_lcy || 0), 0);
  const pageBalanceLCY = pageDebitLCY - pageCreditLCY;

  const activeFilterCount = Object.values(filters).filter(Boolean).length;
  const clearAllFilters = () => {
    setSearchTerm("");
    setFilters((prev) =>
      Object.fromEntries(Object.keys(prev).map((k) => [k, ""])),
    );
  };

  /* Close on Esc, lock page scroll while open. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const fromRow = data.length > 0 ? (page - 1) * limit + 1 : 0;
  const toRow = Math.min(page * limit, pagination.total);
  const totalPages = Math.max(1, pagination.totalPages || 1);

  const money = (value: number) =>
    value.toLocaleString("en-GB", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const prettyDocType = (value: string) =>
    (value || "")
      .replace(/_/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (s) => s.toUpperCase());

  /* Compact column layout: related fields are stacked in one column so the
     table fits the modal width without a horizontal scroll. Each column can
     carry several per-field filters. */
  const COLUMNS: {
    label: string;
    sub?: string;
    filters: { key: string; placeholder: string }[];
    align?: "left" | "right" | "center";
    width: string;
  }[] = [
    {
      label: "Date",
      sub: "Entry No.",
      filters: [
        { key: "posting_date", placeholder: "Date…" },
        { key: "entry_no", placeholder: "Entry…" },
      ],
      width: "w-[9%]",
    },
    {
      label: "Document",
      sub: "Type",
      filters: [
        { key: "document_no", placeholder: "Doc no…" },
        { key: "document_type", placeholder: "Type…" },
      ],
      width: "w-[11%]",
    },
    {
      label: "Description",
      sub: "Source No.",
      filters: [
        { key: "name", placeholder: "Description…" },
        { key: "source_no", placeholder: "Source…" },
      ],
      width: "w-[18%]",
    },
    {
      label: "CCY",
      filters: [{ key: "currency_code", placeholder: "CCY" }],
      align: "center",
      width: "w-[5%]",
    },
    { label: "Debit", sub: "LCY", filters: [], align: "right", width: "w-[9%]" },
    { label: "Credit", sub: "LCY", filters: [], align: "right", width: "w-[9%]" },
    { label: "Net", sub: "LCY", filters: [], align: "right", width: "w-[9%]" },
    { label: "Net FCY", sub: "Dr / Cr", filters: [], align: "right", width: "w-[9%]" },
    {
      label: "Balancing Account",
      sub: "Type · No.",
      filters: [
        { key: "balancing_account_name", placeholder: "Name…" },
        { key: "balancing_account_no", placeholder: "No.…" },
        { key: "balancing_account_type", placeholder: "Type…" },
      ],
      width: "w-[13%]",
    },
    {
      label: "Posted By",
      filters: [{ key: "posted_by", placeholder: "User…" }],
      width: "w-[8%]",
    },
  ];

  const setStackedFilter = (key: string, value: string) =>
    handleFilterChange(key, value);
  const stackedFilterValue = (key: string) => filters[key] ?? "";

  const alignClass = (align?: "left" | "right" | "center") =>
    align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left";

  const kpis = [
    {
      label: "Entries",
      value: pagination.total.toLocaleString("en-GB"),
      icon: "tabler:list-details",
      tone: "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20",
      iconTone: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-300",
      valueTone: "text-black dark:text-slate-100",
    },
    {
      label: "Debit (page, LCY)",
      value: money(pageDebitLCY),
      icon: "tabler:arrow-down-left",
      tone: "border-teal-200/80 bg-teal-50/40 dark:border-teal-900/60 dark:bg-teal-950/20",
      iconTone: "bg-teal-600/15 text-teal-700 dark:text-teal-300",
      valueTone: "text-teal-800 dark:text-teal-300",
    },
    {
      label: "Credit (page, LCY)",
      value: money(pageCreditLCY),
      icon: "tabler:arrow-up-right",
      tone: "border-violet-200/80 bg-violet-50/40 dark:border-violet-900/60 dark:bg-violet-950/20",
      iconTone: "bg-violet-600/15 text-violet-700 dark:text-violet-300",
      valueTone: "text-violet-800 dark:text-violet-300",
    },
    {
      label: "Balance (page, LCY)",
      value: money(pageBalanceLCY),
      icon: "tabler:scale",
      tone:
        pageBalanceLCY >= 0
          ? "border-sky-200/80 bg-sky-50/40 dark:border-sky-900/60 dark:bg-sky-950/20"
          : "border-rose-200/80 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20",
      iconTone:
        pageBalanceLCY >= 0
          ? "bg-sky-600/15 text-sky-700 dark:text-sky-300"
          : "bg-rose-600/15 text-rose-700 dark:text-rose-300",
      valueTone:
        pageBalanceLCY >= 0
          ? "text-sky-800 dark:text-sky-300"
          : "text-rose-700 dark:text-rose-400",
    },
  ];

  const pagerButton =
    "flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-emerald-500 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-200 disabled:hover:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ledger-drilldown-title"
        className="flex h-[90vh] w-full max-w-[95vw] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-2xl dark:border-slate-800 dark:bg-[#11161D] dark:text-slate-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
              <Icon icon="tabler:report-search" className="h-5 w-5 text-[#b8f5cf]" />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-200/70">
                Ledger Entries
              </p>
              <h2
                id="ledger-drilldown-title"
                className="flex items-center gap-2 truncate text-base font-bold text-white"
              >
                <span className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-sm text-[#b8f5cf] ring-1 ring-white/15">
                  {accountCode}
                </span>
                <span className="truncate">{accountName}</span>
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCSVExport}
              disabled={exporting || pagination.total === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-semibold text-white ring-1 ring-white/20 transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Icon
                icon={exporting ? "tabler:loader-2" : "tabler:file-spreadsheet"}
                className={`h-4 w-4 ${exporting ? "animate-spin" : ""}`}
              />
              Export CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close"
              aria-label="Close"
              className="rounded-lg p-1.5 text-emerald-100 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Icon icon="tabler:x" className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Summary tiles */}
        <div className="grid grid-cols-2 gap-3 border-b border-slate-200/90 px-5 py-3 dark:border-slate-800 lg:grid-cols-4">
          {kpis.map((kpi) => (
            <div
              key={kpi.label}
              className={`flex items-center gap-3 rounded-xl border px-3.5 py-2 ${kpi.tone}`}
            >
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${kpi.iconTone}`}
              >
                <Icon icon={kpi.icon} className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-[11px] text-black dark:text-slate-400">
                  {kpi.label}
                </p>
                <p className={`truncate text-sm font-bold tabular-nums ${kpi.valueTone}`}>
                  {kpi.value}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-5 py-2.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Icon
              icon="tabler:search"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              placeholder="Search document no., reference, description…"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                title="Clear search"
              >
                <Icon icon="tabler:x" className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs">
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <Icon icon="tabler:loader-2" className="h-4 w-4 animate-spin" />
                Loading…
              </span>
            )}
            {(activeFilterCount > 0 || searchTerm) && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 py-1 pl-2.5 pr-2 font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                <Icon icon="tabler:filter-off" className="h-3.5 w-3.5" />
                Clear {activeFilterCount + (searchTerm ? 1 : 0)} filter
                {activeFilterCount + (searchTerm ? 1 : 0) === 1 ? "" : "s"}
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[1080px] table-fixed border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-emerald-800 text-emerald-50 dark:bg-emerald-900">
                {COLUMNS.map((col) => (
                  <th
                    key={col.label}
                    className={`${col.width} border-r border-emerald-700/60 px-2.5 py-2 font-semibold last:border-r-0 ${alignClass(col.align)}`}
                  >
                    <span className="block text-[11px] tracking-wide">{col.label}</span>
                    {col.sub && (
                      <span className="block text-[10px] font-normal text-emerald-200/80">
                        {col.sub}
                      </span>
                    )}
                  </th>
                ))}
              </tr>

              {/* Per-field filters (stacked inside each column) */}
              <tr className="border-b border-emerald-200/70 bg-emerald-50 align-top dark:border-emerald-900/60 dark:bg-emerald-950">
                {COLUMNS.map((col) => (
                  <td key={`f-${col.label}`} className="space-y-1 px-1.5 py-1.5">
                    {col.filters.map((f) => {
                      const value = stackedFilterValue(f.key);
                      return (
                        <div key={f.key} className="relative">
                          <input
                            type="text"
                            placeholder={f.placeholder}
                            value={value}
                            onChange={(e) => setStackedFilter(f.key, e.target.value)}
                            className={`h-6 w-full rounded-md border bg-white px-1.5 text-[11px] text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30 dark:bg-slate-950 dark:text-slate-100 ${
                              value
                                ? "border-emerald-500 pr-5"
                                : "border-slate-200 dark:border-slate-700"
                            }`}
                          />
                          {value && (
                            <button
                              type="button"
                              onClick={() => setStackedFilter(f.key, "")}
                              className="absolute right-0.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                              title="Clear filter"
                            >
                              <Icon icon="tabler:x" className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </td>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 font-mono text-[11px] dark:divide-slate-800/70">
              {loading && data.length === 0 ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={`sk-${i}`} className="animate-pulse">
                    {COLUMNS.map((col) => (
                      <td key={col.label} className="px-3 py-3">
                        <div className="h-3 rounded bg-slate-200/80 dark:bg-slate-800" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : data.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length} className="py-16">
                    <div className="sticky left-0 flex w-[min(90vw,100%)] flex-col items-center gap-2 font-sans text-sm text-slate-500 dark:text-slate-400">
                      <Icon
                        icon="tabler:database-search"
                        className="h-8 w-8 text-slate-300 dark:text-slate-600"
                      />
                      No ledger entries match your search or filters.
                    </div>
                  </td>
                </tr>
              ) : (
                data.map((row, index) => {
                  const net = Number(row.amount_lcy || 0);
                  const netFcy = Number(row.amount_fcy || 0);
                  return (
                    <tr
                      key={row.id}
                      className={`transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${
                        index % 2 === 1 ? "bg-slate-50/50 dark:bg-slate-900/30" : ""
                      } ${loading ? "opacity-60" : ""}`}
                    >
                      {/* Date / entry */}
                      <td className="px-2.5 py-2 align-top">
                        <span className="block whitespace-nowrap text-slate-800 dark:text-slate-200">
                          {row.posting_date
                            ? format(parseISO(row.posting_date), "dd/MM/yyyy")
                            : "—"}
                        </span>
                        {row.entry_no && (
                          <span className="block truncate text-[10px] text-slate-400">
                            #{row.entry_no}
                          </span>
                        )}
                      </td>

                      {/* Document */}
                      <td className="px-2.5 py-2 align-top">
                        <span className="block break-all font-semibold text-emerald-800 dark:text-emerald-300">
                          {row.document_no || "—"}
                        </span>
                        {row.document_type && (
                          <span className="mt-0.5 inline-flex max-w-full truncate rounded border border-slate-200 bg-slate-50 px-1 py-px font-sans text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {prettyDocType(row.document_type)}
                          </span>
                        )}
                      </td>

                      {/* Description (wraps up to 3 lines) */}
                      <td className="px-2.5 py-2 align-top font-sans">
                        <span
                          className="line-clamp-3 break-words leading-snug text-slate-800 dark:text-slate-200"
                          title={row.name}
                        >
                          {row.name || "—"}
                        </span>
                        {row.source_no && (
                          <span className="mt-0.5 block truncate font-mono text-[10px] text-slate-400">
                            {row.source_no}
                          </span>
                        )}
                      </td>

                      <td className="px-2.5 py-2 text-center align-top">
                        <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {row.currency_code || "GBP"}
                        </span>
                      </td>

                      {/* LCY */}
                      <td className="px-2.5 py-2 text-right align-top tabular-nums text-teal-700 dark:text-teal-400">
                        {Number(row.debit_lcy) > 0 ? money(Number(row.debit_lcy)) : "—"}
                      </td>
                      <td className="px-2.5 py-2 text-right align-top tabular-nums text-violet-700 dark:text-violet-400">
                        {Number(row.credit_lcy) > 0 ? money(Number(row.credit_lcy)) : "—"}
                      </td>
                      <td
                        className={`px-2.5 py-2 text-right align-top font-semibold tabular-nums ${
                          net >= 0 ? "text-slate-900 dark:text-slate-100" : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {money(net)}
                      </td>

                      {/* FCY: net, with debit / credit underneath */}
                      <td className="px-2.5 py-2 text-right align-top tabular-nums">
                        <span
                          className={`block font-semibold ${
                            netFcy >= 0 ? "text-slate-700 dark:text-slate-300" : "text-rose-600/80 dark:text-rose-400/80"
                          }`}
                        >
                          {money(netFcy)}
                        </span>
                        {(Number(row.debit_fcy) > 0 || Number(row.credit_fcy) > 0) && (
                          <span className="block text-[10px] text-slate-400">
                            {Number(row.debit_fcy) > 0
                              ? `Dr ${money(Number(row.debit_fcy))}`
                              : `Cr ${money(Number(row.credit_fcy))}`}
                          </span>
                        )}
                      </td>

                      {/* Balancing account */}
                      <td className="px-2.5 py-2 align-top font-sans">
                        <span
                          className="line-clamp-2 break-words leading-snug text-slate-800 dark:text-slate-200"
                          title={row.balancing_account_name}
                        >
                          {row.balancing_account_name || "—"}
                        </span>
                        {(row.balancing_account_type || row.balancing_account_no) && (
                          <span className="mt-0.5 block truncate text-[10px] capitalize text-slate-400">
                            {[row.balancing_account_type, row.balancing_account_no]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        )}
                      </td>

                      <td
                        className="px-2.5 py-2 align-top font-sans break-words text-slate-700 dark:text-slate-300"
                        title={row.posted_by}
                      >
                        <span className="line-clamp-2">{row.posted_by || "—"}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer: paging */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 sm:flex-row">
          <span className="tabular-nums">
            Showing <strong className="text-slate-900 dark:text-slate-100">{fromRow}</strong>–
            <strong className="text-slate-900 dark:text-slate-100">{toRow}</strong> of{" "}
            <strong className="text-slate-900 dark:text-slate-100">
              {pagination.total.toLocaleString("en-GB")}
            </strong>{" "}
            entries
          </span>

          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2">
              Rows
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2 pr-4 text-xs outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900"
              >
                {[10, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage(1)}
                disabled={page === 1 || loading}
                className={pagerButton}
                title="First page"
              >
                <Icon icon="tabler:chevrons-left" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPage((prev) => Math.max(prev - 1, 1))}
                disabled={page === 1 || loading}
                className={pagerButton}
                title="Previous page"
              >
                <Icon icon="tabler:chevron-left" className="h-4 w-4" />
              </button>
              <span className="px-2 font-medium tabular-nums">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((prev) => Math.min(prev + 1, totalPages))}
                disabled={page >= totalPages || loading}
                className={pagerButton}
                title="Next page"
              >
                <Icon icon="tabler:chevron-right" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPage(totalPages)}
                disabled={page >= totalPages || loading}
                className={pagerButton}
                title="Last page"
              >
                <Icon icon="tabler:chevrons-right" className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* "use client";

import { useEffect, useState } from "react";
import { useLoader } from "@/app/context/LoaderContext";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";

interface LedgerRow {
  id: string;
  posting_date: string;
  document_type: string;
  document_no: string;
  gl_no: string;
  source_no: string;
  name: string;
  posting_group: string;
  debit: string | number;
  credit: string | number;
  amount: string | number;
  balancing_account_type: string;
  balancing_account_no: string;
  balancing_account_name: string;
  posted_by: string;
}

interface ModalProps {
  accountId: string;
  accountName: string;
  accountCode: string;
  onClose: () => void;
}

export default function LedgerDrilldownModal({
  accountId,
  accountName,
  accountCode,
  onClose,
}: ModalProps) {
  const [data, setData] = useState<LedgerRow[]>([]);
  const { show, hide } = useLoader();

  const [filters, setFilters] = useState<Record<string, string>>({
    posting_date: "",
    document_type: "",
    document_no: "",
    gl_no: "",
    source_no: "",
    name: "",
    posting_group: "",
    debit: "",
    credit: "",
    amount: "",
    balancing_account_type: "",
    balancing_account_no: "",
    balancing_account_name: "",
    posted_by: "",
  });

  useEffect(() => {
    async function fetchLedger() {
      try {
        show("Fetching Account Details...");
        const res = await fetch(`/api/finance/accounts/${accountId}/ledger`);
        if (res.ok) {
          const rows = await res.json();
          setData(rows);
        }
      } catch (err) {
        console.error(err);
      } finally {
        hide();
      }
    }
    fetchLedger();
  }, [accountId]);

  const handleFilterChange = (column: string, value: string) => {
    setFilters((prev) => ({ ...prev, [column]: value.toLowerCase() }));
  };

  const filteredData = data.filter((row) => {
    return Object.entries(filters).every(([key, value]) => {
      if (!value) return true;
      const rowValue = String(row[key as keyof LedgerRow] || "").toLowerCase();
      return rowValue.includes(value);
    });
  });

  // Structural aggregates matching legacy balances footer
  const totalDebit = filteredData.reduce(
    (sum, row) => sum + Number(row.debit || 0),
    0,
  );
  const totalCredit = filteredData.reduce(
    (sum, row) => sum + Number(row.credit || 0),
    0,
  );
  const balanceAmount = totalDebit - totalCredit;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex justify-center items-center p-4">
      <div className="bg-white dark:bg-slate-900 w-full max-w-[95vw] h-[85vh] rounded-xl shadow-2xl flex flex-col overflow-hidden border border-slate-200 dark:border-slate-800">

        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50">
          <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">
            {accountCode} - {accountName}
          </h3>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-sans text-lg"
          >
            ✕
          </button>
        </div>


        <div className="flex-1 overflow-auto p-4">
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left table-fixed border-collapse text-[11px] min-w-[1400px]">
                <thead>
                  <tr className="bg-emerald-800 text-white font-bold tracking-wide border-b border-emerald-700">
                    <th className="p-2 border-r border-emerald-700">
                      Posting Date
                    </th>
                    <th className="p-2 border-r border-emerald-700">
                      Document Type
                    </th>
                    <th className="p-2 border-r border-emerald-700">
                      Document No.
                    </th>
                    <th className="p-2 border-r border-emerald-700">G/L No.</th>
                    <th className="p-2 border-r border-emerald-700">
                      Source No.
                    </th>
                    <th className="p-2 border-r border-emerald-700">Name</th>
                    <th className="p-2 border-r border-emerald-700">
                      Posting Group
                    </th>
                    <th className="p-2 border-r border-emerald-700 text-right">
                      Debit
                    </th>
                    <th className="p-2 border-r border-emerald-700 text-right">
                      Credit
                    </th>
                    <th className="p-2 border-r border-emerald-700 text-right">
                      Amount
                    </th>
                    <th className="p-2 border-r border-emerald-700">
                      Balancing Type
                    </th>
                    <th className="p-2 border-r border-emerald-700">
                      Balancing No.
                    </th>
                    <th className="p-2 border-r border-emerald-700">
                      Balancing Name
                    </th>
                    <th className="p-2">Posted By</th>
                  </tr>
                  <tr className="bg-emerald-900 border-b border-emerald-800">
                    {Object.keys(filters).map((col) => (
                      <td key={col} className="p-1 border-r border-emerald-800">
                        <input
                          type="text"
                          placeholder="Filter..."
                          onChange={(e) =>
                            handleFilterChange(col, e.target.value)
                          }
                          className="w-full bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded px-1.5 py-0.5 text-[10px] focus:outline-none"
                        />
                      </td>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                  {filteredData.length === 0 ? (
                    <tr>
                      <td
                        colSpan={14}
                        className="p-6 text-center text-slate-400 italic"
                      >
                        No historical records matching criteria found.
                      </td>
                    </tr>
                  ) : (
                    filteredData.map((row) => (
                      <tr
                        key={row.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 font-mono"
                      >
                        <td className="p-2 border-r dark:border-slate-800 whitespace-nowrap">
                          {format(row.posting_date, "dd/MM/yyyy")}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800">
                          {row.document_type.replace(/_/g, " ")
                                .toLowerCase()
                                .replace(/\b\w/g, (s) => s.toUpperCase())}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800 font-medium text-slate-900 dark:text-slate-100">
                          {row.document_no}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800">
                          {row.gl_no}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800">
                          {row.source_no || "-"}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800 truncate max-w-[200px]">
                          {row.name || "-"}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800">
                          {row.posting_group || "-"}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800 text-right text-blue-600 dark:text-blue-400">
                          {Number(row.debit) > 0
                            ? Number(row.debit).toLocaleString("en-US", {
                                minimumFractionDigits: 2,
                              })
                            : "-"}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800 text-right text-red-600 dark:text-red-400">
                          {Number(row.credit) > 0
                            ? Number(row.credit).toLocaleString("en-US", {
                                minimumFractionDigits: 2,
                              })
                            : "-"}
                        </td>
                        <td
                          className={`p-2 border-r dark:border-slate-800 text-right font-semibold ${Number(row.amount) >= 0 ? "text-slate-800 dark:text-slate-200" : "text-red-500"}`}
                        >
                          {Number(row.amount).toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                          })}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800">
                          {row.balancing_account_type || "-"}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800">
                          {row.balancing_account_no || "-"}
                        </td>
                        <td className="p-2 border-r dark:border-slate-800 text-slate-600 dark:text-slate-400">
                          {row.balancing_account_name || "-"}
                        </td>
                        <td className="p-2 whitespace-nowrap">
                          {row.posted_by}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

      
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex justify-between items-center flex-wrap gap-2 text-xs font-mono">
          <div className="font-semibold text-slate-700 dark:text-slate-300">
            Showing {filteredData.length} of {data.length} Records
          </div>
          <div className="flex gap-6 text-slate-900 dark:text-slate-100 font-bold">
            <div>
              Debit Total:{" "}
              <span className="text-blue-600">
                {totalDebit.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                })}
              </span>
            </div>
            <div>
              Credit Total:{" "}
              <span className="text-red-600">
                {totalCredit.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                })}
              </span>
            </div>
            <div className="border-l pl-6 border-slate-300 dark:border-slate-700">
              Balance:{" "}
              <span
                className={
                  balanceAmount >= 0 ? "text-emerald-600" : "text-red-500"
                }
              >
                {balanceAmount.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                })}{" "}
                (FCY)
              </span>
            </div>
          </div>
          <Button
            onClick={onClose}
            variant="cancel"
           >
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
} */
