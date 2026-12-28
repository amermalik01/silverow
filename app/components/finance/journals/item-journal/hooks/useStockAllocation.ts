// app/components/finance/journals/item-journal/hooks/useStockAllocation.ts

"use client";

import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import type { ItemJournalAllocationRecord, ItemJournalLineRow } from "../types";

import { getAllocationTotal, getStockStatus } from "../utils";

import type {
  StockSequenceRecord,
  AvailableStockRecord,
  StockAllocationRecord,
} from "../types";

type NormalizeAllocation = (
  allocation: Partial<ItemJournalAllocationRecord>,
  fallbackLocationId?: string,
  fallbackLocationName?: string,
) => ItemJournalAllocationRecord;

interface UseStockAllocationProps {
  lines: ItemJournalLineRow[];
  setLines: React.Dispatch<React.SetStateAction<ItemJournalLineRow[]>>;
  formDisabled: boolean;

  fetchStockSequences: (
    itemId: string,
    warehouseId: string,
    locationId?: string,
  ) => Promise<StockSequenceRecord[]>;

  fetchAvailableStock: (
    itemId: string,
    warehouseId: string,
  ) => Promise<AvailableStockRecord[]>;

  normalizeAllocation: NormalizeAllocation;

  show: (message: string) => void;
  hide: () => void;
}

export function useStockAllocation({
  lines,
  setLines,
  formDisabled,
  fetchStockSequences,
  fetchAvailableStock,
  normalizeAllocation,
  show,
  hide,
}: UseStockAllocationProps) {
  const [isAllocationModalOpen, setIsAllocationModalOpen] = useState(false);

  const [activeAllocationLineId, setActiveAllocationLineId] = useState<
    string | null
  >(null);

  const [existingSequences, setExistingSequences] = useState<
    StockSequenceRecord[]
  >([]);

  const [availableStock, setAvailableStock] = useState<AvailableStockRecord[]>(
    [],
  );

  const activeAllocationLine = useMemo(
    () =>
      lines.find((line) => line._stableKey === activeAllocationLineId) ?? null,
    [lines, activeAllocationLineId],
  );

  const handleOpenAllocation = useCallback(
    async (line: ItemJournalLineRow) => {
    //   if (formDisabled) return;

      if (!line.item_id) {
        toast.error("Please select an item first.");
        return;
      }

      if (!line.warehouse_id) {
        toast.error("Please select a warehouse first.");
        return;
      }

      if (!line.location_id) {
        toast.error("Please select a location first.");
        return;
      }

      if (Number(line.quantity || 0) <= 0) {
        toast.error("Please enter a quantity first.");
        return;
      }

      // The allocation modals load their own data (stock rows for a negative entry, the
      // warehouse locations for a positive one): open straight away
      setActiveAllocationLineId(line._stableKey);
      setExistingSequences([]);
      setAvailableStock([]);
      setIsAllocationModalOpen(true);
    },
    [formDisabled, show, hide, fetchStockSequences, fetchAvailableStock],
  );

  const handleCloseAllocation = useCallback(() => {
    setIsAllocationModalOpen(false);
    setActiveAllocationLineId(null);
    setExistingSequences([]);
    setAvailableStock([]);
  }, []);

  const handleSaveAllocations = useCallback(
    (allocationsData: (StockAllocationRecord | ItemJournalAllocationRecord)[]) => {
      if (!activeAllocationLineId || formDisabled) {
        return;
      }
      

      let validationError: string | null = null;

      setLines((previous) =>
        previous.map((line) => {
          if (line._stableKey !== activeAllocationLineId) {
            return line;
          }

          const quantity = Number(line.quantity || 0);

          const allocations = allocationsData
            .map((allocation) =>
              normalizeAllocation(
                allocation as Partial<ItemJournalAllocationRecord>,
                line.location_id,
                line.location_name,
              ),
            )
            .filter((allocation) => allocation.quantity > 0);

          const allocatedQuantity = getAllocationTotal(allocations);

          if (allocatedQuantity > quantity + 0.000001) {
            validationError =
              "Allocated quantity cannot exceed the journal quantity.";
            return line;
          }

          const sequenceKeys = new Set<string>();

          for (const allocation of allocations) {
            if (!allocation.sequence_no) continue;

            const key = [
              allocation.location_id,
              allocation.sequence_no,
              allocation.batch_no,
              allocation.serial_no,
            ].join("|");

            if (sequenceKeys.has(key)) {
              validationError =
                "The same stock sequence cannot be allocated more than once.";
              return line;
            }

            sequenceKeys.add(key);
          }

          const status = getStockStatus(quantity, allocations);

          return {
            ...line,
            allocations,
            initialAllocations:
              line.initialAllocations?.map((allocation) => ({
                ...allocation,
              })) ?? [],
            stock_status: status,
            is_allocated: status === "allocated",
          };
        }),
      );

      // Preserve the existing behavior: keep the modal open
      // when allocation validation fails.
      if (validationError) {
        toast.error(validationError);
        return;
      }

      setIsAllocationModalOpen(false);
      setActiveAllocationLineId(null);
      setExistingSequences([]);
      setAvailableStock([]);
    },
    [activeAllocationLineId, formDisabled, normalizeAllocation, setLines],
  );

  const resetAllocation = useCallback(() => {
    setIsAllocationModalOpen(false);
    setActiveAllocationLineId(null);
    setExistingSequences([]);
    setAvailableStock([]);
  }, []);

  return {
    isAllocationModalOpen,
    setIsAllocationModalOpen,

    activeAllocationLineId,
    setActiveAllocationLineId,
    activeAllocationLine,

    existingSequences,
    setExistingSequences,

    availableStock,
    setAvailableStock,

    handleOpenAllocation,
    handleCloseAllocation,
    handleSaveAllocations,
    resetAllocation,
  };
}
