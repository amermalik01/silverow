// app/components/inventory/items/ItemCellRenderers.tsx

import React from "react";
import Link from "next/link";
import { ItemListRow } from "@/types/inventory";


export type ItemRowActions = {
  /** Items → Edit: links open the edit page, otherwise the read-only view. */
  canEdit?: boolean;
  /** Items → Delete: shows the Delete button. */
  canDelete?: boolean;
  onDelete?: (row: ItemListRow) => void;
};

export function getItemCellRenderers(slug: string, opts: ItemRowActions = { canEdit: true }) {
  const openHref = (row: ItemListRow) => `/${slug}/inventory/items/${row.id}${opts.canEdit ? "/edit" : ""}`;
  return {
    item_code: (row: ItemListRow) => (
      <Link
        href={openHref(row)}
        className="font-mono font-medium text-emerald-800 dark:text-emerald-400 hover:underline"
      >
        {row.item_code || "-"}
      </Link>
    ),
    barcode: (row: ItemListRow) => row.barcode || "-",
    name: (row: ItemListRow) => row.name || "-",
    category_name: (row: ItemListRow) => row.category_name || "-",
    brand_name: (row: ItemListRow) => row.brand_name || "-",
    // posting_group_name: (row: ItemListRow) => row.posting_group_name || "-",
    item_type_label: (row: ItemListRow) => row.item_type_label || "-",
    status_label: (row: ItemListRow) => {
      const isStatusActive = row.status === 1 || row.status_label === "Active";
      return (
        <span
          className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${
            isStatusActive
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400"
              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
          }`}
        >
          {row.status_label || "-"}
        </span>
      );
    },
    actions: (row: ItemListRow) => (
      <div className="flex items-center gap-1.5">
        <Link
          href={openHref(row)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/30 transition-colors"
        >
          {opts.canEdit ? "Edit" : "View"}
        </Link>
        {opts.canDelete && opts.onDelete && (
          <button
            type="button"
            onClick={() => opts.onDelete?.(row)}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/30 transition-colors"
          >
            Delete
          </button>
        )}
      </div>
    ),
  };
}