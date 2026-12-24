// app/components/shared/modals/SO_StockAllocationModal.tsx
//
// Sales Order stock allocation (reservation) modal. Same design as the Purchase Order
// Stock Allocation modal: dark green header, KPI tiles, toolbar, table, footer.
//
// How it works
//  - The batch list comes from /api/sales/sales-orders/available-batches: received stock of
//    the item in the line's warehouse, minus debit note returns and minus what OTHER sales
//    orders reserved, sorted first-expiry-first (FEFO). This order's saved reservations
//    don't count against it (they are being edited here).
//  - Stock that OTHER LINES of this order hold right now (`reservedByOtherLines`, saved or
//    not) is taken off each batch's available quantity, so two lines can't reserve the same
//    stock (the save would refuse it).
//  - Read-only (posted order or a line that shipped): shows the reserved batches as stored,
//    without loading the batch list.
//  - A line can be saved fully reserved, partly reserved or with nothing reserved; the
//    quantity not reserved goes out first-in-first-out when the stock is dispatched.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";

import NumericTextInput from "@/components/ui/NumericTextInput";
import AllocationKpiTile from "@/app/components/shared/modals/AllocationKpiTile";

export type SO_StockAllocationRecord = {
  id?: string;
  source_allocation_id: string;

  inbound_entry_id?: string | null;

  location_id: string;
  location_name: string;

  expiry_date?: string;
  date_received?: string;
  prod_date?: string;

  batch_no?: string;
  bin_code?: string;
  serial_no?: string;

  quantity: number;
  available_qty?: number;

  unit_cost?: number;

  /** Stock already shipped on the line (view only) */
  is_shipped?: boolean;
};

type RawStockBatch = {
  id?: string;
  source_allocation_id: string;
  inbound_entry_id?: string | null;

  location_id: string;
  location_name: string;

  expiry_date?: string;
  date_received?: string;
  prod_date?: string;

  batch_no?: string;
  bin_code?: string;
  serial_no?: string;

  available_qty?: number;
  available_quantity?: number;

  unit_cost?: number | string | null;
};

type AvailableStockBatch = {
  /** The source stock row (inventory allocation) id. */
  id: string;
  source_allocation_id: string;

  inbound_entry_id?: string | null;

  location_id: string;
  location_name: string;

  expiry_date?: string;
  date_received?: string;
  prod_date?: string;

  batch_no?: string;
  bin_code?: string;
  serial_no?: string;

  /** Available for this line (other orders and other lines of this order taken off). */
  available_qty: number;
  /** Held by other lines of this order. */
  held_by_other_lines: number;
  unit_cost?: number;
};

type Props = {
  open: boolean;
  isReadonly?: boolean;
  onClose: () => void;
  onSave: (allocations: SO_StockAllocationRecord[]) => void;
  targetQuantity: number;
  itemId?: string;
  itemCode: string;
  itemName: string;
  warehouseId?: string;
  warehouseName: string;
  uomName?: string;
  initialAllocations?: SO_StockAllocationRecord[];
  salesOrderId?: string;
  /**
   * Other documents using this modal (item journal, …): extra query parameters for the
   * available-stock request, e.g. { journal_id } so the document's own holds stay available.
   */
  stockQueryParams?: Record<string, string>;
  /** Shown in the header badge instead of the default title. */
  title?: string;
  /** Quantity per source stock row held by the other lines of this order. */
  reservedByOtherLines?: Record<string, number>;
};

const EPS = 0.000001;
const NO_ALLOCATIONS: SO_StockAllocationRecord[] = [];
const NO_RESERVATIONS: Record<string, number> = {};

const inputCls =
  "h-9 w-full rounded-md border px-2 text-right text-sm font-semibold outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-100 disabled:text-slate-400 dark:bg-slate-900 dark:disabled:bg-slate-800";

/** "2026-12-21" / ISO → "21/12/2026" (no time-zone shift). */
const fmtDate = (value?: string | null) => {
  if (!value) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(value);
};

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export default function SO_StockAllocationModal({
  open,
  isReadonly = false,
  onClose,
  onSave,
  targetQuantity,
  itemId,
  itemCode,
  itemName,
  warehouseId,
  warehouseName,
  uomName = "Pcs",
  initialAllocations = NO_ALLOCATIONS,
  salesOrderId,
  stockQueryParams,
  title = "Stock Allocation",
  reservedByOtherLines = NO_RESERVATIONS,
}: Props) {
  const extraParams = stockQueryParams ? JSON.stringify(stockQueryParams) : "";
  const [rawBatches, setRawBatches] = useState<RawStockBatch[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Quantity per source stock row
  const [allocationsMap, setAllocationsMap] = useState<Record<string, number>>({});
  // Saved reservations whose stock is no longer available (shown as a warning)
  const [droppedCount, setDroppedCount] = useState(0);

  const target = Math.max(0, Number(targetQuantity || 0));

  // ---------------------------------------------------------------- load the batch list
  useEffect(() => {
    if (!open || isReadonly || !itemId || !warehouseId) return;

    const controller = new AbortController();
    setIsLoading(true);
    setLoaded(false);
    setLoadError(null);

    const params = new URLSearchParams({ item_id: itemId, warehouse_id: warehouseId });
    if (salesOrderId) params.set("sales_order_id", salesOrderId);
    if (extraParams) {
      for (const [k, v] of Object.entries(JSON.parse(extraParams) as Record<string, string>)) if (v) params.set(k, v);
    }

    fetch(`/api/sales/sales-orders/available-batches?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload?.error || "Failed to load the available stock.");
        setRawBatches(payload.data ?? []);
        setLoaded(true);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error("Failed to load available stock batches", err);
        setLoadError(err instanceof Error ? err.message : "Failed to load the available stock.");
        setRawBatches([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [open, isReadonly, itemId, warehouseId, salesOrderId, extraParams]);

  // Batches with what other lines of this order hold taken off
  const availableBatches = useMemo<AvailableStockBatch[]>(
    () =>
      rawBatches.map((b, idx) => {
        const id = String(b.source_allocation_id || b.id || `batch_${idx}`);
        const held = Number(reservedByOtherLines[id] || 0);
        return {
          id,
          source_allocation_id: id,
          inbound_entry_id: b.inbound_entry_id ?? undefined,
          location_id: b.location_id,
          location_name: b.location_name,
          date_received: b.date_received,
          prod_date: b.prod_date,
          expiry_date: b.expiry_date,
          batch_no: b.batch_no,
          bin_code: b.bin_code,
          serial_no: b.serial_no,
          available_qty: Math.max(0, round6(Number(b.available_quantity ?? b.available_qty ?? 0) - held)),
          held_by_other_lines: held,
          unit_cost: Number(b.unit_cost ?? 0),
        };
      }),
    [rawBatches, reservedByOtherLines],
  );

  // ---------------------------------------------------------------- saved reservations → form (once per open)
  const syncedRef = useRef(false);
  useEffect(() => {
    if (!open) {
      syncedRef.current = false;
      return;
    }
    if (syncedRef.current || isReadonly || isLoading) return;
    if (!loaded && !loadError) return; // wait for the batch list

    const map: Record<string, number> = {};
    let dropped = 0;
    for (const alloc of initialAllocations) {
      const batch = availableBatches.find((b) => b.source_allocation_id === alloc.source_allocation_id);
      const qty = Number(alloc.quantity || 0);
      if (!batch || batch.available_qty <= EPS) {
        if (qty > 0) dropped += 1;
        continue;
      }
      map[batch.id] = Math.min(qty, batch.available_qty);
    }
    setAllocationsMap(map);
    setDroppedCount(dropped);
    syncedRef.current = true;
  }, [open, isReadonly, isLoading, loaded, loadError, availableBatches, initialAllocations]);

  // ---------------------------------------------------------------- totals
  const totalAllocated = round6(Object.values(allocationsMap).reduce((sum, qty) => sum + (qty || 0), 0));
  const readonlyTotal = round6(initialAllocations.reduce((sum, a) => sum + Number(a.quantity || 0), 0));
  const shownTotal = isReadonly ? readonlyTotal : totalAllocated;
  const remaining = round6(target - shownTotal);
  const totalAvailable = round6(availableBatches.reduce((sum, b) => sum + b.available_qty, 0));

  // ---------------------------------------------------------------- edits
  const setRow = (batch: AvailableStockBatch, rawVal: number) => {
    const current = allocationsMap[batch.id] || 0;
    const maxForRow = Math.min(batch.available_qty, round6(target - totalAllocated + current));
    let value = Math.max(0, Math.min(Number(rawVal) || 0, maxForRow));
    if (batch.serial_no) value = Math.floor(value); // one serial number = whole units
    setAllocationsMap((prev) => {
      const next = { ...prev };
      if (value <= EPS) delete next[batch.id];
      else next[batch.id] = round6(value);
      return next;
    });
  };

  const toggleRow = (batch: AvailableStockBatch) => {
    if ((allocationsMap[batch.id] || 0) > 0) {
      setAllocationsMap((prev) => {
        const next = { ...prev };
        delete next[batch.id];
        return next;
      });
      return;
    }
    const fill = Math.min(batch.available_qty, Math.max(0, round6(target - totalAllocated)));
    if (fill > EPS) setAllocationsMap((prev) => ({ ...prev, [batch.id]: round6(fill) }));
  };

  /** Fill the line from the batches in the given order. */
  const autoAllocate = (batches: AvailableStockBatch[]) => {
    let needed = target;
    const next: Record<string, number> = {};
    for (const batch of batches) {
      if (needed <= EPS) break;
      let qty = Math.min(batch.available_qty, needed);
      if (batch.serial_no) qty = Math.floor(qty);
      if (qty > EPS) {
        next[batch.id] = round6(qty);
        needed = round6(needed - qty);
      }
    }
    setAllocationsMap(next);
  };

  // The API returns the batches first-expiry-first, then oldest received first
  const allocateFefo = () => autoAllocate(availableBatches);
  const allocateLargestFirst = () => autoAllocate([...availableBatches].sort((a, b) => b.available_qty - a.available_qty));

  const allSelected =
    availableBatches.length > 0 &&
    availableBatches.filter((b) => b.available_qty > EPS).every((b) => (allocationsMap[b.id] || 0) > 0);

  const save = () => {
    const records: SO_StockAllocationRecord[] = [];
    for (const batch of availableBatches) {
      const qty = allocationsMap[batch.id] || 0;
      if (qty <= EPS) continue;
      records.push({
        source_allocation_id: batch.source_allocation_id,
        inbound_entry_id: batch.inbound_entry_id,
        location_id: batch.location_id,
        location_name: batch.location_name,
        date_received: batch.date_received,
        prod_date: batch.prod_date,
        expiry_date: batch.expiry_date,
        batch_no: batch.batch_no,
        bin_code: batch.bin_code,
        serial_no: batch.serial_no,
        quantity: qty,
        available_qty: batch.available_qty,
        unit_cost: batch.unit_cost,
      });
    }
    onSave(records);
    onClose();
  };

  if (!open) return null;

  const remainingStatus = remaining < -EPS ? "bad" : remaining > EPS ? "warn" : "good";
  // Not after a failed load: saving would wipe the line's reservations
  const canSave = !isReadonly && !isLoading && !loadError && remaining >= -EPS;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <div className="flex max-h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white text-slate-800 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between bg-emerald-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10">
              <Icon icon="tabler:building-warehouse" className="text-xl" />
            </span>
            <div>
              {/* Explicit text-white: the global heading colour would override the parent's */}
              <h3 className="flex items-center gap-2 text-base font-semibold text-white">
                {title}
                {isReadonly && (
                  <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-medium text-emerald-50">View only</span>
                )}
              </h3>
              <p className="text-xs text-emerald-100">
                {itemCode}
                {itemName ? ` · ${itemName}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md text-white/80 transition hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <Icon icon="tabler:x" className="text-lg" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {/* Summary: same colour scheme as the dashboard KPI cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <AllocationKpiTile
              tone="emerald"
              icon="tabler:package"
              label="Item"
              compactValue
              title={`${itemCode} - ${itemName}`}
              value={itemCode || "—"}
              hint={itemName || undefined}
            />
            <AllocationKpiTile
              tone="sky"
              icon="tabler:building-warehouse"
              label="Warehouse"
              compactValue
              value={warehouseName || "—"}
              hint={!isReadonly ? `${totalAvailable} ${uomName} available` : undefined}
            />
            <AllocationKpiTile tone="violet" icon="tabler:list-numbers" label="Line Quantity" value={target} unit={uomName} />
            <AllocationKpiTile
              tone="rose"
              icon="tabler:hourglass-high"
              label="Left to Allocate"
              value={Math.max(0, remaining)}
              unit={uomName}
              status={remainingStatus}
              hint={remaining < -EPS ? `${Math.abs(remaining)} over` : undefined}
            />
            <AllocationKpiTile tone="emerald" icon="tabler:circle-check" label="Allocated" value={shownTotal} unit={uomName} />
          </div>

          {/* Toolbar */}
          {!isReadonly && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                Enter the quantity to reserve from each batch, or fill the line automatically.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={allocateFefo}
                  disabled={!availableBatches.length || target <= 0}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
                  title="Earliest use-by date first, then oldest stock"
                >
                  <Icon icon="tabler:calendar-time" />
                  Auto Allocate (FEFO)
                </button>
                <button
                  type="button"
                  onClick={allocateLargestFirst}
                  disabled={!availableBatches.length || target <= 0}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  title="Fewest batches: the largest quantities first"
                >
                  <Icon icon="tabler:sort-descending-numbers" className="text-emerald-700" />
                  Largest First
                </button>
                {totalAllocated > 0 && (
                  <button
                    type="button"
                    onClick={() => setAllocationsMap({})}
                    className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50"
                  >
                    <Icon icon="tabler:eraser" />
                    Clear All
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Messages */}
          {loadError && (
            <div className="flex items-center gap-2 rounded-md bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/20 dark:text-rose-400">
              <Icon icon="tabler:alert-triangle" className="text-base" />
              {loadError}
            </div>
          )}
          {droppedCount > 0 && (
            <div className="flex items-center gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
              <Icon icon="tabler:alert-circle" className="text-base" />
              {droppedCount} reserved batch{droppedCount === 1 ? " has" : "es have"} no stock left and {droppedCount === 1 ? "was" : "were"} removed. Save to update the line.
            </div>
          )}

          {/* Stock table */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[1000px] text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  {!isReadonly && (
                    <th className="w-10 px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        disabled={!availableBatches.length}
                        onChange={() => (allSelected ? setAllocationsMap({}) : allocateFefo())}
                        className="h-4 w-4 accent-emerald-700"
                        title="Fill from all batches (first expiry first)"
                      />
                    </th>
                  )}
                  <th className="px-3 py-2.5">Storage Location</th>
                  <th className="px-3 py-2.5">Batch No.</th>
                  <th className="px-3 py-2.5">Serial No.</th>
                  <th className="px-3 py-2.5">Received</th>
                  <th className="px-3 py-2.5">Use By</th>
                  {!isReadonly && <th className="w-28 px-3 py-2.5 text-right">Available</th>}
                  <th className="w-36 px-3 py-2.5 text-right">{isReadonly ? "Quantity" : "Allocate"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {isReadonly ? (
                  initialAllocations.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                        No stock allocated or shipped on this line.
                      </td>
                    </tr>
                  ) : (
                    initialAllocations.map((a, idx) => (
                      <tr key={`${a.source_allocation_id}-${idx}`} className="bg-emerald-50/30 dark:bg-emerald-950/10">
                        <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                          {a.location_name || "—"}
                          {a.is_shipped && (
                            <span className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/40 dark:text-sky-200">
                              Shipped
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs">{a.batch_no || "—"}</td>
                        <td className="px-3 py-2 font-mono text-xs">{a.serial_no || "—"}</td>
                        <td className="px-3 py-2">{fmtDate(a.date_received)}</td>
                        <td className="px-3 py-2">{fmtDate(a.expiry_date)}</td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                          {Number(a.quantity || 0)}
                        </td>
                      </tr>
                    ))
                  )
                ) : isLoading ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                      <Icon icon="tabler:loader-2" className="mr-2 inline animate-spin" />
                      Loading available stock...
                    </td>
                  </tr>
                ) : availableBatches.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                      No available stock for this item in {warehouseName || "this warehouse"}.
                    </td>
                  </tr>
                ) : (
                  availableBatches.map((batch) => {
                    const current = allocationsMap[batch.id] || 0;
                    const isAllocated = current > 0;
                    const noneLeft = batch.available_qty <= EPS;
                    const blocked = (remaining <= EPS && !isAllocated) || noneLeft;
                    const maxForRow = Math.min(batch.available_qty, round6(target - totalAllocated + current));

                    return (
                      <tr
                        key={batch.id}
                        className={
                          isAllocated
                            ? "bg-emerald-50/40 dark:bg-emerald-950/10"
                            : noneLeft
                              ? "bg-slate-50/60 text-slate-400 dark:bg-slate-800/20"
                              : "hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        }
                      >
                        <td className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={isAllocated}
                            disabled={blocked && !isAllocated}
                            onChange={() => toggleRow(batch)}
                            className="h-4 w-4 accent-emerald-700 disabled:opacity-40"
                          />
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{batch.location_name || "—"}</td>
                        <td className="px-3 py-2 font-mono text-xs">{batch.batch_no || "—"}</td>
                        <td className="px-3 py-2 font-mono text-xs">{batch.serial_no || "—"}</td>
                        <td className="px-3 py-2">{fmtDate(batch.date_received)}</td>
                        <td className="px-3 py-2">{fmtDate(batch.expiry_date)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">{batch.available_qty}</span>
                          {batch.held_by_other_lines > 0 && (
                            <span
                              className="block text-[11px] text-amber-700 dark:text-amber-400"
                              title="Reserved by other lines of this document"
                            >
                              {batch.held_by_other_lines} on other lines
                            </span>
                          )}
                        </td>
                        <td className="p-2">
                          <NumericTextInput
                            value={current}
                            allowDecimals={!batch.serial_no}
                            min="0"
                            max={String(maxForRow)}
                            disabled={blocked && !isAllocated}
                            onChange={(val) => setRow(batch, Number(val))}
                            className={`${inputCls} ${
                              isAllocated
                                ? "border-emerald-400 bg-white text-emerald-800 dark:border-emerald-700 dark:text-emerald-300"
                                : "border-slate-300 bg-white dark:border-slate-700"
                            }`}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <p className={`flex items-center gap-1.5 text-xs ${remaining > EPS && shownTotal > 0 ? "text-amber-700 dark:text-amber-400" : "text-slate-500"}`}>
            {isReadonly ? (
              `${shownTotal} of ${target} ${uomName} reserved.`
            ) : remaining <= EPS ? (
              <>
                <Icon icon="tabler:circle-check-filled" className="text-emerald-600" />
                The line quantity is fully allocated.
              </>
            ) : shownTotal > 0 ? (
              `${remaining} ${uomName} not reserved: it goes out first-in-first-out when dispatched.`
            ) : (
              "Nothing reserved: the stock goes out first-in-first-out when dispatched."
            )}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              {isReadonly ? "Close" : "Cancel"}
            </button>
            {!isReadonly && (
              <button
                type="button"
                onClick={save}
                disabled={!canSave}
                className="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                Save Allocation
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
