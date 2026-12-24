// app/components/finance/journals/item-journal/components/ItemJournalLines.tsx
//
// Item Journal lines: item (picked in the item modal), product, warehouse (with its location),
// adjustment type (Add + / Less −), quantity, unit cost, value, stock allocation and delete.
// Amounts are in the company base currency.

"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import type { ItemJournalLineRow, LocationOption, WarehouseOption } from "../types";

type Props = {
  lines: ItemJournalLineRow[];
  warehouses: WarehouseOption[];
  locationsByWarehouse: Record<string, LocationOption[]>;
  /** Quantity on hand per item, per warehouse: stockByItem[itemId][warehouseId]. */
  stockByItem?: Record<string, Record<string, number>>;
  formDisabled: boolean;
  /** Formats an amount in the base currency (e.g. £120.00). */
  money: (n: number) => string;
  /** Item page link when the journal is read-only. */
  itemHref?: (itemId: string) => string;
  onOpenItem: (index: number) => void;
  onWarehouseLocation: (index: number, warehouseId: string, locationId: string) => void;
  onLocationChange: (index: number, location: LocationOption) => void;
  onLineChange: (index: number, field: keyof ItemJournalLineRow, value: string | number) => void;
  onOpenAllocation: (line: ItemJournalLineRow) => void;
  onRemove: (index: number) => void;
  /** Problems to mark on the lines after a failed save. */
  showProblems?: boolean;
};

const cellInput =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900";

/** Number input that keeps what is typed ("12." stays "12.") and reports the number. */
function NumberCell({
  value,
  onChange,
  disabled,
  placeholder,
  className,
}: {
  value: number;
  onChange: (n: number) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = useState(value ? String(value) : "");

  // Follow changes made elsewhere (e.g. a new item's cost)
  useEffect(() => {
    if ((Number(text) || 0) !== (value || 0)) setText(value ? String(value) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <input
      inputMode="decimal"
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => {
        let raw = e.target.value.replace(/[^0-9.]/g, "");
        const dot = raw.indexOf(".");
        if (dot >= 0) raw = raw.slice(0, dot + 1) + raw.slice(dot + 1).replace(/\./g, "");
        setText(raw);
        onChange(Number(raw) || 0);
      }}
      className={className}
    />
  );
}

const formatQty = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });

/** Warehouse: "WH01 - Main Warehouse (25)", with the line item's quantity on hand. */
function WarehouseSelect({
  line,
  warehouses,
  stock,
  disabled,
  invalid,
  onChange,
}: {
  line: ItemJournalLineRow;
  warehouses: WarehouseOption[];
  /** Quantity on hand of the line item per warehouse (undefined while loading / no item). */
  stock?: Record<string, number>;
  disabled: boolean;
  invalid: boolean;
  onChange: (warehouseId: string) => void;
}) {
  const label = (w: { code?: string; name: string; id: string }) => {
    const name = [w.code, w.name].filter(Boolean).join(" - ");
    return line.item_id && stock ? `${name} (${formatQty(stock[w.id] ?? 0)})` : name;
  };

  const options = warehouses.map((w) => ({ value: w.id, label: label(w) }));
  if (line.warehouse_id && !options.some((o) => o.value === line.warehouse_id)) {
    // A warehouse that is no longer listed stays visible
    options.unshift({
      value: line.warehouse_id,
      label: label({ id: line.warehouse_id, code: line.warehouse_code, name: line.warehouse_name || "Warehouse" }),
    });
  }

  return (
    <div className="relative">
      <select
        value={line.warehouse_id}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        title={line.item_id ? "Quantity on hand of this item in each warehouse is shown in brackets" : undefined}
        className={`${cellInput} appearance-none pr-8 ${invalid ? "border-rose-400" : ""}`}
      >
        <option value="" disabled>
          Select warehouse
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon
        icon="tabler:chevron-down"
        className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
      />
    </div>
  );
}

/** Location of the line's warehouse; the list follows the chosen warehouse. */
function LocationSelect({
  line,
  locations,
  disabled,
  invalid,
  onChange,
}: {
  line: ItemJournalLineRow;
  locations: LocationOption[] | undefined;
  disabled: boolean;
  invalid: boolean;
  onChange: (location: LocationOption) => void;
}) {
  const options = [...(locations ?? [])];
  if (line.location_id && !options.some((o) => o.id === line.location_id)) {
    options.unshift({ id: line.location_id, title: line.location_name || "Location", warehouse_id: line.warehouse_id });
  }
  const placeholder = !line.warehouse_id
    ? "Select warehouse first"
    : locations === undefined
      ? "Loading..."
      : options.length === 0
        ? "No locations"
        : "Select location";

  return (
    <div className="relative">
      <select
        value={line.location_id}
        disabled={disabled || !line.warehouse_id || options.length === 0}
        onChange={(e) => {
          const location = options.find((o) => o.id === e.target.value);
          if (location) onChange(location);
        }}
        className={`${cellInput} appearance-none pr-8 ${invalid ? "border-rose-400" : ""}`}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.title}
          </option>
        ))}
      </select>
      <Icon
        icon="tabler:chevron-down"
        className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
      />
    </div>
  );
}

type RowHandlers = {
  onOpenItem: (index: number) => void;
  onWarehouseLocation: (index: number, warehouseId: string, locationId: string) => void;
  onLocationChange: (index: number, location: LocationOption) => void;
  onLineChange: (index: number, field: keyof ItemJournalLineRow, value: string | number) => void;
  onOpenAllocation: (line: ItemJournalLineRow) => void;
  onRemove: (index: number) => void;
  itemHref?: (itemId: string) => string;
};

/**
 * One journal line. Memoised: typing in a line re-renders that line only (the whole table
 * used to re-render on every keystroke). The handlers come through a stable object.
 */
const LineRow = memo(function LineRow({
  line,
  index,
  warehouses,
  locations,
  stock,
  formDisabled,
  money,
  showProblems,
  h,
}: {
  line: ItemJournalLineRow;
  index: number;
  warehouses: WarehouseOption[];
  locations: LocationOption[] | undefined;
  stock: Record<string, number> | undefined;
  formDisabled: boolean;
  money: (n: number) => string;
  showProblems: boolean;
  h: RowHandlers;
}) {
  const isAdd = line.transaction_type === "Positive Entry";
  const qty = Number(line.quantity || 0);
  const cost = Number(line.cost_per_unit || 0);
  const value = Math.round(qty * cost * 100) / 100;
  const missingItem = showProblems && !line.item_id;
  const missingWarehouse = showProblems && Boolean(line.item_id) && !line.warehouse_id;
  const missingLocation = showProblems && Boolean(line.item_id) && Boolean(line.warehouse_id) && !line.location_id;
  const badQty = showProblems && Boolean(line.item_id) && qty <= 0;

  const status = line.stock_status;
  const allocationTone =
    status === "allocated"
      ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
      : status === "partial"
        ? "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300"
        : status === "overallocated"
          ? "border-rose-400 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300"
          : "border-emerald-600 bg-white text-emerald-800 hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300";
  const allocationTitle =
    status === "allocated"
      ? "Stock allocated"
      : status === "partial"
        ? "Partly allocated"
        : status === "overallocated"
          ? "Allocated more than the quantity"
          : "Allocate stock";

  return (
              <tr
                key={line._stableKey}
                className="align-middle even:bg-slate-50/70 dark:even:bg-slate-900/40"
              >
                <td className="border-b border-slate-100 px-3 py-2 pl-4 text-slate-700 dark:border-slate-800 dark:text-slate-300">
                  {index + 1}
                </td>

                {/* Item code: picked in the item modal */}
                <td className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                  {formDisabled ? (
                    line.item_id && h.itemHref ? (
                      <Link
                        href={h.itemHref!(line.item_id)}
                        target="_blank"
                        className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800 dark:text-emerald-400"
                      >
                        {line.item_no || "Item"}
                        <Icon icon="tabler:external-link" className="h-4 w-4" />
                      </Link>
                    ) : (
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{line.item_no || "—"}</span>
                    )
                  ) : line.item_id ? (
                    <button
                      type="button"
                      onClick={() => h.onOpenItem(index)}
                      title="Change item"
                      className="inline-flex max-w-full items-center gap-1.5 font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800 dark:text-emerald-400"
                    >
                      <span className="truncate">{line.item_no || "Item"}</span>
                      <Icon icon="tabler:external-link" className="h-4 w-4 shrink-0" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => h.onOpenItem(index)}
                      className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg border bg-white px-2.5 text-left text-sm text-slate-400 transition hover:border-emerald-400 dark:bg-slate-950 ${
                        missingItem ? "border-rose-400" : "border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      <span className="truncate">Select item</span>
                      <Icon icon="tabler:external-link" className="h-4 w-4 shrink-0" />
                    </button>
                  )}
                </td>

                <td className="border-b border-slate-100 px-3 py-2 text-slate-800 dark:border-slate-800 dark:text-slate-200">
                  <span className="line-clamp-2" title={line.item_description || undefined}>
                    {line.item_description || <span className="text-slate-400">—</span>}
                  </span>
                </td>

                <td className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                  <WarehouseSelect
                    line={line}
                    warehouses={warehouses}
                    stock={stock}
                    disabled={formDisabled}
                    invalid={missingWarehouse}
                    // The location list follows the warehouse; its first location is picked for you
                    onChange={(warehouseId) => h.onWarehouseLocation(index, warehouseId, "")}
                  />
                </td>

                <td className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                  <LocationSelect
                    line={line}
                    locations={locations}
                    disabled={formDisabled}
                    invalid={missingLocation}
                    onChange={(location) => h.onLocationChange(index, location)}
                  />
                </td>

                {/* Add (+) / Less (−) */}
                <td className="border-b border-slate-100 px-3 py-2 text-center dark:border-slate-800">
                  <button
                    type="button"
                    disabled={formDisabled}
                    onClick={() =>
                      h.onLineChange(index, "transaction_type", isAdd ? "Negative Entry" : "Positive Entry")
                    }
                    title={formDisabled ? undefined : "Click to switch between Add and Less"}
                    className={`inline-flex h-9 min-w-[88px] items-center justify-center rounded-lg px-3 text-sm font-semibold transition disabled:cursor-default ${
                      isAdd
                        ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400"
                        : "bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-400"
                    }`}
                  >
                    {isAdd ? "Add (+)" : "Less (−)"}
                  </button>
                </td>

                <td className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                  <NumberCell
                    value={qty}
                    onChange={(n) => h.onLineChange(index, "quantity", n)}
                    disabled={formDisabled}
                    placeholder="0"
                    className={`${cellInput} text-center tabular-nums ${badQty ? "border-rose-400" : ""}`}
                  />
                </td>

                <td className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                  {formDisabled || !isAdd ? (
                    <p
                      className="text-right tabular-nums text-slate-800 dark:text-slate-200"
                      title={isAdd ? undefined : "Stock leaves at its stock cost (costing method) when the journal is posted: this is an estimate"}
                    >
                      {money(cost)}
                      {!isAdd && !formDisabled && <span className="block text-[11px] text-slate-500">at stock cost</span>}
                    </p>
                  ) : (
                    <NumberCell
                      value={cost}
                      onChange={(n) => h.onLineChange(index, "cost_per_unit", n)}
                      placeholder="0.00"
                      className={`${cellInput} text-right tabular-nums`}
                    />
                  )}
                </td>

                <td className="border-b border-slate-100 px-3 py-2 text-right font-semibold tabular-nums text-slate-900 dark:border-slate-800 dark:text-white">
                  {money(value)}
                </td>

                <td className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                  <div className="flex items-center justify-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => h.onOpenAllocation(line)}
                      title={allocationTitle}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold transition ${allocationTone}`}
                    >
                      <Icon icon={status === "allocated" ? "tabler:box-seam" : "tabler:box"} className="h-4 w-4" />
                      Allocate
                    </button>
                    {!formDisabled && (
                      <button
                        type="button"
                        onClick={() => h.onRemove(index)}
                        aria-label={`Remove line ${index + 1}`}
                        title="Remove line"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 transition hover:bg-rose-50 hover:text-rose-600 dark:text-slate-300 dark:hover:bg-rose-950/40"
                      >
                        <Icon icon="tabler:trash" className="h-5 w-5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            )
});

export default function ItemJournalLines({
  lines,
  warehouses,
  locationsByWarehouse,
  stockByItem = {},
  formDisabled,
  money,
  itemHref,
  onOpenItem,
  onWarehouseLocation,
  onLocationChange,
  onLineChange,
  onOpenAllocation,
  onRemove,
  showProblems = false,
}: Props) {
  // Latest handlers behind one stable object, so the memoised rows don't re-render when
  // the parent passes new inline callbacks
  const latest = useRef<RowHandlers>({ onOpenItem, onWarehouseLocation, onLocationChange, onLineChange, onOpenAllocation, onRemove, itemHref });
  latest.current = { onOpenItem, onWarehouseLocation, onLocationChange, onLineChange, onOpenAllocation, onRemove, itemHref };
  const call = useCallback(<K extends keyof RowHandlers>(k: K) => latest.current[k], []);
  const [handlers] = useState<RowHandlers>(() => ({
    onOpenItem: (i) => call("onOpenItem")(i),
    onWarehouseLocation: (i, w, l) => call("onWarehouseLocation")(i, w, l),
    onLocationChange: (i, l) => call("onLocationChange")(i, l),
    onLineChange: (i, f, v) => call("onLineChange")(i, f, v),
    onOpenAllocation: (line) => call("onOpenAllocation")(line),
    onRemove: (i) => call("onRemove")(i),
    itemHref: itemHref ? (id) => (latest.current.itemHref ? latest.current.itemHref(id) : "#") : undefined,
  }));

  return (
    <div className="overflow-x-auto px-2 pb-2">
      <table className="w-full min-w-[1200px] border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="bg-slate-50 text-left text-[13px] font-semibold text-slate-800 dark:bg-slate-900/60 dark:text-slate-200">
            <th className="w-10 rounded-l-lg px-3 py-3 pl-4">#</th>
            <th className="w-40 px-3 py-3">Item Code</th>
            <th className="px-3 py-3">Product</th>
            <th className="w-56 px-3 py-3">Warehouse</th>
            <th className="w-40 px-3 py-3">Location</th>
            <th className="w-36 px-3 py-3 text-center">Adjustment Type</th>
            <th className="w-24 px-3 py-3 text-center">Qty</th>
            <th className="w-32 px-3 py-3 text-right">Unit Cost</th>
            <th className="w-32 px-3 py-3 text-right">Value</th>
            <th className="w-36 rounded-r-lg px-3 py-3 text-center">Action</th>
          </tr>
        </thead>
        <tbody>
          {lines.length === 0 && (
            <tr>
              <td colSpan={10} className="px-3 py-12 text-center text-sm text-slate-500">
                <Icon icon="tabler:packages" className="mx-auto mb-2 h-8 w-8 text-emerald-300" />
                No lines yet. Click Add Line to start.
              </td>
            </tr>
          )}

          {lines.map((line, index) => (
            <LineRow
              key={line._stableKey}
              line={line}
              index={index}
              warehouses={warehouses}
              locations={line.warehouse_id ? locationsByWarehouse[line.warehouse_id] : []}
              stock={line.item_id ? stockByItem[line.item_id] : undefined}
              formDisabled={formDisabled}
              money={money}
              showProblems={showProblems}
              h={handlers}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
