// app/components/inventory/stock-transfer/transfer-stock/components/TransferStockLines.tsx
//
// Stock Transfer lines in the General Journal style: item (picked in the item modal),
// description, from / to location, quantity, UOM, stock allocation and remove.

"use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import { getAllocationTotal, getStockStatus } from "../utils";
import type { LocationOption, LocationStock, TransferStockLine, TransferValidationErrors } from "../types";

type Props = {
  lines: TransferStockLine[];
  fromLocations: LocationOption[];
  toLocations: LocationOption[];
  formDisabled: boolean;
  /** The source / destination warehouse is chosen (locations can be listed). */
  hasFromWarehouse: boolean;
  hasToWarehouse: boolean;
  validationErrors: TransferValidationErrors;
  /** An item's stock by location in the source / destination warehouse (undefined while loading). */
  stockFor?: (side: "from" | "to", itemId: string) => LocationStock[] | undefined;
  onLineChange: (index: number, field: keyof TransferStockLine, value: string | number) => void;
  onOpenItem: (index: number) => void;
  onFromLocationChange: (index: number, locationId: string) => void;
  onToLocationChange: (index: number, locationId: string) => void;
  onOpenAllocation: (line: TransferStockLine) => void;
  onRemove: (index: number) => void;
};

const inputCls =
  "h-10 w-full rounded-lg border bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900";
const border = (bad: boolean) => (bad ? "border-rose-400" : "border-slate-200 dark:border-slate-700");
const qtyText = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });

/** "Location (qty)" when the item's stock is known; locations with stock first for the source. */
function locationChoices(locations: LocationOption[], stock: LocationStock[] | undefined, side: "from" | "to") {
  const byId = new Map((stock ?? []).map((s) => [s.location_id, s]));
  const list = locations.map((l) => {
    const s = byId.get(l.id);
    const qty = stock ? (side === "from" ? (s?.available ?? 0) : (s?.on_hand ?? 0)) : null;
    const name = l.title || l.name;
    return { id: l.id, qty, label: qty === null ? name : `${name} (${qtyText(qty)})` };
  });
  if (side === "from" && stock) list.sort((a, b) => Number((b.qty ?? 0) > 0) - Number((a.qty ?? 0) > 0));
  return list;
}

/** Whole-number quantity input that keeps what is typed. */
function QtyInput({ value, onChange, disabled, invalid }: { value: number; onChange: (n: number) => void; disabled?: boolean; invalid?: boolean }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => {
    if ((Number(text) || 0) !== (value || 0)) setText(value ? String(value) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      inputMode="numeric"
      value={text}
      disabled={disabled}
      placeholder="0"
      onChange={(e) => {
        const raw = e.target.value.replace(/[^0-9]/g, "");
        setText(raw);
        onChange(Number(raw) || 0);
      }}
      className={`${inputCls} ${border(Boolean(invalid))} text-right tabular-nums`}
    />
  );
}

export default function TransferStockLines({
  lines,
  fromLocations,
  toLocations,
  formDisabled,
  hasFromWarehouse,
  hasToWarehouse,
  validationErrors,
  stockFor,
  onLineChange,
  onOpenItem,
  onFromLocationChange,
  onToLocationChange,
  onOpenAllocation,
  onRemove,
}: Props) {
  return (
    <div className="overflow-x-auto px-2 pb-2">
      <table className="w-full min-w-[1080px] border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="bg-emerald-800 text-left text-[13px] font-semibold text-white dark:bg-emerald-900">
            <th className="w-10 rounded-l-lg px-3 py-3 pl-4">#</th>
            <th className="w-[17%] px-3 py-3">Item</th>
            <th className="px-3 py-3">Description</th>
            <th className="w-[16%] px-3 py-3">From Location</th>
            <th className="w-[16%] px-3 py-3">To Location</th>
            <th className="w-24 px-3 py-3 text-right">Qty</th>
            <th className="w-20 px-3 py-3">UOM</th>
            <th className="w-32 px-3 py-3 text-center">Allocation</th>
            <th className="w-14 rounded-r-lg px-3 py-3" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => {
            const err = (field: string) => validationErrors[`line:${line._stableKey}:${field}`];
            const qty = Number(line.qty) || 0;
            const allocated = getAllocationTotal(line.allocations);
            const status = getStockStatus(qty, line.allocations);
            const tone =
              status === "allocated"
                ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
                : status === "partial"
                  ? "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300"
                  : status === "overallocated"
                    ? "border-rose-400 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300"
                    : "border-emerald-600 bg-white text-emerald-800 hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300";

            const fromStock = line.item_id ? stockFor?.("from", line.item_id) : undefined;
            const toStock = line.item_id ? stockFor?.("to", line.item_id) : undefined;
            const fromChoices = locationChoices(fromLocations, fromStock, "from");
            const toChoices = locationChoices(toLocations, toStock, "to");
            const atSource = line.from_location_id ? fromStock?.find((s) => s.location_id === line.from_location_id) : undefined;
            const sourceAvailable = fromStock && line.from_location_id ? (atSource?.available ?? 0) : null;
            const totalAvailable = fromStock ? fromStock.reduce((s, x) => s + x.available, 0) : null;

            return (
              <tr key={line._stableKey} className="align-top even:bg-slate-50/70 dark:even:bg-slate-900/40">
                <td className="px-3 pb-1 pt-4 pl-4 text-slate-500">{index + 1}</td>

                {/* Item: picked in the item modal */}
                <td className="px-2 pb-1 pt-2.5">
                  <button
                    type="button"
                    disabled={formDisabled}
                    onClick={() => onOpenItem(index)}
                    title={line.item_code || undefined}
                    className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm outline-none transition hover:border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 dark:bg-slate-950 dark:disabled:bg-slate-900 ${border(
                      Boolean(err("item_code")),
                    )}`}
                  >
                    <span className={`truncate font-semibold ${line.item_code ? "text-emerald-800 dark:text-emerald-400" : "font-normal text-slate-400"}`}>
                      {line.item_code || "Select item"}
                    </span>
                    {!formDisabled && <Icon icon="tabler:external-link" className="h-4 w-4 shrink-0 text-slate-400" />}
                  </button>
                </td>

                <td className="px-2 pb-1 pt-2.5">
                  <input
                    value={line.item_description}
                    disabled={formDisabled}
                    onChange={(e) => onLineChange(index, "item_description", e.target.value)}
                    placeholder="Description"
                    className={`${inputCls} ${border(false)}`}
                  />
                </td>

                <td className="px-2 pb-1 pt-2.5">
                  <select
                    value={line.from_location_id}
                    disabled={formDisabled || !fromLocations.length}
                    onChange={(e) => onFromLocationChange(index, e.target.value)}
                    className={`${inputCls} ${border(Boolean(err("from_location_id")))} px-2`}
                  >
                    <option value="">{hasFromWarehouse ? (fromLocations.length ? "Select location" : "No locations") : "Choose From warehouse"}</option>
                    {fromChoices.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                  {!formDisabled && line.item_id && sourceAvailable !== null && qty > sourceAvailable && (
                    <p className="mt-1 px-1 text-[11px] font-medium text-rose-600">Only {qtyText(sourceAvailable)} available here</p>
                  )}
                  {!formDisabled && line.item_id && !line.from_location_id && totalAvailable === 0 && (
                    <p className="mt-1 px-1 text-[11px] font-medium text-amber-700">No stock in this warehouse</p>
                  )}
                </td>

                <td className="px-2 pb-1 pt-2.5">
                  <select
                    value={line.to_location_id}
                    disabled={formDisabled || !toLocations.length}
                    onChange={(e) => onToLocationChange(index, e.target.value)}
                    className={`${inputCls} ${border(Boolean(err("to_location_id")))} px-2`}
                  >
                    <option value="">{hasToWarehouse ? (toLocations.length ? "Select location" : "No locations") : "Choose To warehouse"}</option>
                    {toChoices.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </td>

                <td className="px-2 pb-1 pt-2.5">
                  <QtyInput value={qty} disabled={formDisabled} invalid={Boolean(err("qty"))} onChange={(n) => onLineChange(index, "qty", n)} />
                </td>

                <td className="px-2 pb-1 pt-2.5">
                  <p className="flex h-10 items-center px-1 text-sm text-slate-600 dark:text-slate-300">{line.uom || "—"}</p>
                </td>

                <td className="px-2 pb-1 pt-2.5 text-center">
                  <button
                    type="button"
                    disabled={!line.item_id || qty <= 0}
                    onClick={() => onOpenAllocation(line)}
                    title={
                      status === "allocated"
                        ? `Allocated (${allocated}/${qty})`
                        : status === "partial"
                          ? `Partly allocated (${allocated}/${qty})`
                          : status === "overallocated"
                            ? `More than the quantity is allocated (${allocated}/${qty})`
                            : "Allocate stock"
                    }
                    className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${tone} ${
                      err("allocations") ? "ring-2 ring-rose-300" : ""
                    }`}
                  >
                    <Icon icon={status === "allocated" ? "tabler:box-seam" : "tabler:box"} className="h-4 w-4" />
                    <span className="tabular-nums">
                      {allocated}/{qty}
                    </span>
                  </button>
                </td>

                <td className="px-2 pb-1 pt-2.5 text-center">
                  {!formDisabled && (
                    <button
                      type="button"
                      onClick={() => onRemove(index)}
                      aria-label={`Remove line ${index + 1}`}
                      title="Remove line"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-emerald-700 transition hover:bg-rose-50 hover:text-rose-600 dark:text-emerald-400 dark:hover:bg-rose-950/40"
                    >
                      <Icon icon="tabler:trash" className="h-5 w-5" />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Line problems after a save attempt */}
      {lines.some((l) => Object.keys(validationErrors).some((k) => k.startsWith(`line:${l._stableKey}:`))) && (
        <ul className="mx-2 mt-2 space-y-0.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
          {lines.flatMap((l, i) =>
            Object.entries(validationErrors)
              .filter(([k]) => k.startsWith(`line:${l._stableKey}:`))
              .map(([k, msg]) => <li key={k}>{msg.startsWith("Line") ? msg : `Line ${i + 1}: ${msg}`}</li>),
          )}
        </ul>
      )}
    </div>
  );
}
