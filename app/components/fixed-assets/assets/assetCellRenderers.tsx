// app/components/fixed-assets/assets/assetCellRenderers.tsx

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@iconify/react";

import type { FaAssetListRow } from "@/types/fixed-asset";
import { AssetStatusBadge, CategoryChip, FA_BASE, formatDate, type FaMoney } from "../faUi";

export function renderAssetCell(
  row: FaAssetListRow,
  columnKey: string,
  opts: { slug: string; money: FaMoney; onDelete: (row: FaAssetListRow) => void; canEdit?: boolean; canDelete?: boolean },
): ReactNode {
  const href = `/${opts.slug}/${FA_BASE}/assets/${row.id}`;

  switch (columnKey) {
    case "asset_no":
      return (
        <Link href={href} className="font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
          {row.asset_no}
        </Link>
      );
    case "name":
      return (
        <Link href={href} className="block truncate font-medium text-slate-900 hover:text-emerald-700 dark:text-slate-100" title={row.name}>
          {row.name}
        </Link>
      );
    case "category_name":
      return <CategoryChip name={row.category_name} icon={row.category_icon} />;
    case "purchase_date":
      return formatDate(row.purchase_date);
    case "purchase_cost":
    case "accumulated_depreciation":
      return <span className="block text-right tabular-nums">{opts.money.precise(Number(row[columnKey]) || 0)}</span>;
    case "net_book_value":
      return <span className="block text-right font-semibold tabular-nums text-slate-950 dark:text-white">{opts.money.precise(Number(row.net_book_value) || 0)}</span>;
    case "status":
      return <AssetStatusBadge status={row.status} />;
    case "actions":
      return (
        <span className="flex items-center gap-1">
          {!opts.canEdit && !opts.canDelete && (
            <Link href={href} title="Open asset" className="flex h-7 w-7 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40">
              <Icon icon="tabler:eye" className="text-base" />
            </Link>
          )}
          {opts.canEdit && (
          <Link
            href={`${href}?edit=1`}
            title="Edit asset"
            className="flex h-7 w-7 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
          >
            <Icon icon="tabler:pencil" className="text-base" />
          </Link>
          )}
          {opts.canDelete && (
          <button
            type="button"
            title="Delete asset"
            onClick={() => opts.onDelete(row)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <Icon icon="tabler:trash" className="text-base" />
          </button>
          )}
        </span>
      );
    default: {
      const value = (row as unknown as Record<string, unknown>)[columnKey];
      return value === null || value === undefined || value === "" ? <span className="text-slate-400">—</span> : String(value);
    }
  }
}
