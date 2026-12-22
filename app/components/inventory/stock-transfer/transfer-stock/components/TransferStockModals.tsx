// app/components/inventory/stock-transfer/transfer-stock/components/TransferStockModals.tsx

"use client";

import React from "react";

import ItemLookupModal, {
  ItemLookupRecord,
} from "@/app/components/shared/modals/ItemLookupModal";

import type { ST_StockAllocationRecord } from "@/app/components/shared/modals/ST_StockAllocationModal";

import TransferAllocationModal from "./TransferAllocationModal";
import type { TransferItemModalState, TransferStockLine } from "../types";

type Props = {
  itemModalOpen: boolean;
  itemModalState: TransferItemModalState | null;

  allocationModalOpen: boolean;
  activeAllocationLine: TransferStockLine | null;

  formDisabled: boolean;

  warehouseFromId: string;
  warehouseFromName: string;
  /** The saved transfer (other transfers' holds exclude this one). */
  transferId?: string | null;

  onCloseItem: () => void;
  onItemSelect: (item: ItemLookupRecord) => void;
  onCloseAllocation: () => void;

  onSaveAllocation: (allocations: ST_StockAllocationRecord[]) => void;
};

export default function TransferStockModals({
  itemModalOpen,
  itemModalState,
  allocationModalOpen,
  activeAllocationLine,
  formDisabled,
  warehouseFromId,
  warehouseFromName,
  transferId,
  onCloseItem,
  onItemSelect,
  onCloseAllocation,
  onSaveAllocation,
}: Props) {
  return (
    <>
      {itemModalOpen && (
        <ItemLookupModal open onClose={onCloseItem} onSelect={onItemSelect} />
      )}

      {allocationModalOpen && activeAllocationLine && (
        <TransferAllocationModal
          key={`${activeAllocationLine._stableKey}|${activeAllocationLine.item_id}|${activeAllocationLine.from_location_id}`}
          open={allocationModalOpen}
          readOnly={formDisabled}
          onClose={onCloseAllocation}
          onSave={onSaveAllocation}
          targetQuantity={Number(activeAllocationLine.qty || 0)}
          itemId={activeAllocationLine.item_id}
          itemCode={activeAllocationLine.item_code}
          itemName={activeAllocationLine.item_description}
          warehouseId={warehouseFromId}
          warehouseName={warehouseFromName}
          locationId={activeAllocationLine.from_location_id}
          locationName={activeAllocationLine.from_location_name}
          uomName={activeAllocationLine.uom || "Pcs"}
          transferId={transferId}
          initialAllocations={activeAllocationLine.allocations ?? []}
        />
      )}
    </>
  );
}
