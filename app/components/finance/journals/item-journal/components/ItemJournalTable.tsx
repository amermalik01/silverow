// app/components/finance/journals/item-journal/components/ItemJournalTable.tsx

"use client";

import React from "react";
import { Icon } from "@iconify/react";

import type { ItemJournalLineRow, LocationOption } from "../types";

import ItemJournalRow from "./ItemJournalRow";

type Props = {
  lines: ItemJournalLineRow[];
  // locations: LocationOption[];
  locationsByWarehouse: Record<string, LocationOption[]>;

  formDisabled: boolean;

  onLineChange: (
    index: number,
    field: keyof ItemJournalLineRow,
    value: string | number,
  ) => void;

  onOpenItem: (index: number) => void;
  onOpenWarehouse: (index: number) => void;
  onLocationChange: (index: number, location: LocationOption) => void;
  onLocationFocus: (index: number) => void;

  onOpenGL: (index: number) => void;
  onOpenAllocation: (line: ItemJournalLineRow) => void;

  onRemove: (index: number) => void;
};

export default function ItemJournalTable({
  lines,
  locationsByWarehouse,
  formDisabled,
  onLineChange,
  onOpenItem,
  onOpenWarehouse,
  onLocationChange,
  onLocationFocus,
  onOpenGL,
  onOpenAllocation,
  onRemove,
}: Props) {
  return (
    <div className="w-full overflow-x-auto rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-[#11161D]">
      <table className="w-full table-fixed text-left text-xs border-collapse min-w-[1300px]">
        <colgroup>
          <col className="w-[112px]" />
          <col className="w-[120px]" />
          <col className="w-[120px]" />
          <col />
          <col className="w-[140px]" />
          <col className="w-[130px]" />
          <col className="w-[70px]" />
          <col className="w-[70px]" />
          <col className="w-[90px]" />
          <col className="w-[95px]" />
          <col className="w-[160px]" />
          <col className="w-[76px]" />
        </colgroup>

        <thead>
          <tr className="bg-emerald-800 text-[11px] font-semibold uppercase tracking-wide text-emerald-50 dark:bg-emerald-900">
            <th className="p-2">Posting Date</th>
            <th className="p-2">Tx Type</th>
            <th className="p-2">Item No.</th>
            <th className="p-2">Item Description</th>
            <th className="p-2">Warehouse</th>
            <th className="p-2">Location</th>
            <th className="p-2 text-right">Qty</th>
            <th className="p-2">UOM</th>
            <th className="p-2 text-right">Unit Price</th>
            <th className="p-2">Amount</th>
            <th className="p-2">Balancing G/L</th>
            <th className="p-2 text-center">Action</th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {lines.length === 0 && (
            <tr>
              <td colSpan={12} className="p-10 text-center text-slate-500">
                <Icon icon="tabler:packages" className="mx-auto mb-2 h-8 w-8 text-emerald-300" />
                No lines added yet. Click Add Line to start.
              </td>
            </tr>
          )}

          {lines.map((line, index) => (
            <ItemJournalRow
              key={line._stableKey}
              line={line}
              index={index}
              // locations={locations}
              locations={
                line.warehouse_id
                  ? (locationsByWarehouse[line.warehouse_id] ?? [])
                  : []
              }
              formDisabled={formDisabled}
              totalLines={lines.length}
              onLineChange={onLineChange}
              onOpenItem={onOpenItem}
              onOpenWarehouse={onOpenWarehouse}
              onLocationChange={onLocationChange}
              onLocationFocus={onLocationFocus}
              onOpenGL={onOpenGL}
              onOpenAllocation={onOpenAllocation}
              onRemove={onRemove}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
