// app/components/finance/journals/item-journal/components/ItemJournalRow.tsx

"use client";

import React from "react";

import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";
import NumericTextInput from "@/components/ui/NumericTextInput";

import type {
  ItemJournalLineRow,
  ItemJournalTransactionType,
  LocationOption,
} from "../types";

import { getAllocationTotal, getStockStatus } from "../utils";

type Props = {
  line: ItemJournalLineRow;
  index: number;

  locations: LocationOption[];

  formDisabled: boolean;
  totalLines: number;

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

export default function ItemJournalRow({
  line,
  index,
  locations,
  formDisabled,
  totalLines,
  onLineChange,
  onOpenItem,
  onOpenWarehouse,
  onLocationChange,
  onLocationFocus,
  onOpenGL,
  onOpenAllocation,
  onRemove,
}: Props) {
  const displayQty = Number(line.quantity || 0);

  const displayUnitCost = Number(line.cost_per_unit || 0);

  const displayAmount = Number(line.amount || 0);

  const allocatedQty = getAllocationTotal(line.allocations);

  const allocationStatus = getStockStatus(displayQty, line.allocations);

  const lineLocations = locations.filter(
    (location) =>
      !line.warehouse_id || location.warehouse_id === line.warehouse_id,
  );

  return (
    <tr className={`transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${index % 2 === 1 ? "bg-slate-50/60 dark:bg-slate-900/40" : ""}`}>
      {/* Posting Date */}
      <td className="px-1 py-1.5 align-top">
        <DatePicker
          disabled={formDisabled}
          className="h-8 rounded-md border-slate-200 px-1.5"
          value={line.posting_date ? new Date(line.posting_date) : undefined}
          onChange={(date) =>
            onLineChange(
              index,
              "posting_date",
              date ? date.toISOString().split("T")[0] : "",
            )
          }
        />
      </td>

      {/* Transaction Type */}
      <td className="px-1 py-1.5 align-top">
        <select
          disabled={formDisabled}
          value={line.transaction_type}
          onChange={(event) =>
            onLineChange(
              index,
              "transaction_type",
              event.target.value as ItemJournalTransactionType,
            )
          }
          className="h-8 w-full px-1.5 rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60"
        >
          <option value="Positive Entry">Positive Entry</option>

          <option value="Negative Entry">Negative Entry</option>
        </select>
      </td>

      {/* Item */}
      <td className="px-1 py-1.5 align-top">
        <div className="flex gap-1">
          <input
            type="text"
            readOnly
            placeholder="Select Item..."
            value={line.item_no}
            className="h-8 w-full min-w-0 truncate rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
          />

          <button
            type="button"
            disabled={formDisabled}
            onClick={() => onOpenItem(index)}
            className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
          >
            <Icon icon="tabler:external-link" className="h-4 w-4" />
          </button>
        </div>
      </td>

      {/* Description */}
      <td className="px-1 py-1.5 align-top">
        <input
          type="text"
          value={line.item_description}
          disabled={formDisabled}
          onChange={(event) =>
            onLineChange(index, "item_description", event.target.value)
          }
          className="h-8 w-full px-1.5 rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60"
        />
      </td>

      {/* Warehouse */}
      <td className="px-1 py-1.5 align-top">
        <button
          type="button"
          disabled={formDisabled}
          title={
            line.warehouse_name
              ? `${line.warehouse_code || ""} - ${line.warehouse_name}`
              : "Select warehouse"
          }
          onClick={() => onOpenWarehouse(index)}
          className="flex h-8 w-full items-center justify-between gap-2 px-2 text-[11px] rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60"
        >
          {!line.warehouse_id ? (
            <span>Warehouse required</span>
          ) : (
            <span className="truncate text-left">
              {line.warehouse_code ? `${line.warehouse_code} - ` : ""}
              {line.warehouse_name}
            </span>
          )}

          <Icon icon="tabler:external-link" className="w-4 h-4 shrink-0" />
        </button>
      </td>

      {/* Location */}
      <td className="px-1 py-1.5 align-top">
        <select
          disabled={formDisabled || !line.warehouse_id}
          value={line.location_id}
          onChange={(event) => {
            const selected = lineLocations.find(
              (location) => location.id === event.target.value,
            );

            if (selected) {
              onLocationChange(index, selected);
            }
          }}
          onFocus={() => onLocationFocus(index)}
          className="h-8 w-full px-1.5 rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60"
        >
          <option value="">
            {line.warehouse_id ? "Select Location" : "Select Warehouse"}
          </option>

          {lineLocations.map((location) => (
            <option key={location.id} value={location.id}>
              {location.title}
            </option>
          ))}
        </select>
      </td>

      {/* Quantity */}
      <td className="px-1 py-1.5 align-top">
        <NumericTextInput
          value={displayQty}
          allowDecimals={false}
          disabled={formDisabled}
          onChange={(value) => onLineChange(index, "quantity", String(value))}
          className="h-8 w-full px-2 text-right font-mono rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60"
        />
      </td>

      {/* UOM */}
      <td className="px-1 py-1.5 align-top">
        <input
          type="text"
          value={line.uom}
          disabled={formDisabled}
          onChange={(event) => onLineChange(index, "uom", event.target.value)}
          className="h-8 w-full px-1 text-center rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60"
        />
      </td>

      {/* Cost */}
      <td className="px-1 py-1.5 align-top">
        <NumericTextInput
          value={displayUnitCost}
          allowDecimals
          decimalScale={2}
          disabled={formDisabled}
          onChange={(value) =>
            onLineChange(index, "cost_per_unit", String(value))
          }
          className="h-8 w-full px-2 text-right font-mono rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60"
        />
      </td>

      {/* Amount */}
      <td className="px-1 py-1.5 align-top">
        <NumericTextInput
          value={displayAmount}
          allowDecimals
          decimalScale={2}
          disabled
          onChange={() => {}}
          className="h-8 w-full rounded-md border border-emerald-100 bg-emerald-50 px-2 text-right font-mono text-[11px] font-semibold text-emerald-800 outline-none disabled:cursor-default dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
        />
      </td>

      {/* Balancing GL */}
      <td className="px-1 py-1.5 align-top">
        <div className="flex gap-1">
          <input
            type="text"
            readOnly
            placeholder="Select G/L..."
            value={line.balancing_display_name || ""}
            className="h-8 w-full min-w-0 truncate rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
          />

          <button
            type="button"
            disabled={formDisabled}
            onClick={() => onOpenGL(index)}
            className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
          >
            <Icon icon="tabler:external-link" className="h-4 w-4" />
          </button>
        </div>
      </td>

      <td className="px-1 py-1.5 text-center">
        <div className="flex items-center justify-center gap-2">
          <div>
            <button
              type="button"
              // disabled={formDisabled}
              onClick={() => onOpenAllocation(line)}
              // className={`inline-flex items-center justify-center p-1.5 rounded transition-colors ${
              //   allocationStatus === "allocated"
              //     ? "text-emerald-600 hover:bg-emerald-50"
              //     : allocationStatus === "partial"
              //       ? "text-amber-500 hover:bg-amber-50"
              //       : "text-red-500 hover:bg-red-50"
              // } disabled:opacity-40 disabled:cursor-not-allowed`}

              className={`flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white transition-all hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 ${
                allocationStatus === "allocated"
                  ? "text-emerald-600 hover:bg-emerald-50"
                  : allocationStatus === "partial"
                    ? "text-amber-500 hover:bg-amber-50"
                    : "text-red-500 hover:bg-red-50"
              }`}
              title={
                formDisabled
                  ? "View stock allocation"
                  : allocationStatus === "allocated"
                    ? `Allocated (${allocatedQty}/${displayQty})`
                    : allocationStatus === "partial"
                      ? `Partially allocated (${allocatedQty}/${displayQty})`
                      : "Not allocated"
              }
            >
              <Icon icon="tabler:box-seam" className="w-4 h-4" />
            </button>

            {/* <div className="text-[9px] text-slate-400 mt-0.5">
              {allocatedQty}/{displayQty}
            </div> */}
          </div>

          <button
            type="button"
            disabled={formDisabled || totalLines <= 1}
            onClick={() => onRemove(index)}
            // className="text-red-600 hover:text-red-800 p-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 disabled:opacity-30 disabled:cursor-not-allowed"
            title="Remove line"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
          >
            <Icon icon="tabler:trash" className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}
