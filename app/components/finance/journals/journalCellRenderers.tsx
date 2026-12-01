// app/components/finance/journals/journalCellRenderers.tsx
import React from "react";
import Link from "next/link";

export interface JournalRecord {
  id: string;
  entry_no: string | number;
  posted_at?: string | null;
  entry_date: string;
  reference?: string | null;
  posted_by?: string | null;
  description?: string | null;
  is_posted: boolean;
}

// Optimized static string date formatting
const formatDate = (dateStr?: string | null): string => {
  if (!dateStr) return "—";
  return dateStr.length >= 10
    ? `${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}/${dateStr.slice(0, 4)}`
    : dateStr;
};

export function getJournalCellRenderers(slug: string, createPath: string) {
  const basePath = createPath.replace("/create", "");

  return {
    entry_no: (row: JournalRecord) => (
      <Link
        href={`${basePath}/${row.id}`}
        className="font-mono font-semibold text-emerald-700 hover:text-emerald-900 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
      >
        #{row.entry_no}
      </Link>
    ),

    posted_at: (row: JournalRecord) => (
      <span className="text-slate-600 dark:text-slate-400">
        {row.posted_at ? formatDate(row.posted_at) : "—"}
      </span>
    ),

    entry_date: (row: JournalRecord) => (
      <span className="text-slate-600 dark:text-slate-400">
        {formatDate(row.entry_date)}
      </span>
    ),

    posted_by: (row: JournalRecord) => (
      <span className="text-slate-600 dark:text-slate-400">
        {row.posted_by}
      </span>
    ),

    is_posted: (row: JournalRecord) => (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
          row.is_posted
            ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400 dark:ring-emerald-500/30"
            : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400 dark:ring-amber-500/30"
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${row.is_posted ? "bg-emerald-500" : "bg-amber-500"}`}
        />
        {row.is_posted ? "Posted" : "Draft"}
      </span>
    ),
  };
}



    // total_debit: (row: JournalRecord) => (
    //   <span className="font-mono text-right block font-semibold text-slate-700 dark:text-slate-200">
    //     {Number(row.total_debit).toLocaleString(undefined, {
    //       minimumFractionDigits: 2,
    //       maximumFractionDigits: 2,
    //     })}{" "}
    //     <span className="text-[10px] text-slate-400">{row.currency_code}</span>
    //   </span>
    // ),

    // total_credit: (row: JournalRecord) => (
    //   <span className="font-mono text-right block font-semibold text-slate-700 dark:text-slate-200">
    //     {Number(row.total_credit).toLocaleString(undefined, {
    //       minimumFractionDigits: 2,
    //       maximumFractionDigits: 2,
    //     })}{" "}
    //     <span className="text-[10px] text-slate-400">{row.currency_code}</span>
    //   </span>
    // ),