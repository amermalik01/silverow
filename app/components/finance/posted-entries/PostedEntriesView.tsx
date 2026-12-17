// app/components/finance/posted-entries/PostedEntriesView.tsx
//
// Shared look for every "Navigate → posted / accounting entries" modal, in the
// same theme as the ledger drill-down (LedgerDrilldownModal): green gradient
// header, summary tiles, search toolbar, emerald table header, posted-by
// footer. The modals only fetch data and hand rows to this view.

"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

export type PostedEntryRow = {
  key: string;
  postingDate?: string | null;
  entryNo?: string | number | null;
  documentType?: string | null;
  documentNo?: string | null;
  glNo?: string | null;
  name?: string | null;
  sourceNo?: string | null;
  currencyCode?: string | null;
  debitLcy: number;
  creditLcy: number;
  netLcy: number;
  debitFcy?: number;
  creditFcy?: number;
  netFcy?: number;
  user?: string | null;
};

type Props = {
  isOpen: boolean;
  onClose: () => void;
  /** e.g. "Sales Invoice", "Journal" */
  documentTitle: string;
  documentNo?: string | null;
  rows: PostedEntryRow[];
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  postedBy?: string | null;
  postedAt?: string | null;
  /** Show foreign-currency columns. */
  showFcy?: boolean;
};

const money = (n: number) =>
  n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The company's base currency code, read once from the currency setup and shared by every modal. */
let baseCodeCache: string | null = null;
let baseCodeRequest: Promise<string> | null = null;
function loadBaseCurrencyCode(): Promise<string> {
  if (baseCodeCache) return Promise.resolve(baseCodeCache);
  if (!baseCodeRequest) {
    baseCodeRequest = fetch("/api/parties/currencies")
      .then((res) => (res.ok ? res.json() : []))
      .then((list: { code?: string; is_base?: boolean }[]) => {
        const base = Array.isArray(list) ? list.find((c) => c.is_base)?.code : undefined;
        baseCodeCache = (base || "GBP").toUpperCase();
        return baseCodeCache;
      })
      .catch(() => {
        baseCodeRequest = null;
        return "GBP";
      });
  }
  return baseCodeRequest;
}

export function formatPostingDate(value?: string | null): string {
  if (!value) return "—";
  const v = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString("en-GB");
}

export default function PostedEntriesView({
  isOpen,
  onClose,
  documentTitle,
  documentNo,
  rows,
  loading,
  error,
  onRetry,
  postedBy,
  postedAt,
  showFcy = false,
}: Props) {
  const [search, setSearch] = useState("");
  const [baseCode, setBaseCode] = useState<string>(baseCodeCache || "GBP");

  // Entries in the base currency carry no code: show the company's base currency code for them.
  useEffect(() => {
    if (!isOpen || !showFcy) return;
    let alive = true;
    void loadBaseCurrencyCode().then((code) => {
      if (alive) setBaseCode(code);
    });
    return () => {
      alive = false;
    };
  }, [isOpen, showFcy]);

  // Close on Escape.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const q = search.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      q
        ? rows.filter((r) =>
            [
              r.entryNo,
              formatPostingDate(r.postingDate),
              r.documentType,
              r.documentNo,
              r.glNo,
              r.name,
              r.sourceNo,
              r.user,
              r.debitLcy,
              r.creditLcy,
              r.netLcy,
            ].some((v) => String(v ?? "").toLowerCase().includes(q)),
          )
        : rows,
    [rows, q],
  );

  const totals = useMemo(() => {
    const debit = rows.reduce((s, r) => s + (Number(r.debitLcy) || 0), 0);
    const credit = rows.reduce((s, r) => s + (Number(r.creditLcy) || 0), 0);
    return { debit, credit, diff: Math.round((debit - credit) * 100) / 100 };
  }, [rows]);

  if (!isOpen) return null;

  const balanced = Math.abs(totals.diff) < 0.005;

  const tiles = [
    {
      label: "Entries",
      value: rows.length.toLocaleString("en-GB"),
      icon: "tabler:list-details",
      tone: "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20",
      iconTone: "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300",
      valueTone: "text-emerald-800 dark:text-emerald-300",
    },
    {
      label: "Total Debit (LCY)",
      value: money(totals.debit),
      icon: "tabler:arrow-down-left",
      tone: "border-teal-200/80 bg-teal-50/40 dark:border-teal-900/60 dark:bg-teal-950/20",
      iconTone: "bg-teal-600/15 text-teal-700 dark:text-teal-300",
      valueTone: "text-teal-800 dark:text-teal-300",
    },
    {
      label: "Total Credit (LCY)",
      value: money(totals.credit),
      icon: "tabler:arrow-up-right",
      tone: "border-violet-200/80 bg-violet-50/40 dark:border-violet-900/60 dark:bg-violet-950/20",
      iconTone: "bg-violet-600/15 text-violet-700 dark:text-violet-300",
      valueTone: "text-violet-800 dark:text-violet-300",
    },
    {
      label: balanced ? "Balanced" : "Difference (LCY)",
      value: balanced ? "0.00" : money(totals.diff),
      icon: balanced ? "tabler:scale" : "tabler:scale-off",
      tone: balanced
        ? "border-sky-200/80 bg-sky-50/40 dark:border-sky-900/60 dark:bg-sky-950/20"
        : "border-rose-200/80 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20",
      iconTone: balanced
        ? "bg-sky-600/15 text-sky-700 dark:text-sky-300"
        : "bg-rose-600/15 text-rose-700 dark:text-rose-300",
      valueTone: balanced ? "text-sky-800 dark:text-sky-300" : "text-rose-700 dark:text-rose-400",
    },
  ];

  // Same table style as the General Journal form (emerald header), sized to fit without sideways scrolling.
  // G/L Account Name has no fixed width: it takes the space left over.
  const columns: { label: string; align: "left" | "right" | "center"; width: string }[] = [
    { label: "Posting Date", align: "left", width: "w-[92px]" },
    // { label: "Document No.", align: "left", width: "w-[122px]" },
    { label: "G/L Account No.", align: "left", width: "w-[104px]" },
    { label: "G/L Account Name", align: "left", width: "" },
    // { label: "Source No.", align: "left", width: "w-[96px]" },
    ...(showFcy ? [{ label: "Currency", align: "center" as const, width: "w-[68px]" }] : []),
    { label: "Debit (LCY)", align: "right", width: "w-[104px]" },
    { label: "Credit (LCY)", align: "right", width: "w-[104px]" },
    { label: "Net (LCY)", align: "right", width: "w-[108px]" },
    ...(showFcy ? [{ label: "Net (FCY)", align: "right" as const, width: "w-[112px]" }] : []),
    { label: "User", align: "left", width: "w-[104px]" },
    { label: "Entry No.", align: "left", width: "w-[76px]" },
  ];
  const leadCols = showFcy ? 5 : 4;
  const alignClass = (a: "left" | "right" | "center") =>
    a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left";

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
        aria-labelledby="posted-entries-title"
        className="flex max-h-[90vh] w-full max-w-[95vw] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-2xl xl:max-w-[1440px] dark:border-slate-800 dark:bg-[#11161D] dark:text-slate-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/90 px-5 py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:ring-emerald-900">
              <Icon icon="tabler:file-analytics" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Accounting Entries</p>
              <h2 id="posted-entries-title" className="flex items-center gap-2 truncate text-base font-bold text-slate-900 dark:text-white">
                <span className="truncate">{documentTitle}</span>
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900">
                  {documentNo || "Draft"}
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

        {/* Summary tiles */}
        {/* <div className="grid grid-cols-2 gap-3 border-b border-slate-200/90 px-5 py-3 dark:border-slate-800 lg:grid-cols-4">
          {tiles.map((t) => (
            <div key={t.label} className={`flex items-center gap-3 rounded-xl border px-3.5 py-2 ${t.tone}`}>
              <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${t.iconTone}`}>
                <Icon icon={t.icon} className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-[11px] text-black dark:text-slate-400">{t.label}</p>
                <p className={`truncate text-sm font-bold tabular-nums ${t.valueTone}`}>
                  {loading && rows.length === 0 ? "…" : t.value}
                </p>
              </div>
            </div>
          ))}
        </div> */}

        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-5 py-2.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Icon
              icon="tabler:search"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              placeholder="Search G/L no., account, document, source…"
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

          <div className="flex items-center gap-3 text-xs">
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <Icon icon="tabler:loader-2" className="h-4 w-4 animate-spin" />
                Loading…
              </span>
            )}
            {!loading && search && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                {filtered.length} of {rows.length}
              </span>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="min-h-[220px] flex-1 overflow-auto">
          <table className={`w-full ${showFcy ? "min-w-[1180px]" : "min-w-[1000px]"} table-fixed border-collapse text-[12.5px]`}>
            <thead className="sticky top-0 z-10">
              <tr className="bg-emerald-800 text-xs font-semibold text-white dark:bg-emerald-900">
                {columns.map((col, i) => (
                  <th
                    key={col.label}
                    className={`${col.width} whitespace-nowrap px-2 py-2.5 font-semibold ${i === 0 ? "pl-4" : ""} ${i === columns.length - 1 ? "pr-4" : ""} ${alignClass(col.align)}`}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 text-slate-900 dark:divide-slate-800/70 dark:text-slate-100">
              {loading && rows.length === 0 ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`sk-${i}`} className="animate-pulse">
                    {columns.map((col) => (
                      <td key={col.label} className="px-2 py-2.5">
                        <div className="h-3 rounded bg-slate-200/80 dark:bg-slate-800" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : error ? (
                <tr>
                  <td colSpan={columns.length} className="py-14">
                    <div className="flex flex-col items-center gap-2 text-sm">
                      <Icon icon="tabler:alert-circle" className="h-7 w-7 text-rose-500" />
                      <p className="font-medium text-rose-600 dark:text-rose-400">{error}</p>
                      {onRetry && (
                        <button
                          type="button"
                          onClick={onRetry}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-800 px-3 text-xs font-semibold text-white hover:bg-emerald-900"
                        >
                          <Icon icon="tabler:refresh" className="h-3.5 w-3.5" />
                          Try again
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="py-14">
                    <div className="flex flex-col items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                      <Icon icon="tabler:database-search" className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                      {search ? "No entries match your search." : "No posted entries found for this document."}
                      {search && (
                        <button
                          type="button"
                          onClick={() => setSearch("")}
                          className="text-xs font-semibold text-emerald-700 hover:underline"
                        >
                          Clear search
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((row, index) => {
                  const net = Number(row.netLcy || 0);
                  const netFcy = Number(row.netFcy || 0);
                  return (
                    <tr
                      key={row.key}
                      className={`transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${
                        // Even rows (2nd, 4th, ...) light gray like the list tables, odd rows white; hover unchanged.
                        index % 2 === 1 ? "bg-slate-50/70 dark:bg-slate-900/40" : "bg-white dark:bg-transparent"
                      }`}
                    >
                      <td className="whitespace-nowrap px-2 py-2 pl-4">{formatPostingDate(row.postingDate)}</td>
                      {/* <td className="truncate px-2 py-2 font-semibold text-emerald-800 dark:text-emerald-300" title={row.documentNo || documentNo || ""}>
                        {row.documentNo || documentNo || "—"}
                      </td> */}
                      <td className="truncate px-2 py-2 font-semibold">{row.glNo || "—"}</td>
                      <td className="truncate px-2 py-2 text-slate-700 dark:text-slate-300" title={row.name ?? ""}>
                        {row.name || "—"}
                      </td>
                      {/* <td className="truncate px-2 py-2 text-slate-700 dark:text-slate-300">{row.sourceNo || "—"}</td> */}

                      {showFcy && (
                        <td className="px-2 py-2 text-center">
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {row.currencyCode && row.currencyCode.toUpperCase() !== "LCY" ? row.currencyCode : baseCode}
                          </span>
                        </td>
                      )}

                      <td className="px-2 py-2 text-right tabular-nums">
                        {Number(row.debitLcy) > 0 ? money(Number(row.debitLcy)) : "—"}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {Number(row.creditLcy) > 0 ? money(Number(row.creditLcy)) : "—"}
                      </td>
                      <td
                        className={`px-2 py-2 text-right font-semibold tabular-nums ${
                          net >= 0 ? "text-slate-900 dark:text-slate-100" : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {net < 0 ? `(${money(Math.abs(net))})` : money(net)}
                      </td>

                      {showFcy && (
                        <td className="px-2 py-2 text-right tabular-nums">
                          <span
                            className={`block font-semibold ${
                              netFcy >= 0 ? "text-slate-700 dark:text-slate-300" : "text-rose-600/80 dark:text-rose-400/80"
                            }`}
                          >
                            {netFcy < 0 ? `(${money(Math.abs(netFcy))})` : money(netFcy)}
                          </span>
                          {(Number(row.debitFcy) > 0 || Number(row.creditFcy) > 0) && (
                            <span className="block text-[11px] text-slate-400">
                              {Number(row.debitFcy) > 0
                                ? `Dr ${money(Number(row.debitFcy))}`
                                : `Cr ${money(Number(row.creditFcy))}`}
                            </span>
                          )}
                        </td>
                      )}

                      <td className="truncate px-2 py-2 pr-4 text-slate-700 dark:text-slate-300" title={row.user ?? ""}>
                        {row.user || "—"}
                      </td>
                      
                      <td className="truncate px-2 py-2 tabular-nums text-slate-700 dark:text-slate-300">
                        {row.entryNo !== null && row.entryNo !== undefined && row.entryNo !== "" ? row.entryNo : "—"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {!loading && !error && filtered.length > 0 && (
              <tfoot className="sticky bottom-0">
                <tr className="border-t-2 border-emerald-200 bg-emerald-50 text-[13px] font-bold text-slate-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-white">
                  <td colSpan={leadCols} className="px-2 py-2.5 text-right">
                    {search ? "Totals (shown rows)" : "Totals"}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {money(filtered.reduce((s, r) => s + (Number(r.debitLcy) || 0), 0))}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {money(filtered.reduce((s, r) => s + (Number(r.creditLcy) || 0), 0))}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {money(filtered.reduce((s, r) => s + (Number(r.netLcy) || 0), 0))}
                  </td>
                  <td colSpan={showFcy ? 2 : 1} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Footer */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 sm:flex-row">
          <span className="inline-flex items-center gap-1.5">
            {postedBy && !loading ? (
              <>
                <Icon icon="tabler:circle-check" className="h-4 w-4 text-emerald-600" />
                Posted by <strong className="text-slate-900 dark:text-slate-100">{postedBy}</strong>
                {postedAt ? (
                  <>
                    {" "}
                    on <strong className="text-slate-900 dark:text-slate-100">{formatPostingDate(postedAt)}</strong>
                  </>
                ) : null}
              </>
            ) : (
              <span className="tabular-nums">
                {rows.length.toLocaleString("en-GB")} {rows.length === 1 ? "entry" : "entries"}
              </span>
            )}
          </span>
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
