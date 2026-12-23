// app/components/shared/modals/StockDeAllocationModal.tsx

"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import { useLoader } from "@/app/context/LoaderContext";
import NumericTextInput from "@/components/ui/NumericTextInput";
import AllocationKpiTile from "@/app/components/shared/modals/AllocationKpiTile";

export interface StockDeAllocationRecord {
  id: string;

  source_allocation_id?: string;

  purchase_order_line_id?: string;
  purchase_invoice_line_id?: string;
  debit_note_line_id?: string;

  inbound_entry_id?: string;

  itemId?: string;
  warehouseId?: string;

  batch_no?: string;
  bin_code?: string;
  serial_no?: string | null;

  expiry_date?: string;
  prod_date?: string;

  location_id?: string;
  location_name?: string;

  allocated_quantity: number;
  returned_quantity: number;

  return_quantity: number;
  available_quantity: number;

  unit_cost: number;

  available_quantity_for_edit?: number | string;

  original_quantity?: number | string;
  already_returned_before_this_dn?: number | string;

  date_received?: string;
  received_at?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;

  requiredQuantity?: number;

  itemId?: string;
  warehouseId?: string;

  purchaseOrderLineId?: string;
  purchaseInvoiceLineId?: string;
  debitNoteLineId?: string;

  itemCode?: string;
  itemName?: string;
  warehouseName?: string;

  initialAllocations?: StockDeAllocationRecord[];

  /** View only (posted / read-only notes): shows the returned stock, no editing. */
  isReadonly?: boolean;

  onSave: (deAllocations: StockDeAllocationRecord[]) => void;
}

interface DBAllocationRecord {
  id: string;

  source_allocation_id?: string;

  purchase_order_line_id?: string;
  purchase_invoice_line_id?: string;
  debit_note_line_id?: string;

  inbound_entry_id?: string;

  // itemId?: string;
  // warehouseId?: string;

  batch_no?: string;
  bin_code?: string;
  serial_no?: string;

  expiry_date?: string;
  date_received?: string;
  prod_date?: string;

  location_id?: string;
  location_name?: string;

  allocated_quantity?: string | number;
  returned_quantity: number;

  return_quantity: number;
  available_quantity: number;

  unit_cost?: string | number;
}

const toNumber = (value: unknown): number => {
  const number = Number(value);

  return Number.isFinite(number) ? number : 0;
};

const normalizeAllocation = (
  allocation: Partial<StockDeAllocationRecord>,
): StockDeAllocationRecord => {
  const allocated = toNumber(
    allocation.allocated_quantity ??
      (allocation as Record<string, unknown>).received_quantity,
  );
  const returned = toNumber(allocation.returned_quantity);
  const available =
    allocation.available_quantity !== undefined
      ? toNumber(allocation.available_quantity)
      : Math.max(0, allocated - returned);

  return {
    id: allocation.id || crypto.randomUUID(),
    source_allocation_id: allocation.source_allocation_id || allocation.id,

    purchase_order_line_id: allocation.purchase_order_line_id,
    purchase_invoice_line_id: allocation.purchase_invoice_line_id,
    debit_note_line_id: allocation.debit_note_line_id,

    inbound_entry_id: allocation.inbound_entry_id,

    batch_no: allocation.batch_no || "",
    bin_code: allocation.bin_code || "",
    serial_no: allocation.serial_no || "",

    expiry_date: allocation.expiry_date
      ? String(allocation.expiry_date).split("T")[0]
      : "",

    location_id: allocation.location_id || "",
    location_name: allocation.location_name || "",

    allocated_quantity: allocated,
    returned_quantity: returned,

    available_quantity: available,
    return_quantity: toNumber(allocation.return_quantity),

    unit_cost: toNumber(allocation.unit_cost),
  };
};

export default function StockDeAllocationModal({
  open,
  onClose,

  requiredQuantity = 0,

  purchaseOrderLineId,
  purchaseInvoiceLineId,
  debitNoteLineId,

  itemId,
  warehouseId,

  itemCode = "",
  itemName = "",
  warehouseName = "",

  initialAllocations,

  isReadonly = false,

  onSave,
}: Props) {
  const { show, hide } = useLoader();

  const cleanRequiredQty = useMemo(
    () => toNumber(requiredQuantity),
    [requiredQuantity],
  );

  const [loading, setLoading] = useState(false);
  const [allocations, setAllocations] = useState<StockDeAllocationRecord[]>([]);

  const loadedRequestKeyRef = useRef<string | null>(null);
  const activeRequestKeyRef = useRef<string | null>(null);

  const allocationRequestKey = useMemo(() => {
    return [
      debitNoteLineId || "",
      purchaseInvoiceLineId || "",
      purchaseOrderLineId || "",
      itemId || "",
      warehouseId || "",
      cleanRequiredQty,
    ].join("|");
  }, [
    debitNoteLineId,
    purchaseInvoiceLineId,
    purchaseOrderLineId,
    itemId,
    warehouseId,
    cleanRequiredQty,
  ]);

  const allocationReference = useMemo(() => {
    if (debitNoteLineId)
      return { type: "debit_note_line_id", id: debitNoteLineId };
    if (purchaseInvoiceLineId)
      return { type: "purchase_invoice_line_id", id: purchaseInvoiceLineId };
    if (purchaseOrderLineId)
      return { type: "purchase_order_line_id", id: purchaseOrderLineId };
    if (itemId && warehouseId)
      return { type: "item_warehouse", id: `${itemId}-${warehouseId}` };
    return null;
  }, [
    debitNoteLineId,
    purchaseInvoiceLineId,
    purchaseOrderLineId,
    itemId,
    warehouseId,
  ]);

  useEffect(() => {
    if (!open) {
      setLoading(false);
      activeRequestKeyRef.current = null;
      loadedRequestKeyRef.current = null;
      return;
    }

    if (initialAllocations && initialAllocations.length > 0) {
      setAllocations(initialAllocations.map(normalizeAllocation));
      loadedRequestKeyRef.current = allocationRequestKey;
      return;
    }

    // if (initialAllocations !== undefined) {
    //   setAllocations([]);
    // }

    if (!allocationReference) {
      console.warn(
        "[StockDeAllocationModal] No line or item reference supplied.",
      );
      return;
    }

    if (
      loadedRequestKeyRef.current === allocationRequestKey ||
      activeRequestKeyRef.current === allocationRequestKey
    ) {
      return;
    }

    activeRequestKeyRef.current = allocationRequestKey;
    const controller = new AbortController();
    let cancelled = false;

    const loadAllocations = async () => {
      try {
        setLoading(true);
        show("Fetching Stock Allocations...");

        const queryParams = new URLSearchParams();
        if (debitNoteLineId)
          queryParams.set("debit_note_line_id", debitNoteLineId);
        if (itemId) queryParams.set("item_id", itemId);
        if (warehouseId) queryParams.set("warehouse_id", warehouseId);
        if (purchaseInvoiceLineId)
          queryParams.set("purchase_invoice_line_id", purchaseInvoiceLineId);
        if (purchaseOrderLineId)
          queryParams.set("purchase_order_line_id", purchaseOrderLineId);

        const response = await fetch(
          `/api/debit-notes/inventory-allocations?${queryParams.toString()}`,
          // { signal: controller.signal },
        );

        if (!response.ok) {
          throw new Error(`Allocation API status ${response.status}`);
        }

        const payload = await response.json();

        if (cancelled || controller.signal.aborted) return;

        if (!payload?.success || !Array.isArray(payload?.data)) {
          setAllocations([]);
          loadedRequestKeyRef.current = allocationRequestKey;
          return;
        }

        // const mappedAllocations: StockDeAllocationRecord[] = payload.data.map(
        //   (item: DBAllocationRecord) =>
        //     normalizeAllocation(item as Partial<StockDeAllocationRecord> & Record<string, unknown>)
        // );

        const mappedAllocations: StockDeAllocationRecord[] =
          payload.data.map(normalizeAllocation);

        console.log(
          "[StockDeAllocationModal] Normalized allocations:",
          mappedAllocations,
        );

        setAllocations(mappedAllocations);

        loadedRequestKeyRef.current = allocationRequestKey;
      } catch (error: unknown) {
        if (error instanceof Error && error.name === "AbortError") return;
        if (cancelled) return;
        console.error("[StockDeAllocationModal] Fetch error:", error);
        toast.error("Could not fetch stock allocations.");
        loadedRequestKeyRef.current = null;
      } finally {
        if (activeRequestKeyRef.current === allocationRequestKey) {
          activeRequestKeyRef.current = null;
        }
        if (!cancelled) {
          setLoading(false);
          hide();
        }
      }
    };

    loadAllocations();

    return () => {
      cancelled = true;
      controller.abort();
      if (activeRequestKeyRef.current === allocationRequestKey) {
        activeRequestKeyRef.current = null;
      }
      hide();
    };
  }, [
    open,
    allocationRequestKey,
    allocationReference,
    initialAllocations,
    debitNoteLineId,
    purchaseInvoiceLineId,
    purchaseOrderLineId,
    itemId,
    warehouseId,
    cleanRequiredQty,
    show,
    hide,
  ]);

  const currentTotalReturn = allocations.reduce(
    (sum, row) => sum + toNumber(row.return_quantity),
    0,
  );

  const variance = currentTotalReturn - cleanRequiredQty;
  const isValidAllocation = cleanRequiredQty > 0 && Math.abs(variance) < 0.0001;
  const qtyRemainingToReturn = cleanRequiredQty - currentTotalReturn;

  const handleQuantityChange = (index: number, value: string | number) => {
    const numericValue = toNumber(value);

    setAllocations((previous) => {
      const updated = [...previous];
      const row = updated[index];
      if (!row) return previous;

      const maxAllowed = toNumber(row.available_quantity);

      if (numericValue < 0) {
        toast.error("Return quantity cannot be negative.");
        return previous;
      }

      if (numericValue > maxAllowed) {
        toast.error(
          `Cannot return more than available quantity (${maxAllowed}).`,
        );
        return previous;
      }

      const otherRowsTotal = updated.reduce((sum, alloc, idx) => {
        return idx === index ? sum : sum + toNumber(alloc.return_quantity);
      }, 0);

      if (otherRowsTotal + numericValue > cleanRequiredQty) {
        const allowed = Math.max(0, cleanRequiredQty - otherRowsTotal);
        toast.error(`Only ${allowed} item(s) can be returned on this line.`);
        return previous;
      }

      updated[index] = { ...row, return_quantity: numericValue };
      return updated;
    });
  };
  const handleResetRow = (index: number) => {
    setAllocations((previous) => {
      const updated = [...previous];

      if (!updated[index]) {
        return previous;
      }

      updated[index] = {
        ...updated[index],
        return_quantity: 0,
      };

      return updated;
    });
  };

  const handleCommitSave = () => {
    if (cleanRequiredQty <= 0) {
      toast.error("Return quantity must be greater than zero.");
      return;
    }

    if (allocations.length === 0) {
      toast.error("No existing stock allocations were found.");
      return;
    }

    if (!isValidAllocation) {
      if (currentTotalReturn < cleanRequiredQty) {
        toast.error(
          `De-allocation incomplete. ${qtyRemainingToReturn} remaining.`,
        );
      } else {
        toast.error(`Return quantity exceeds required quantity.`);
      }
      return;
    }

    const validDeAllocations = allocations
      .filter((a) => toNumber(a.return_quantity) > 0)
      .map((a) => ({
        ...a,
        id: a.source_allocation_id || a.id,
        return_quantity: toNumber(a.return_quantity),
        allocated_quantity: toNumber(a.allocated_quantity),
        returned_quantity: toNumber(a.returned_quantity),
        available_quantity: toNumber(a.available_quantity),
        unit_cost: toNumber(a.unit_cost),
      }));

    onSave(validDeAllocations);
  };

  if (!open) return null;

  const inputCls =
    "h-9 w-full rounded-md border px-2 text-right text-sm font-semibold outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-100 disabled:text-slate-400 dark:bg-slate-900 dark:disabled:bg-slate-800";
  const remainingStatus = qtyRemainingToReturn < 0 ? "bad" : qtyRemainingToReturn !== 0 ? "warn" : "good";
  // View mode lists only the batches stock was returned from
  const visibleRows = allocations
    .map((row, idx) => ({ row, idx }))
    .filter(({ row }) => !isReadonly || toNumber(row.return_quantity) > 0);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/40 p-4">
      <div className="flex max-h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white text-slate-800 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between bg-emerald-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10">
              <Icon icon="tabler:truck-return" className="text-xl" />
            </span>
            <div>
              {/* Explicit text-white: the global heading colour would override the parent's */}
              <h3 className="flex items-center gap-2 text-base font-semibold text-white">
                Stock De-Allocation
                {isReadonly && (
                  <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-medium text-emerald-50">View only</span>
                )}
              </h3>
              <p className="text-xs text-emerald-100">
                {itemCode}
                {itemName ? ` · ${itemName}` : ""}
                {!itemCode && !itemName ? "Select the quantity to return from the received stock." : ""}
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
            <AllocationKpiTile tone="sky" icon="tabler:building-warehouse" label="Warehouse" compactValue value={warehouseName || "—"} />
            <AllocationKpiTile tone="violet" icon="tabler:list-numbers" label="Required Return Qty." value={cleanRequiredQty} />
            <AllocationKpiTile
              tone="rose"
              icon="tabler:hourglass-high"
              label="Qty. Remaining"
              value={Math.max(0, qtyRemainingToReturn)}
              status={remainingStatus}
              hint={qtyRemainingToReturn < 0 ? `${Math.abs(qtyRemainingToReturn)} over` : undefined}
            />
            <AllocationKpiTile tone="emerald" icon="tabler:truck-return" label="Returning Total" value={currentTotalReturn} />
          </div>

          <p className="text-xs text-slate-500">
            {isReadonly
              ? "Stock returned to the supplier on this line, by received batch."
              : "Enter the quantity to return against each received batch. Only stock not yet returned can be selected."}
          </p>

          {/* Received stock */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[1000px] text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="w-56 px-3 py-2.5">Storage Location</th>
                  <th className="px-3 py-2.5">Batch / Lot</th>
                  <th className="px-3 py-2.5">Bin</th>
                  <th className="px-3 py-2.5">Serial No.</th>
                  <th className="w-32 px-3 py-2.5">Use By</th>
                  <th className="w-24 px-3 py-2.5 text-right">Original</th>
                  <th className="w-32 px-3 py-2.5 text-right">Already Returned</th>
                  <th className="w-24 px-3 py-2.5 text-right">Available</th>
                  <th className="w-32 px-3 py-2.5 text-right">Return</th>
                  {!isReadonly && <th className="w-16 px-3 py-2.5 text-center">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={10} className="px-3 py-8 text-center text-slate-400">
                      <Icon icon="tabler:loader-2" className="mr-2 inline animate-spin" />
                      Loading allocations...
                    </td>
                  </tr>
                ) : visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-3 py-8 text-center text-slate-400">
                      {isReadonly
                        ? "No de-allocated stock on this line."
                        : "No available stock allocations found for this item."}
                    </td>
                  </tr>
                ) : (
                  visibleRows.map(({ row, idx }) => (
                    <tr
                      key={row.id}
                      className={
                        row.return_quantity > 0
                          ? "bg-emerald-50/40 dark:bg-emerald-950/10"
                          : "hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      }
                    >
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{row.location_name || "—"}</td>
                      <td className="px-3 py-2 font-mono text-xs">{row.batch_no || "—"}</td>
                      <td className="px-3 py-2 font-mono text-xs">{row.bin_code || "—"}</td>
                      <td className="px-3 py-2 font-mono text-xs">{row.serial_no || "—"}</td>
                      <td className="px-3 py-2">{row.expiry_date || "—"}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{row.allocated_quantity}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-amber-700 dark:text-amber-400">{row.returned_quantity}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {row.available_quantity}
                      </td>
                      {isReadonly ? (
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                          {row.return_quantity}
                        </td>
                      ) : (
                      <td className="p-2">
                        <NumericTextInput
                          value={row.return_quantity}
                          allowDecimals={false}
                          min="0"
                          max={row.available_quantity}
                          disabled={loading}
                          onChange={(value) => handleQuantityChange(idx, value)}
                          className={`${inputCls} ${
                            row.return_quantity > 0
                              ? "border-emerald-400 bg-white text-emerald-800 dark:border-emerald-700 dark:text-emerald-300"
                              : "border-slate-300 bg-white dark:border-slate-700"
                          }`}
                        />
                      </td>
                      )}
                      {!isReadonly && (
                      <td className="px-3 py-2 text-center">
                        {row.return_quantity > 0 ? (
                          <button
                            type="button"
                            onClick={() => handleResetRow(idx)}
                            disabled={loading}
                            className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                            title="Reset return quantity"
                          >
                            <Icon icon="tabler:arrow-back-up" className="text-base" />
                          </button>
                        ) : (
                          <span className="text-slate-300 dark:text-slate-700">—</span>
                        )}
                      </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Validation */}
          {!isReadonly &&
            allocations.length > 0 &&
            (isValidAllocation ? (
              <div className="flex items-center gap-2 rounded-md bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400">
                <Icon icon="tabler:circle-check" className="text-base" />
                Return quantity is fully allocated. Ready to save.
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-md bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/20 dark:text-rose-400">
                <Icon icon="tabler:alert-triangle" className="text-base" />
                {currentTotalReturn < cleanRequiredQty
                  ? `Select ${qtyRemainingToReturn} more item(s) to complete the return.`
                  : `Remove ${Math.abs(qtyRemainingToReturn)} item(s) from the return quantity.`}
              </div>
            ))}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="text-xs text-slate-500">
            {isReadonly
              ? `${currentTotalReturn} returned from ${visibleRows.length} batch${visibleRows.length === 1 ? "" : "es"}.`
              : isValidAllocation
                ? "The return quantity is fully allocated."
                : `Return ${Math.max(0, qtyRemainingToReturn)} more to save.`}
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
              onClick={handleCommitSave}
              disabled={loading || !isValidAllocation}
              className="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              Return Stock
            </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// const normalizeAllocation = (
//   allocation: Partial<StockDeAllocationRecord>,
// ): StockDeAllocationRecord => ({
//   id: allocation.id || crypto.randomUUID(),

//   source_allocation_id: allocation.source_allocation_id || allocation.id,

//   purchase_order_line_id: allocation.purchase_order_line_id,
//   purchase_invoice_line_id: allocation.purchase_invoice_line_id,
//   debit_note_line_id: allocation.debit_note_line_id,

//   inbound_entry_id: allocation.inbound_entry_id,

//   batch_no: allocation.batch_no || "",
//   bin_code: allocation.bin_code || "",

//   expiry_date: allocation.expiry_date
//     ? String(allocation.expiry_date).split("T")[0]
//     : "",

//   location_id: allocation.location_id || "",
//   location_name: allocation.location_name || "",

//   allocated_quantity: toNumber(allocation.allocated_quantity),
//   returned_quantity: toNumber(allocation.returned_quantity),

//   available_quantity: toNumber(allocation.available_quantity),
//   return_quantity: toNumber(allocation.return_quantity),

//   unit_cost: toNumber(allocation.unit_cost),
// });

// const mappedAllocations: StockDeAllocationRecord[] = payload.data.map(
//   (item: DBAllocationRecord) =>
//     normalizeAllocation({
//       id: item.id,

//       source_allocation_id: item.source_allocation_id || item.id,
//       inbound_entry_id: item.inbound_entry_id,
//       purchase_order_line_id: item.purchase_order_line_id,
//       purchase_invoice_line_id: item.purchase_invoice_line_id,

//       // item_id: item.item_id,
//       // warehouse_id: item.warehouse_id,

//       batch_no: item.batch_no,
//       bin_code: item.bin_code,

//       expiry_date: item.expiry_date,

//       location_id: item.location_id,
//       location_name: item.location_name,

//       allocated_quantity: Number(item.allocated_quantity || 0),
//       returned_quantity: Number(item.returned_quantity || 0),

//       available_quantity: Number(item.available_quantity || 0),
//       return_quantity: Number(item.return_quantity || 0),

//       unit_cost: Number(item.unit_cost || 0),
//     }),
// );

/* 
<thead className="sticky top-0 z-10">
              <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                <th className="p-3">Storage Location</th>
                <th className="p-3">Batch / Lot</th>
                <th className="p-3">Bin</th>
                <th className="p-3">Use By</th>
                <th className="p-3 text-right">Original</th>
                <th className="p-3 text-right">Already Returned</th>
                <th className="p-3 text-right">Available</th>
                <th className="p-3 text-right">Return</th>
                <th className="p-3 text-center">Action</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {allocations.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="p-8 text-center text-slate-500 dark:text-slate-400"
                  >
                    {loading
                      ? "Loading allocated batches..."
                      : "No allocated stock found for this invoice line."}
                  </td>
                </tr>
              ) : (
                allocations.map((row, index) => (
                  <tr
                    key={row.id || `allocation-${index}`}
                    className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="p-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {row.location_name || "-"}
                      </div>

                      {row.location_id && (
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 font-mono">
                          {row.location_id}
                        </div>
                      )}
                    </td>

                    <td className="p-3 font-mono">{row.batch_no || "-"}</td>
                    <td className="p-3 font-mono">{row.bin_code || "-"}</td>
                    <td className="p-3">{row.expiry_date || "-"}</td>

                    <td className="p-3 text-right font-semibold">
                      {row.allocated_quantity}
                    </td>

                    <td className="p-3 text-right text-amber-600">
                      {row.returned_quantity}
                    </td>

                    <td className="p-3 text-right text-emerald-600 font-semibold">
                      {row.available_quantity}
                    </td>

                    <td className="p-2">
                      <NumericTextInput
                        value={row.return_quantity}
                        allowDecimals={false}
                        min="0"
                        // max={row.allocated_quantity}
                        max={row.available_quantity}
                        disabled={loading}
                        onChange={(value) => handleQuantityChange(index, value)}
                        className={`border rounded p-1.5 w-full text-right bg-white dark:bg-slate-900 font-semibold focus:outline-hidden focus:ring-1 ${
                          row.return_quantity > 0
                            ? "border-red-300 dark:border-red-800 focus:ring-red-600"
                            : "border-slate-200 dark:border-slate-700 focus:ring-green-600"
                        } disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400`}
                      />
                    </td>

                    <td className="p-3 text-center">
                      {row.return_quantity > 0 ? (
                        <button
                          type="button"
                          onClick={() => handleResetRow(index)}
                          disabled={loading}
                          className="text-red-500 hover:text-red-700 dark:hover:text-red-400 font-bold transition-colors disabled:opacity-40"
                          title="Reset return quantity"
                        >
                          &#x2715;
                        </button>
                      ) : (
                        <span className="text-slate-300 dark:text-slate-700">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
*/

{
  /* <div className="shrink-0 bg-slate-50 dark:bg-slate-800/40 p-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
          <Button
            type="button"
            onClick={onClose}
            className="border border-slate-200 dark:border-slate-700 px-4 py-2 rounded text-xs hover:bg-slate-100 dark:hover:bg-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
          >
            Close
          </Button>

          <Button
            type="button"
            onClick={handleCommitSave}
            disabled={loading || allocations.length === 0 || !isValidAllocation}
            className={`px-5 py-2 rounded text-xs font-medium text-white ${
              isValidAllocation
                ? "bg-red-700 hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-700"
                : "bg-slate-400 dark:bg-slate-700"
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            Return Stock
          </Button>
        </div> */
}

/* 

  const handleCommitSave = () => {
    if (cleanRequiredQty <= 0) {
      toast.error("Return quantity must be greater than zero.");

      return;
    }

    if (allocations.length === 0) {
      toast.error("No existing stock allocations were found.");

      return;
    }

    if (!isValidAllocation) {
      if (currentTotalReturn < cleanRequiredQty) {
        toast.error(
          `De-allocation incomplete. ${qtyRemainingToReturn} more item(s) need to be returned.`,
        );
      } else {
        toast.error(
          `Return quantity exceeds the required quantity by ${Math.abs(
            qtyRemainingToReturn,
          )} item(s).`,
        );
      }

      return;
    }

    const validDeAllocations = allocations
      .filter((allocation) => toNumber(allocation.return_quantity) > 0)
      .map((allocation) => ({
        ...allocation,

        id: allocation.source_allocation_id || allocation.id,

        return_quantity: toNumber(allocation.return_quantity),

        allocated_quantity: toNumber(allocation.allocated_quantity),

        returned_quantity: toNumber(allocation.returned_quantity),

        available_quantity: toNumber(allocation.available_quantity),

        unit_cost: toNumber(allocation.unit_cost),
      }));

    console.log(
      "[StockDeAllocationModal] Saving de-allocations:",
      validDeAllocations,
    );

    onSave(validDeAllocations);
  }; */
