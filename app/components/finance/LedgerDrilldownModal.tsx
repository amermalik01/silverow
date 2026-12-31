// app/components/finance/LedgerDrilldownModal.tsx
// Ledger Entries of one G/L account, in the same look as the "Accounting Entries" modals of the
// journals (PostedEntriesView): search, a filter box under every column header, sortable
// columns, totals of every filtered entry, paging and CSV export. Filtering, sorting and paging
// run on the server, so large ledgers stay quick.

"use client";

import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { Icon } from "@iconify/react";

import { useDebounce } from "@/lib/hooks/useDebounce";
import { formatPostingDate } from "@/app/components/finance/posted-entries/PostedEntriesView";

interface LedgerRow {
  id: string;
  posting_date: string;
  document_type: string | null;
  document_no: string | null;
  gl_no: string | null;
  name: string | null;
  source_no: string | null;
  currency_code: string | null;
  debit_lcy: number;
  credit_lcy: number;
  amount_lcy: number;
  debit_fcy: number;
  credit_fcy: number;
  amount_fcy: number;
  balancing_account_type: string | null;
  balancing_account_no: string | null;
  balancing_account_name: string | null;
  entry_no: string | null;
  posted_by: string | null;
}

interface ModalProps {
  accountId: string;
  accountName: string;
  accountCode: string;
  onClose: () => void;
}

type ColKey =
  | "posting_date"
  | "document_type"
  | "document_no"
  | "gl_no"
  | "name"
  | "currency_code"
  | "debit_lcy"
  | "credit_lcy"
  | "amount_lcy"
  | "amount_fcy"
  | "posted_by"
  | "entry_no";

type Col = { key: ColKey; label: string; align: "left" | "right" | "center"; width: string; placeholder: string; amount?: boolean };

// Same order as the journals' Accounting Entries, with the document columns a ledger needs
const COLUMNS: Col[] = [
  { key: "posting_date", label: "Posting Date", align: "left", width: "w-[104px]", placeholder: "dd/mm/yyyy" },
  { key: "document_type", label: "Document Type", align: "left", width: "w-[130px]", placeholder: "Type" },
  { key: "document_no", label: "Document No.", align: "left", width: "w-[120px]", placeholder: "No." },
  { key: "gl_no", label: "G/L Account No.", align: "left", width: "w-[96px]", placeholder: "G/L" },
  { key: "name", label: "Description", align: "left", width: "", placeholder: "Description" },
  { key: "currency_code", label: "Currency", align: "center", width: "w-[76px]", placeholder: "CCY" },
  { key: "debit_lcy", label: "Debit (LCY)", align: "right", width: "w-[112px]", placeholder: ">0", amount: true },
  { key: "credit_lcy", label: "Credit (LCY)", align: "right", width: "w-[112px]", placeholder: ">0", amount: true },
  { key: "amount_lcy", label: "Net (LCY)", align: "right", width: "w-[116px]", placeholder: "<0", amount: true },
  { key: "amount_fcy", label: "Net (FCY)", align: "right", width: "w-[120px]", placeholder: "Amount", amount: true },
  { key: "posted_by", label: "User", align: "left", width: "w-[110px]", placeholder: "User" },
  { key: "entry_no", label: "Entry No.", align: "left", width: "w-[84px]", placeholder: "No." },
];

const EMPTY_FILTERS = Object.fromEntries(COLUMNS.map((c) => [c.key, ""])) as Record<ColKey, string>;
const PAGE_SIZES = [25, 50, 100, 200];

const money = (n: number) => Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number) => (n < -0.004 ? `(${money(n)})` : money(n));
const alignCls = (a: Col["align"]) => (a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left");

export default function LedgerDrilldownModal({ accountId, accountName, accountCode, onClose }: ModalProps) {
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Record<ColKey, string>>(EMPTY_FILTERS);
  const [sort, setSort] = useState<{ key: ColKey | null; dir: "asc" | "desc" }>({ key: null, dir: "desc" });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1, debit: 0, credit: 0, net: 0 });
  const [retry, setRetry] = useState(0);

  const debouncedSearch = useDebounce(search, 300);
  const debouncedFilters = useDebounce(filters, 400);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (debouncedSearch.trim()) p.set("q", debouncedSearch.trim());
    for (const [k, v] of Object.entries(debouncedFilters)) if (v.trim()) p.set(k, v.trim());
    if (sort.key) {
      p.set("sort", sort.key);
      p.set("dir", sort.dir);
    }
    return p;
  }, [debouncedSearch, debouncedFilters, sort]);
  const queryKey = query.toString();

  // A new search, filter or sort starts on page 1
  const [lastQuery, setLastQuery] = useState(queryKey);
  if (lastQuery !== queryKey) {
    setLastQuery(queryKey);
    setPage(1);
  }

  // Loading while typing (before the debounce) and until the current request has answered
  const requestKey = `${queryKey}|${page}|${limit}|${retry}`;
  const [doneKey, setDoneKey] = useState("");
  const typing = search !== debouncedSearch || JSON.stringify(filters) !== JSON.stringify(debouncedFilters);
  const loading = typing || doneKey !== requestKey;

  useEffect(() => {
    let cancelled = false;
    const key = `${queryKey}|${page}|${limit}|${retry}`;
    const p = new URLSearchParams(queryKey);
    p.set("page", String(page));
    p.set("limit", String(limit));
    fetch(`/api/finance/accounts/${accountId}/ledger?${p}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "Failed to load the ledger entries.");
        if (cancelled) return;
        setRows(Array.isArray(json.data) ? json.data : []);
        setMeta({
          total: json.pagination?.total ?? 0,
          totalPages: json.pagination?.totalPages ?? 1,
          debit: json.totals?.debit ?? 0,
          credit: json.totals?.credit ?? 0,
          net: json.totals?.net ?? 0,
        });
        setError(null);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Failed to load the ledger entries."))
      .finally(() => !cancelled && setDoneKey(key));
    return () => {
      cancelled = true;
    };
  }, [accountId, queryKey, page, limit, retry]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activeFilters = Object.values(filters).filter((v) => v.trim()).length + (search.trim() ? 1 : 0);

  const toggleSort = (key: ColKey) => {
    setSort((s) => (s.key !== key ? { key, dir: COLUMNS.find((c) => c.key === key)?.amount ? "desc" : "asc" } : s.dir === "asc" ? { key, dir: "desc" } : { key: null, dir: "desc" }));
  };

  const setFilter = (key: ColKey, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
  };

  const clearAll = () => {
    setSearch("");
    setFilters(EMPTY_FILTERS);
    setSort({ key: null, dir: "desc" });
  };

  const goTo = (p: number) => {
    setPage(Math.min(Math.max(1, p), meta.totalPages));
  };

  const exportCsv = async () => {
    try {
      setExporting(true);
      const p = new URLSearchParams(queryKey);
      p.set("export", "csv");
      const res = await fetch(`/api/finance/accounts/${accountId}/ledger?${p}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Export failed");
      const list: LedgerRow[] = json.data ?? [];
      if (!list.length) return;
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? "" : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const head = ["Posting Date", "Document Type", "Document No.", "G/L Account No.", "Description", "Currency", "Debit (LCY)", "Credit (LCY)", "Net (LCY)", "Debit (FCY)", "Credit (FCY)", "Net (FCY)", "Source No.", "Balancing Party", "User", "Entry No."];
      const lines = list.map((r) =>
        [
          r.posting_date ? String(r.posting_date).slice(0, 10) : "",
          r.document_type,
          r.document_no,
          r.gl_no,
          r.name,
          r.currency_code,
          r.debit_lcy,
          r.credit_lcy,
          r.amount_lcy,
          r.debit_fcy,
          r.credit_fcy,
          r.amount_fcy,
          r.source_no,
          [r.balancing_account_no, r.balancing_account_name].filter(Boolean).join(" "),
          r.posted_by,
          r.entry_no,
        ]
          .map(esc)
          .join(","),
      );
      const blob = new Blob([`\uFEFF${[head.join(","), ...lines].join("\n")}`], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Ledger_${accountCode}_${format(new Date(), "yyyyMMdd_HHmmss")}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const from = meta.total ? (page - 1) * limit + 1 : 0;
  const to = Math.min(page * limit, meta.total);
  const leadCols = 6; // columns before Debit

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
        aria-labelledby="ledger-entries-title"
        className="flex h-[90vh] w-full max-w-[96vw] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-2xl xl:max-w-[1500px] dark:border-slate-800 dark:bg-[#11161D] dark:text-slate-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/90 px-5 py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:ring-emerald-900">
              <Icon icon="tabler:file-analytics" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Ledger Entries</p>
              <h2 id="ledger-entries-title" className="flex items-center gap-2 truncate text-base font-bold text-slate-900 dark:text-white">
                <span className="truncate">{accountName}</span>
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900">
                  {accountCode}
                </span>
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <Icon icon="tabler:x" className="h-5 w-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-5 py-2.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Icon icon="tabler:search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search document no., description, source, entry no.…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <Icon icon="tabler:loader-2" className="h-4 w-4 animate-spin" />
                Loading…
              </span>
            )}
            {activeFilters > 0 && (
              <button
                type="button"
                onClick={clearAll}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                <Icon icon="tabler:filter-off" className="h-3.5 w-3.5" />
                Clear filters ({activeFilters})
              </button>
            )}
            <button
              type="button"
              onClick={() => void exportCsv()}
              disabled={exporting || meta.total === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700 hover:border-emerald-400 hover:text-emerald-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Icon icon={exporting ? "tabler:loader-2" : "tabler:file-type-csv"} className={`h-4 w-4 ${exporting ? "animate-spin" : ""}`} />
              Export CSV
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[1320px] table-fixed border-collapse text-[12.5px]">
            <thead className="sticky top-0 z-10">
              <tr className="bg-emerald-800 text-xs font-semibold text-white dark:bg-emerald-900">
                {COLUMNS.map((c, i) => (
                  <th key={c.key} className={`${c.width} whitespace-nowrap px-2 py-2.5 font-semibold ${i === 0 ? "pl-4" : ""} ${i === COLUMNS.length - 1 ? "pr-4" : ""} ${alignCls(c.align)}`}>
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className={`inline-flex items-center gap-1 hover:text-emerald-100 ${c.align === "right" ? "flex-row-reverse" : ""}`}
                      title={`Sort by ${c.label}`}
                    >
                      {c.label}
                      <Icon
                        icon={sort.key === c.key ? (sort.dir === "asc" ? "tabler:sort-ascending" : "tabler:sort-descending") : "tabler:arrows-sort"}
                        className={`h-3.5 w-3.5 ${sort.key === c.key ? "text-white" : "text-emerald-300/70"}`}
                      />
                    </button>
                  </th>
                ))}
              </tr>
              <tr className="bg-emerald-50 dark:bg-emerald-950/40">
                {COLUMNS.map((c, i) => (
                  <th key={c.key} className={`px-1.5 py-1.5 ${i === 0 ? "pl-3" : ""} ${i === COLUMNS.length - 1 ? "pr-3" : ""}`}>
                    <div className="relative">
                      <input
                        type="text"
                        value={filters[c.key]}
                        onChange={(e) => setFilter(c.key, e.target.value)}
                        placeholder={c.placeholder}
                        aria-label={`Filter ${c.label}`}
                        title={c.amount ? "Amount: e.g. 100, >100, <=50" : `Filter ${c.label}`}
                        className={`h-7 w-full rounded-md border bg-white px-2 text-[11.5px] font-normal text-slate-800 outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 dark:bg-slate-950 dark:text-slate-100 ${
                          filters[c.key] ? "border-emerald-500" : "border-emerald-200 dark:border-emerald-900"
                        } ${alignCls(c.align)}`}
                      />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 text-slate-900 dark:divide-slate-800/70 dark:text-slate-100">
              {loading && rows.length === 0 ? (
                Array.from({ length: 10 }).map((_, i) => (
                  <tr key={`sk-${i}`} className="animate-pulse">
                    {COLUMNS.map((c) => (
                      <td key={c.key} className="px-2 py-2.5">
                        <div className="h-3 rounded bg-slate-200/80 dark:bg-slate-800" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : error ? (
                <tr>
                  <td colSpan={COLUMNS.length} className="py-14">
                    <div className="flex flex-col items-center gap-2 text-sm">
                      <Icon icon="tabler:alert-circle" className="h-7 w-7 text-rose-500" />
                      <p className="font-medium text-rose-600 dark:text-rose-400">{error}</p>
                      <button
                        type="button"
                        onClick={() => setRetry((n) => n + 1)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-800 px-3 text-xs font-semibold text-white hover:bg-emerald-900"
                      >
                        <Icon icon="tabler:refresh" className="h-3.5 w-3.5" />
                        Try again
                      </button>
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length} className="py-14">
                    <div className="flex flex-col items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                      <Icon icon="tabler:database-search" className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                      {activeFilters ? "No entries match your filters." : "No entries have been posted to this account yet."}
                      {activeFilters > 0 && (
                        <button type="button" onClick={clearAll} className="text-xs font-semibold text-emerald-700 hover:underline">
                          Clear filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((r, index) => {
                  const net = Number(r.amount_lcy) || 0;
                  const netFcy = Number(r.amount_fcy) || 0;
                  return (
                    <tr
                      key={r.id}
                      className={`transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${index % 2 === 1 ? "bg-slate-50/70 dark:bg-slate-900/40" : "bg-white dark:bg-transparent"} ${
                        loading ? "opacity-60" : ""
                      }`}
                    >
                      <td className="whitespace-nowrap px-2 py-2 pl-4">{formatPostingDate(r.posting_date)}</td>
                      <td className="truncate px-2 py-2 text-slate-700 dark:text-slate-300" title={r.document_type ?? ""}>
                        {r.document_type || "—"}
                      </td>
                      <td className="truncate px-2 py-2 font-semibold text-emerald-800 dark:text-emerald-300" title={r.document_no ?? ""}>
                        {r.document_no || "—"}
                      </td>
                      <td className="truncate px-2 py-2 font-semibold">{r.gl_no || "—"}</td>
                      <td
                        className="truncate px-2 py-2 text-slate-700 dark:text-slate-300"
                        title={[r.name, r.balancing_account_name ? `(${r.balancing_account_no ?? ""} ${r.balancing_account_name})` : ""].filter(Boolean).join(" ")}
                      >
                        {r.name || "—"}
                        {r.balancing_account_name && <span className="ml-1 text-[11px] text-slate-400">· {r.balancing_account_name}</span>}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">{r.currency_code || "GBP"}</span>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{Number(r.debit_lcy) > 0 ? money(Number(r.debit_lcy)) : "—"}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{Number(r.credit_lcy) > 0 ? money(Number(r.credit_lcy)) : "—"}</td>
                      <td className={`px-2 py-2 text-right font-semibold tabular-nums ${net < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>{signed(net)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        <span className={`block font-semibold ${netFcy < 0 ? "text-rose-600/80 dark:text-rose-400/80" : "text-slate-700 dark:text-slate-300"}`}>{signed(netFcy)}</span>
                        {(Number(r.debit_fcy) > 0 || Number(r.credit_fcy) > 0) && (
                          <span className="block text-[11px] text-slate-400">
                            {Number(r.debit_fcy) > 0 ? `Dr ${money(Number(r.debit_fcy))}` : `Cr ${money(Number(r.credit_fcy))}`}
                          </span>
                        )}
                      </td>
                      <td className="truncate px-2 py-2 text-slate-700 dark:text-slate-300" title={r.posted_by ?? ""}>
                        {r.posted_by || "—"}
                      </td>
                      <td className="truncate px-2 py-2 pr-4 tabular-nums text-slate-700 dark:text-slate-300">{r.entry_no || "—"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {!error && meta.total > 0 && (
              <tfoot className="sticky bottom-0">
                <tr className="border-t-2 border-emerald-200 bg-emerald-50 text-[13px] font-bold text-slate-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-white">
                  <td colSpan={leadCols} className="px-2 py-2.5 text-right">
                    {activeFilters ? `Totals (${meta.total.toLocaleString("en-GB")} filtered entries)` : `Totals (${meta.total.toLocaleString("en-GB")} entries)`}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{money(meta.debit)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{money(meta.credit)}</td>
                  <td className={`px-2 py-2.5 text-right tabular-nums ${meta.net < 0 ? "text-rose-700" : ""}`}>{signed(meta.net)}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Footer: paging + close */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 sm:flex-row">
          <div className="flex flex-wrap items-center gap-3">
            <span className="tabular-nums">
              {meta.total ? `${from.toLocaleString("en-GB")}–${to.toLocaleString("en-GB")} of ${meta.total.toLocaleString("en-GB")}` : "0 entries"}
            </span>
            <label className="flex items-center gap-1.5">
              Rows
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 rounded-md border border-slate-200 bg-white px-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <span className="flex items-center gap-1">
              {(
                [
                  ["tabler:chevrons-left", 1, "First page"],
                  ["tabler:chevron-left", page - 1, "Previous page"],
                  ["tabler:chevron-right", page + 1, "Next page"],
                  ["tabler:chevrons-right", meta.totalPages, "Last page"],
                ] as const
              ).map(([icon, target, label]) => (
                <button
                  key={label}
                  type="button"
                  aria-label={label}
                  title={label}
                  disabled={loading || target < 1 || target > meta.totalPages || target === page}
                  onClick={() => goTo(target)}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:border-emerald-400 hover:text-emerald-800 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
                >
                  <Icon icon={icon} className="h-4 w-4" />
                </button>
              ))}
              <span className="ml-1 tabular-nums">
                Page {page} of {meta.totalPages}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-emerald-400 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
