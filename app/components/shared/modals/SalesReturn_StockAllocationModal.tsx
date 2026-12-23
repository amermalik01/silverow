// app/components/shared/modals/SalesReturn_StockAllocationModal.tsx
//
// Credit Note "Return Stock Allocation" modal: which shipped batches the returned stock goes
// back into. Same design as the Sales Order / Purchase Order Stock Allocation modals: dark
// green header, KPI tiles, toolbar, table, footer.
//
// How it works
//  - The choices are the batches the sales invoice SHIPPED for this line (location, batch,
//    bin, serial, use-by), with what is left to return from each: shipped minus what other
//    credit notes return (this credit note doesn't count against itself). They are loaded
//    from /api/sales/sales-returns/sales-invoices/{invoice} when the modal opens, so they
//    are there for saved notes too; the invoice line's batches passed in are the fallback.
//  - Only the quantity per batch is chosen. Batch, serial, location and cost come from the
//    shipment row when the note is saved (the old free-text batch / serial / warehouse
//    fields were never stored).
//  - Fully, partly or not allocated can be saved; quantity not allocated comes back without
//    lot details when the stock is received.
//  - Read-only: shows the allocated batches as stored.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";

import NumericTextInput from "@/components/ui/NumericTextInput";
import AllocationKpiTile from "@/app/components/shared/modals/AllocationKpiTile";
import { SalesReturnAllocation } from "@/types/sales-return";

type ReturnAllocationRecord = SalesReturnAllocation;

type Props = {
  open: boolean;
  isReadonly?: boolean;
  onClose: () => void;
  /** The credit note line quantity. */
  targetQuantity: number;
  /** Most the line may return (what is left on the invoice line). */
  maxAllowedQuantity: number;
  itemId: string;
  itemCode: string;
  itemName: string;
  warehouseId: string;
  warehouseName: string;
  uomName?: string;

  /** The invoice line's shipped batches, if already loaded (fallback). */
  originalInvoiceAllocations?: ReturnAllocationRecord[];
  initialAllocations?: ReturnAllocationRecord[];
  onSave: (allocations: ReturnAllocationRecord[]) => void;

  /** The sales invoice (posted sales order) of the credit note. */
  salesInvoiceId?: string | null;
  /** The invoice line this credit note line credits. */
  salesInvoiceLineId?: string | null;
  /** The credit note being edited (its own returns don't reduce what's left). */
  creditNoteId?: string | null;
};

type ShippedBatch = {
  /** The shipment stock row. */
  id: string;
  location_id: string;
  location_name: string;
  batch_no: string;
  bin_code: string;
  serial_no: string;
  expiry_date: string;
  date_received: string;
  shipped: number;
  returned_elsewhere: number;
  available: number;
  unit_cost: number;
  raw: ReturnAllocationRecord;
};

const EPS = 0.000001;
const NONE: ReturnAllocationRecord[] = [];

const inputCls =
  "h-9 w-full rounded-md border px-2 text-right text-sm font-semibold outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-100 disabled:text-slate-400 dark:bg-slate-900 dark:disabled:bg-slate-800";

const fmtDate = (value?: string | null) => {
  if (!value) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(value);
};

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** The shipment row an allocation points to. */
const sourceOf = (a: ReturnAllocationRecord) => String(a.source_allocation_id || a.id || "");

const toBatch = (a: ReturnAllocationRecord): ShippedBatch => {
  // On the invoice line's batches, quantity is what was shipped
  const shipped = Number(a.quantity ?? 0);
  const returned = Number(a.returned_quantity || 0);
  const available = Math.max(0, round6(Number(a.remaining_quantity ?? shipped - returned)));
  return {
    id: sourceOf(a),
    location_id: a.location_id || "",
    location_name: a.location_name || "",
    batch_no: a.batch_no || "",
    bin_code: a.bin_code || "",
    serial_no: a.serial_no || "",
    expiry_date: a.expiry_date || "",
    date_received: a.date_received || "",
    shipped: Math.max(shipped, available + returned),
    returned_elsewhere: returned,
    available,
    unit_cost: Number(a.unit_cost || 0),
    raw: a,
  };
};

export default function SalesReturn_StockAllocationModal({
  open,
  isReadonly = false,
  onClose,
  targetQuantity,
  maxAllowedQuantity,
  itemId,
  itemCode,
  itemName,
  warehouseId,
  warehouseName,
  uomName = "Pcs",
  originalInvoiceAllocations = NONE,
  initialAllocations = NONE,
  onSave,
  salesInvoiceId,
  salesInvoiceLineId,
  creditNoteId,
}: Props) {
  const target = Math.max(0, Number(targetQuantity || 0));
  const lineMax = Number.isFinite(Number(maxAllowedQuantity)) ? Number(maxAllowedQuantity) : target;

  // Shipped batches of the invoice line (fresh from the server when the line is linked)
  const [batches, setBatches] = useState<ShippedBatch[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Quantity per shipment row
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [droppedCount, setDroppedCount] = useState(0);

  // ---------------------------------------------------------------- load the shipped batches
  useEffect(() => {
    if (!open || isReadonly) return;

    // Not linked to an invoice line: use what was passed in (or nothing)
    if (!salesInvoiceId || !salesInvoiceLineId) {
      setBatches(originalInvoiceAllocations.map(toBatch).filter((b) => b.id));
      setLoaded(true);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setLoaded(false);
    setLoadError(null);
    const qs = creditNoteId ? `?credit_note_id=${encodeURIComponent(creditNoteId)}` : "";

    fetch(`/api/sales/sales-returns/sales-invoices/${salesInvoiceId}${qs}`, { signal: controller.signal })
      .then(async (res) => {
        const payload = await res.json().catch(() => ({}));
        if (!res.ok || !payload?.success) throw new Error(payload?.error || "Failed to load the invoiced batches.");
        const line = (payload.data?.lines ?? []).find(
          (l: { id?: string; sales_invoice_line_id?: string }) => String(l.id) === String(salesInvoiceLineId),
        );
        const rows: ReturnAllocationRecord[] = line?.original_invoice_allocations ?? [];
        setBatches(rows.map(toBatch).filter((b) => b.id));
        setLoaded(true);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error("Failed to load invoiced batches", err);
        setLoadError(err instanceof Error ? err.message : "Failed to load the invoiced batches.");
        setBatches([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
    // originalInvoiceAllocations is only the fallback for unlinked lines
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isReadonly, salesInvoiceId, salesInvoiceLineId, creditNoteId]);

  // ---------------------------------------------------------------- saved allocations → form (once per open)
  const syncedRef = useRef(false);
  useEffect(() => {
    if (!open) {
      syncedRef.current = false;
      return;
    }
    if (syncedRef.current || isReadonly || isLoading) return;
    if (!loaded && !loadError) return;

    const map: Record<string, number> = {};
    let dropped = 0;
    for (const alloc of initialAllocations) {
      const qty = Number(alloc.quantity || 0);
      const batch = batches.find((b) => b.id === sourceOf(alloc));
      if (!batch || batch.available <= EPS) {
        if (qty > 0) dropped += 1;
        continue;
      }
      map[batch.id] = round6((map[batch.id] || 0) + Math.min(qty, batch.available));
    }
    setQtyMap(map);
    setDroppedCount(dropped);
    syncedRef.current = true;
  }, [open, isReadonly, isLoading, loaded, loadError, batches, initialAllocations]);

  // ---------------------------------------------------------------- totals
  const totalAllocated = round6(Object.values(qtyMap).reduce((s, q) => s + (q || 0), 0));
  const readonlyTotal = round6(initialAllocations.reduce((s, a) => s + Number(a.quantity || 0), 0));
  const shownTotal = isReadonly ? readonlyTotal : totalAllocated;
  const remaining = round6(target - shownTotal);
  const totalAvailable = round6(batches.reduce((s, b) => s + b.available, 0));
  const overLine = target > lineMax + EPS;

  const setRow = (batch: ShippedBatch, raw: number) => {
    const current = qtyMap[batch.id] || 0;
    const maxForRow = Math.min(batch.available, round6(target - totalAllocated + current));
    let value = Math.max(0, Math.min(Number(raw) || 0, maxForRow));
    if (batch.serial_no) value = Math.floor(value);
    setQtyMap((prev) => {
      const next = { ...prev };
      if (value <= EPS) delete next[batch.id];
      else next[batch.id] = round6(value);
      return next;
    });
  };

  const toggleRow = (batch: ShippedBatch) => {
    if ((qtyMap[batch.id] || 0) > 0) {
      setQtyMap((prev) => {
        const next = { ...prev };
        delete next[batch.id];
        return next;
      });
      return;
    }
    let fill = Math.min(batch.available, Math.max(0, round6(target - totalAllocated)));
    if (batch.serial_no) fill = Math.floor(fill);
    if (fill > EPS) setQtyMap((prev) => ({ ...prev, [batch.id]: round6(fill) }));
  };

  /** Fill the return from the shipped batches in shipment order. */
  const autoAllocate = () => {
    let needed = target;
    const next: Record<string, number> = {};
    for (const batch of batches) {
      if (needed <= EPS) break;
      let qty = Math.min(batch.available, needed);
      if (batch.serial_no) qty = Math.floor(qty);
      if (qty > EPS) {
        next[batch.id] = round6(qty);
        needed = round6(needed - qty);
      }
    }
    setQtyMap(next);
  };

  const allSelected =
    batches.length > 0 && batches.filter((b) => b.available > EPS).every((b) => (qtyMap[b.id] || 0) > 0);

  const save = () => {
    const records: ReturnAllocationRecord[] = [];
    for (const batch of batches) {
      const qty = qtyMap[batch.id] || 0;
      if (qty <= EPS) continue;
      records.push({
        ...batch.raw,
        id: batch.id,
        source_allocation_id: batch.id,
        warehouse_id: batch.raw.warehouse_id || warehouseId,
        warehouse_name: batch.raw.warehouse_name || warehouseName,
        quantity: qty,
        max_returnable_qty: batch.available,
      });
    }
    onSave(records);
  };

  const rowsShownReadonly = useMemo(() => initialAllocations.filter((a) => Number(a.quantity || 0) > 0), [initialAllocations]);

  if (!open) return null;

  const remainingStatus = remaining < -EPS ? "bad" : remaining > EPS ? "warn" : "good";
  // Not after a failed load: saving would wipe the line's allocations
  const canSave = !isReadonly && !isLoading && !loadError && remaining >= -EPS && !overLine;
  const linked = Boolean(salesInvoiceId && salesInvoiceLineId) || originalInvoiceAllocations.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <div className="flex max-h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white text-slate-800 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between bg-emerald-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10">
              <Icon icon="tabler:arrow-back-up" className="text-xl" />
            </span>
            <div>
              {/* Explicit text-white: the global heading colour would override the parent's */}
              <h3 className="flex items-center gap-2 text-base font-semibold text-white">
                Return Stock Allocation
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
              label="Return to Warehouse"
              compactValue
              value={warehouseName || "—"}
              hint={!isReadonly && linked ? `${totalAvailable} ${uomName} returnable` : undefined}
            />
            <AllocationKpiTile
              tone="violet"
              icon="tabler:list-numbers"
              label="Return Quantity"
              value={target}
              unit={uomName}
              hint={Number.isFinite(lineMax) && lineMax !== target ? `${lineMax} left on the invoice` : undefined}
              status={overLine ? "bad" : undefined}
            />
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
          {!isReadonly && batches.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                Enter the quantity coming back into each shipped batch, or fill it automatically.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={autoAllocate}
                  disabled={target <= 0}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
                  title="Fill from the shipped batches in shipment order"
                >
                  <Icon icon="tabler:wand" />
                  Auto Allocate
                </button>
                {totalAllocated > 0 && (
                  <button
                    type="button"
                    onClick={() => setQtyMap({})}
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
          {overLine && !isReadonly && (
            <div className="flex items-center gap-2 rounded-md bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/20 dark:text-rose-400">
              <Icon icon="tabler:alert-triangle" className="text-base" />
              The return quantity ({target}) is more than the {lineMax} {uomName} left to credit on the invoice line.
            </div>
          )}
          {loadError && (
            <div className="flex items-center gap-2 rounded-md bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/20 dark:text-rose-400">
              <Icon icon="tabler:alert-triangle" className="text-base" />
              {loadError}
            </div>
          )}
          {droppedCount > 0 && (
            <div className="flex items-center gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
              <Icon icon="tabler:alert-circle" className="text-base" />
              {droppedCount} allocated batch{droppedCount === 1 ? " has" : "es have"} nothing left to return and{" "}
              {droppedCount === 1 ? "was" : "were"} removed. Save to update the line.
            </div>
          )}
          {!isReadonly && loaded && !linked && (
            <div className="flex items-center gap-2 rounded-md bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-800/40 dark:text-slate-300">
              <Icon icon="tabler:info-circle" className="text-base" />
              This line isn&apos;t linked to a sales invoice line, so there are no shipped batches to return into. The stock
              comes back without batch details when it is received.
            </div>
          )}

          {/* Batch table */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[1000px] text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  {!isReadonly && (
                    <th className="w-10 px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        disabled={!batches.length}
                        onChange={() => (allSelected ? setQtyMap({}) : autoAllocate())}
                        className="h-4 w-4 accent-emerald-700"
                        title="Fill from all shipped batches"
                      />
                    </th>
                  )}
                  <th className="px-3 py-2.5">Storage Location</th>
                  <th className="px-3 py-2.5">Batch No.</th>
                  <th className="px-3 py-2.5">Bin</th>
                  <th className="px-3 py-2.5">Serial No.</th>
                  <th className="px-3 py-2.5">Use By</th>
                  {!isReadonly && (
                    <>
                      <th className="w-24 px-3 py-2.5 text-right">Shipped</th>
                      <th className="w-28 px-3 py-2.5 text-right">Returned</th>
                      <th className="w-28 px-3 py-2.5 text-right">Returnable</th>
                    </>
                  )}
                  <th className="w-36 px-3 py-2.5 text-right">{isReadonly ? "Returned" : "Return"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {isReadonly ? (
                  rowsShownReadonly.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                        No batches allocated on this line.
                      </td>
                    </tr>
                  ) : (
                    rowsShownReadonly.map((a, idx) => (
                      <tr key={`${sourceOf(a)}-${idx}`} className="bg-emerald-50/30 dark:bg-emerald-950/10">
                        <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{a.location_name || "—"}</td>
                        <td className="px-3 py-2 font-mono text-xs">{a.batch_no || "—"}</td>
                        <td className="px-3 py-2 font-mono text-xs">{a.bin_code || "—"}</td>
                        <td className="px-3 py-2 font-mono text-xs">{a.serial_no || "—"}</td>
                        <td className="px-3 py-2">{fmtDate(a.expiry_date)}</td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                          {Number(a.quantity || 0)}
                        </td>
                      </tr>
                    ))
                  )
                ) : isLoading ? (
                  <tr>
                    <td colSpan={10} className="px-3 py-8 text-center text-slate-400">
                      <Icon icon="tabler:loader-2" className="mr-2 inline animate-spin" />
                      Loading the invoiced batches...
                    </td>
                  </tr>
                ) : batches.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-3 py-8 text-center text-slate-400">
                      {linked ? "No shipped batches found for this invoice line." : "No shipped batches to return into."}
                    </td>
                  </tr>
                ) : (
                  batches.map((batch) => {
                    const current = qtyMap[batch.id] || 0;
                    const isAllocated = current > 0;
                    const noneLeft = batch.available <= EPS;
                    const blocked = (remaining <= EPS && !isAllocated) || noneLeft;
                    const maxForRow = Math.min(batch.available, round6(target - totalAllocated + current));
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
                        <td className="px-3 py-2 font-mono text-xs">{batch.bin_code || "—"}</td>
                        <td className="px-3 py-2 font-mono text-xs">{batch.serial_no || "—"}</td>
                        <td className="px-3 py-2">{fmtDate(batch.expiry_date)}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{batch.shipped}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-amber-700 dark:text-amber-400">{batch.returned_elsewhere}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {batch.available}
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
              `${shownTotal} of ${target} ${uomName} allocated to batches.`
            ) : remaining <= EPS ? (
              <>
                <Icon icon="tabler:circle-check-filled" className="text-emerald-600" />
                The return quantity is fully allocated.
              </>
            ) : shownTotal > 0 ? (
              `${remaining} ${uomName} not allocated: it comes back without batch details when received.`
            ) : (
              "Nothing allocated: the stock comes back without batch details when received."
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
