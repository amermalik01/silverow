// app/components/shared/TablePagination.tsx
// "Showing 1–10 of 42 employees" with numbered page buttons, for tables that hold all their rows.

"use client";

import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";

/** Up to five page numbers around the current one. */
function nearbyPages(page: number, pages: number): number[] {
  const shown = Math.min(5, pages);
  const first = Math.min(Math.max(1, page - 2), pages - shown + 1);
  return Array.from({ length: shown }, (_, i) => first + i);
}

export function TablePagination({
  page,
  pageSize,
  total,
  noun,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  /** What the rows are, e.g. "employees". */
  noun: string;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const button =
    "flex h-8 min-w-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold tabular-nums text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
  const jump = (label: string, icon: string, to: number, disabled: boolean) => (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={() => onChange(to)} className={button}>
      <Icon icon={icon} />
    </button>
  );

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600 dark:text-slate-400">
      <span>
        {total === 0
          ? `No ${noun}`
          : `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total} ${noun}`}
      </span>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex flex-wrap items-center gap-1.5">
          {jump("First page", "tabler:chevrons-left", 1, page === 1)}
          {jump("Previous page", "tabler:chevron-left", page - 1, page === 1)}
          {nearbyPages(page, pages).map((p) => (
            <button
              key={p}
              type="button"
              aria-current={p === page ? "page" : undefined}
              onClick={() => onChange(p)}
              className={cn(
                button,
                p === page &&
                  "border-emerald-800 bg-emerald-800 text-white hover:bg-emerald-900 dark:border-emerald-600 dark:bg-emerald-600 dark:text-white",
              )}
            >
              {p}
            </button>
          ))}
          {jump("Next page", "tabler:chevron-right", page + 1, page === pages)}
          {jump("Last page", "tabler:chevrons-right", pages, page === pages)}
        </nav>
      )}
    </div>
  );
}
