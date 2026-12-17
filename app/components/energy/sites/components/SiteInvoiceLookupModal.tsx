// app/components/energy/sites/components/SiteInvoiceLookupModal.tsx
// Pick a posted sales invoice (customer) or purchase invoice (supplier) for a site payment row.
// Same look as the shared lookup modals.

"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { Button } from "@/components/ui/button";
import { useDebounce } from "@/lib/hooks/useDebounce";

export type SiteInvoiceRecord = {
  id: string;
  source: string;
  invoice_no: string;
  party_doc_no: string;
  invoice_date: string;
  total: number;
  currency: string;
};

type Props = {
  open: boolean;
  side: "SALES" | "PURCHASE";
  partyId: string;
  partyLabel?: string;
  selectedId?: string | null;
  onClose: () => void;
  onSelect: (invoice: SiteInvoiceRecord) => void;
  onClear?: () => void;
};

const fmtDate = (v: string) => {
  if (!v) return "—";
  const d = new Date(`${v}T00:00:00`);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-GB");
};

const fmtMoney = (n: number, code: string) => {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: code || "GBP" }).format(n);
  } catch {
    return `${code} ${n.toFixed(2)}`;
  }
};

export default function SiteInvoiceLookupModal({
  open,
  side,
  partyId,
  partyLabel,
  selectedId,
  onClose,
  onSelect,
  onClear,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<SiteInvoiceRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 300);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });

  const title = side === "SALES" ? "Sales Invoice" : "Purchase Invoice";

  useEffect(() => {
    if (open) {
      setSearchTerm("");
      setPage(1);
    }
  }, [open]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const fetchRows = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({ side, partyId, page: String(page), limit: String(limit) });
      if (debouncedSearch) params.append("q", debouncedSearch);
      const res = await fetch(`/api/lookups/site-invoices?${params.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to load invoices");
      setRows(json.data || []);
      setPagination({ total: json.pagination?.total || 0, totalPages: json.pagination?.totalPages || 1 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load invoices");
    } finally {
      setLoading(false);
    }
  }, [side, partyId, page, limit, debouncedSearch]);

  useEffect(() => {
    if (open && partyId) void fetchRows();
  }, [open, partyId, fetchRows]);

  if (!open) return null;

  const pick = (row: SiteInvoiceRecord) => {
    onSelect(row);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-2xl dark:border-slate-800 dark:bg-[#11161D] dark:text-slate-100">
        {/* HEADER */}
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-5 py-3.5 text-white">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
              <Icon icon={side === "SALES" ? "tabler:file-invoice" : "tabler:receipt"} className="h-5 w-5 text-[#b8f5cf]" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-emerald-200/70">
                {side === "SALES" ? "Sales" : "Purchases"}
                {partyLabel ? ` · ${partyLabel}` : ""}
              </p>
              <h2 className="truncate text-base font-bold text-white">Select Posted {title}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-100 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Icon icon="tabler:x" className="text-xl" />
          </button>
        </div>

        {/* SEARCH */}
        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-5 py-2.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Icon icon="tabler:search" className="absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400" />
            <input
              type="text"
              autoFocus
              placeholder={side === "SALES" ? "Search invoice no. or customer order no..." : "Search invoice no. or supplier invoice no..."}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <Icon icon="tabler:x" className="text-sm" />
              </button>
            )}
          </div>
          {loading && (
            <span className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
              <Icon icon="tabler:loader-2" className="animate-spin text-base" />
              Searching...
            </span>
          )}
        </div>

        {/* TABLE */}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="sticky top-0 z-10 bg-emerald-800 text-emerald-50 dark:bg-emerald-900">
                <th className="p-2.5 text-left font-semibold">Invoice No.</th>
                <th className="p-2.5 text-left font-semibold">{side === "SALES" ? "Customer Order No." : "Supplier Invoice No."}</th>
                <th className="p-2.5 text-left font-semibold">Invoice Date</th>
                <th className="p-2.5 text-right font-semibold">Total (incl. VAT)</th>
                <th className="p-2.5 text-center font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {error && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-rose-600">
                    {error}
                  </td>
                </tr>
              )}
              {!error && !loading && rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-500">
                    No posted {title.toLowerCase()}s found for this {side === "SALES" ? "customer" : "supplier"}.
                  </td>
                </tr>
              )}
              {rows.map((row) => {
                const isSelected = selectedId === row.id;
                return (
                  <tr
                    key={`${row.source}-${row.id}`}
                    onDoubleClick={() => pick(row)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-emerald-50 shadow-[inset_3px_0_0_0_#059669] dark:bg-emerald-950/30"
                        : "hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20"
                    }`}
                  >
                    <td className="p-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                      <span className="inline-flex items-center gap-1.5">
                        {row.invoice_no || "—"}
                        {isSelected && (
                          <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-sans text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                            Linked
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400">{row.party_doc_no || "—"}</td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400">{fmtDate(row.invoice_date)}</td>
                    <td className="p-2.5 text-right font-mono text-slate-700 dark:text-slate-300">{fmtMoney(row.total, row.currency)}</td>
                    <td className="p-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                      <Button
                        type="button"
                        onClick={() => pick(row)}
                        className="h-7 rounded-lg bg-emerald-800 px-3 text-xs font-semibold text-white transition hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600"
                      >
                        Select
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* FOOTER */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 sm:flex-row">
          <div className="flex items-center gap-3">
            <span>
              Showing {rows.length > 0 ? (page - 1) * limit + 1 : 0} to {Math.min(page * limit, pagination.total)} of{" "}
              {pagination.total} invoices
            </span>
            {selectedId && onClear && (
              <button
                type="button"
                onClick={() => {
                  onClear();
                  onClose();
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:border-rose-900 dark:bg-slate-900 dark:text-rose-400"
              >
                <Icon icon="tabler:link-off" className="h-3.5 w-3.5" />
                Remove Link
              </button>
            )}
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span>Rows per page:</span>
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                className="w-12 rounded border border-slate-300 bg-white px-2 py-1 pr-4 text-xs focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
                disabled={page === 1 || loading}
                className="h-8 px-2"
              >
                <Icon icon="tabler:chevron-left" className="text-base" />
              </Button>
              <span className="px-2 font-medium">
                Page {page} of {pagination.totalPages || 1}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(p + 1, pagination.totalPages))}
                disabled={page >= pagination.totalPages || loading}
                className="h-8 px-2"
              >
                <Icon icon="tabler:chevron-right" className="text-base" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
