// app/components/support/tickets/TicketTable.tsx

"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import { Hint } from "@/components/ui/hint";
import type { SupportTicketPage } from "@/types/support/ticket";

import TicketActionsMenu from "./TicketActionsMenu";
import { PRIORITY_BADGE, STATUS_BADGE, TYPE_BADGE, formatTicketDate } from "./ticketUi";
import type { QuickChange, QuickChangeTarget } from "./useTicketQuickChange";

const COLUMNS = ["Ticket No.", "Subject", "Customer", "Product / Serial", "Type", "Priority", "Status", "Created", "Assigned", ""];

/** Page numbers with gaps: 1 2 3 … 26, or 1 … 9 10 11 … 26. */
function pageItems(page: number, last: number): (number | "gap")[] {
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);

  const around = new Set([1, last, page - 1, page, page + 1]);
  if (page <= 3) [2, 3].forEach((n) => around.add(n));
  if (page >= last - 2) [last - 1, last - 2].forEach((n) => around.add(n));

  const sorted = [...around].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
  const items: (number | "gap")[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) items.push("gap");
    items.push(n);
  });
  return items;
}

const pageButton =
  "flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";

export default function TicketTable({
  data,
  loading,
  error,
  onPageChange,
  emptyAction,
  highlightNo,
  slug,
  canEdit,
  onQuickChange,
}: {
  data: SupportTicketPage | undefined;
  loading: boolean;
  error: string | null;
  onPageChange: (page: number) => void;
  emptyAction: ReactNode;
  /** A ticket just created, shown tinted like the design's new-ticket row. */
  highlightNo: string | null;
  slug: string;
  canEdit: boolean;
  onQuickChange: (ticket: QuickChangeTarget, to: QuickChange) => void;
}) {
  const rows = data?.rows ?? [];
  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const from = data && data.total ? (data.page - 1) * data.pageSize + 1 : 0;
  const to = data ? Math.min(data.page * data.pageSize, data.total) : 0;

  return (
    <div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full min-w-[1080px] text-left text-sm">
          <thead className="bg-slate-50 text-xs font-bold text-slate-700 dark:bg-slate-900 dark:text-slate-300">
            <tr>
              {COLUMNS.map((c) => (
                <th
                  key={c}
                  className={`whitespace-nowrap px-4 py-3 ${c ? "" : "sticky right-0 bg-slate-50 dark:bg-slate-900"}`}
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={`divide-y divide-slate-100 dark:divide-slate-800 ${loading && data ? "opacity-60" : ""}`}>
            {!data && loading &&
              Array.from({ length: 5 }, (_, i) => (
                <tr key={i}>
                  <td colSpan={COLUMNS.length} className="px-4 py-3">
                    <div className="h-6 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  </td>
                </tr>
              ))}

            {error && !loading && (
              <tr>
                <td colSpan={COLUMNS.length} className="px-4 py-10 text-center text-sm text-rose-600">
                  {error}
                </td>
              </tr>
            )}

            {data && !error && rows.length === 0 && (
              <tr>
                <td colSpan={COLUMNS.length} className="px-4 py-12 text-center">
                  <Icon icon="solar:ticket-linear" className="mx-auto text-4xl text-slate-300" />
                  <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">No tickets found</p>
                  <p className="mt-0.5 text-xs text-slate-500">Try another tab, filter or date range.</p>
                  <div className="mt-4 flex justify-center">{emptyAction}</div>
                </td>
              </tr>
            )}

            {!error &&
              rows.map((t) => (
                <tr
                  key={t.id}
                  className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-900/60 ${
                    t.ticket_no === highlightNo ? "bg-emerald-50/60 dark:bg-emerald-950/10" : ""
                  }`}
                >
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className="inline-flex items-center gap-1.5">
                      <Link
                        href={`/${slug}/support/tickets/${t.id}`}
                        className="font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-2 hover:decoration-emerald-700 dark:text-emerald-400"
                      >
                        {t.ticket_no}
                      </Link>
                      {t.source === "Email" && (
                        <Hint label="Came in by email">
                          <Icon icon="solar:letter-linear" className="text-base text-emerald-700" />
                        </Hint>
                      )}
                    </span>
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3 font-medium text-slate-800 dark:text-slate-100" title={t.subject}>
                    {t.subject}
                  </td>
                  <td className="max-w-[180px] truncate px-4 py-3 text-slate-700 dark:text-slate-300" title={t.email ?? undefined}>
                    {t.customer_name}
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3 text-slate-700 dark:text-slate-300">
                    {t.serial_no || t.product_name ? (
                      <>
                        {t.serial_no ?? t.product_name}
                        {t.serial_no && t.product_name && <span className="text-slate-500"> ({t.product_name})</span>}
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={TYPE_BADGE[t.ticket_type]}>{t.ticket_type}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={PRIORITY_BADGE[t.priority]}>{t.priority}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className={STATUS_BADGE[t.status]}>{t.status}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700 dark:text-slate-300">
                    {formatTicketDate(t.created_at)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700 dark:text-slate-300">
                    {t.assigned_to_name ?? <span className="text-slate-400">—</span>}
                  </td>
                  {/* Kept in view when the table scrolls sideways. */}
                  <td className="sticky right-0 w-12 bg-white px-2 py-2 text-right dark:bg-slate-950">
                    <TicketActionsMenu ticket={t} slug={slug} canEdit={canEdit} onChange={onQuickChange} />
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {data && data.total > 0 && (
        <div className="mt-4 flex flex-col items-center justify-between gap-3 sm:flex-row">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Showing {from} – {to} of {data.total} {data.total === 1 ? "ticket" : "tickets"}
          </p>

          <nav className="flex items-center gap-1.5" aria-label="Pages">
            <button
              type="button"
              aria-label="Previous page"
              disabled={data.page <= 1}
              onClick={() => onPageChange(data.page - 1)}
              className={`${pageButton} border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900`}
            >
              <Icon icon="tabler:chevron-left" />
            </button>
            {pageItems(data.page, lastPage).map((item, i) =>
              item === "gap" ? (
                <span key={`gap-${i}`} className="px-1 text-slate-400">
                  …
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  aria-current={item === data.page ? "page" : undefined}
                  onClick={() => onPageChange(item)}
                  className={`${pageButton} ${
                    item === data.page
                      ? "border-emerald-800 bg-emerald-800 text-white dark:border-emerald-600 dark:bg-emerald-600"
                      : "border-transparent text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  {item}
                </button>
              ),
            )}
            <button
              type="button"
              aria-label="Next page"
              disabled={data.page >= lastPage}
              onClick={() => onPageChange(data.page + 1)}
              className={`${pageButton} border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900`}
            >
              <Icon icon="tabler:chevron-right" />
            </button>
          </nav>
        </div>
      )}
    </div>
  );
}
