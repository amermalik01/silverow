// app/components/finance/journals/item-journal/components/ItemJournalModals.tsx
//
// Item journal modals: item lookup and the line's stock allocation.
//   Positive entry (Add +)   new stock: the purchase order allocation modal (location, batch,
//                            serial, dates, quantity; rows added or imported from Excel / CSV)
//   Negative entry (Less −)  stock to write off: the sales order allocation modal (the open
//                            batches with what is available, FEFO / largest-first allocate;
//                            the journal's own holds stay available to it)

"use client";

import React, { useMemo } from "react";

import type { ItemJournalAllocationRecord, ItemJournalLineRow } from "../types";

import ItemLookupModal, { ItemLookupRecord } from "@/app/components/shared/modals/ItemLookupModal";
import GLAccountLookupModal, { GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";
import WarehouseLookupModal, { WarehouseLookupRecord } from "@/app/components/shared/modals/WarehouseLookupModal";
import PO_StockAllocationModal from "@/app/components/shared/modals/PO_StockAllocationModal";
import SO_StockAllocationModal, { type SO_StockAllocationRecord } from "@/app/components/shared/modals/SO_StockAllocationModal";
import type { PO_StockAllocationRecord } from "@/types/purchase-order";

type Props = {
  itemModalOpen: boolean;
  glModalOpen: boolean;
  warehouseModalOpen: boolean;
  allocationModalOpen: boolean;

  activeAllocationLine: ItemJournalLineRow | null;
  /** All lines: stock other negative lines hold is taken off what this line can use. */
  lines?: ItemJournalLineRow[];
  /** The journal being edited (its own holds stay available to it). */
  journalId?: string | null;

  formDisabled: boolean;

  /** @deprecated The allocation modals load their own data. */
  existingSequences?: unknown[];
  /** @deprecated The allocation modals load their own data. */
  availableStock?: unknown[];

  onCloseItem: () => void;
  onItemSelect: (item: ItemLookupRecord) => void;

  onCloseGL: () => void;
  onGLSelect: (record: GLAccountLookupRecord) => void;

  onCloseWarehouse: () => void;
  onWarehouseSelect: (warehouse: WarehouseLookupRecord) => void;

  onCloseAllocation: () => void;
  onSaveAllocation: (allocations: ItemJournalAllocationRecord[]) => void;
};

const toPo = (a: ItemJournalAllocationRecord): PO_StockAllocationRecord => ({
  id: a.id ?? undefined,
  location_id: a.location_id || "",
  location_name: a.location_name || "",
  date_received: a.date_received || "",
  prod_date: a.prod_date || "",
  expiry_date: a.expiry_date || "",
  batch_no: a.batch_no || "",
  bin_code: a.serial_no || a.bin_code || "",
  serial_no: a.serial_no || a.bin_code || "",
  quantity: Number(a.quantity || 0),
});

const fromPo = (a: PO_StockAllocationRecord): ItemJournalAllocationRecord => ({
  id: a.id ?? null,
  source_allocation_id: null,
  inbound_entry_id: null,
  location_id: a.location_id,
  location_name: a.location_name,
  date_received: a.date_received || "",
  prod_date: a.prod_date || "",
  expiry_date: a.expiry_date || "",
  batch_no: a.batch_no || "",
  serial_no: a.serial_no || a.bin_code || "",
  bin_code: a.serial_no || a.bin_code || "",
  quantity: Number(a.quantity || 0),
});

const layerOf = (a: ItemJournalAllocationRecord) => String(a.inbound_entry_id || a.source_allocation_id || "");

const toSo = (a: ItemJournalAllocationRecord): SO_StockAllocationRecord => ({
  source_allocation_id: layerOf(a),
  inbound_entry_id: layerOf(a) || null,
  location_id: a.location_id || "",
  location_name: a.location_name || "",
  expiry_date: a.expiry_date || "",
  date_received: a.date_received || "",
  prod_date: a.prod_date || "",
  batch_no: a.batch_no || "",
  serial_no: a.serial_no || a.bin_code || "",
  bin_code: a.serial_no || a.bin_code || "",
  quantity: Number(a.quantity || 0),
  unit_cost: a.unit_cost,
});

const fromSo = (a: SO_StockAllocationRecord): ItemJournalAllocationRecord => ({
  id: null,
  // The stock layer taken from
  source_allocation_id: a.source_allocation_id || a.inbound_entry_id || null,
  inbound_entry_id: a.inbound_entry_id || a.source_allocation_id || null,
  location_id: a.location_id || "",
  location_name: a.location_name || "",
  date_received: a.date_received || "",
  prod_date: a.prod_date || "",
  expiry_date: a.expiry_date || "",
  batch_no: a.batch_no || "",
  serial_no: a.serial_no || a.bin_code || "",
  bin_code: a.serial_no || a.bin_code || "",
  quantity: Number(a.quantity || 0),
  available_quantity: a.available_qty,
  unit_cost: a.unit_cost,
});

export default function ItemJournalModals({
  itemModalOpen,
  glModalOpen,
  warehouseModalOpen,
  allocationModalOpen,
  activeAllocationLine,
  lines = [],
  journalId,
  formDisabled,
  onCloseItem,
  onItemSelect,
  onCloseGL,
  onGLSelect,
  onCloseWarehouse,
  onWarehouseSelect,
  onCloseAllocation,
  onSaveAllocation,
}: Props) {
  const line = activeAllocationLine;
  const isPositive = line?.transaction_type !== "Negative Entry";

  // Stock layers the journal's other negative lines (same item and warehouse) hold
  const reservedByOtherLines = useMemo(() => {
    const held: Record<string, number> = {};
    if (!line || isPositive) return held;
    for (const other of lines) {
      if (other._stableKey === line._stableKey) continue;
      if (other.transaction_type !== "Negative Entry") continue;
      if (other.item_id !== line.item_id || other.warehouse_id !== line.warehouse_id) continue;
      for (const a of other.allocations ?? []) {
        const id = layerOf(a);
        if (id) held[id] = (held[id] || 0) + Number(a.quantity || 0);
      }
    }
    return held;
  }, [lines, line, isPositive]);

  const initialPo = useMemo(() => (line && isPositive ? (line.allocations ?? []).map(toPo) : []), [line, isPositive]);
  const initialSo = useMemo(() => (line && !isPositive ? (line.allocations ?? []).map(toSo) : []), [line, isPositive]);
  const stockQueryParams = useMemo(
    () => (journalId ? { journal_id: String(journalId) } : undefined),
    [journalId],
  );

  return (
    <>
      {itemModalOpen && <ItemLookupModal open onClose={onCloseItem} onSelect={onItemSelect} />}

      {glModalOpen && <GLAccountLookupModal open onClose={onCloseGL} onSelect={onGLSelect} />}

      <WarehouseLookupModal open={warehouseModalOpen} onClose={onCloseWarehouse} onSelect={onWarehouseSelect} />

      {allocationModalOpen && line && isPositive && (
        <PO_StockAllocationModal
          key={line._stableKey}
          open={allocationModalOpen}
          isReadonly={formDisabled}
          onClose={onCloseAllocation}
          onSave={(records) => onSaveAllocation(records.map(fromPo))}
          targetQuantity={Math.abs(Number(line.quantity || 0))}
          itemId={line.item_id || ""}
          itemCode={line.item_no || ""}
          itemName={line.item_description || ""}
          warehouseId={line.warehouse_id || ""}
          warehouseName={line.warehouse_name || ""}
          uomName={line.uom || ""}
          trackingType={line.tracking_type ?? "NONE"}
          initialAllocations={initialPo}
        />
      )}

      {allocationModalOpen && line && !isPositive && (
        <SO_StockAllocationModal
          key={line._stableKey}
          open={allocationModalOpen}
          isReadonly={formDisabled}
          onClose={onCloseAllocation}
          onSave={(records) => onSaveAllocation(records.map(fromSo))}
          targetQuantity={Math.abs(Number(line.quantity || 0))}
          itemId={line.item_id || ""}
          itemCode={line.item_no || ""}
          itemName={line.item_description || ""}
          warehouseId={line.warehouse_id || ""}
          warehouseName={line.warehouse_name || "Warehouse"}
          uomName={line.uom || "Pcs"}
          initialAllocations={initialSo}
          stockQueryParams={stockQueryParams}
          title="Stock to write off"
          reservedByOtherLines={reservedByOtherLines}
        />
      )}
    </>
  );
}
