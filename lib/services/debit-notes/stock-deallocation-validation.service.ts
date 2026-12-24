// lib/services/debit-notes/stock-deallocation-validation.service.ts
//
// Checks the stock picked for a debit note line (return to vendor). The source of each
// pick is a stock layer of the stock ledger (an open IN entry); its quantity must still be
// available: on hand − holds of other documents (sales orders, other debit notes, negative
// item journals) − unposted transfers. The debit note being edited doesn't count against
// itself. The picks must add up to the quantity to return.

import { PoolClient } from "pg";

import { StockReservationService } from "@/lib/services/inventory/stock-reservation.service";

export type StockDeAllocationValidationInput = {
  debit_note_line_id?: string | null;
  purchase_invoice_line_id?: string;
  purchase_order_line_id?: string;

  required_quantity: number;

  allocations: Array<{
    id?: string;
    source_allocation_id?: string | null;
    inbound_entry_id?: string | null;
    /** Quantity to return from this layer (the modal's input). */
    return_quantity?: number | string | null;
    /** Older callers send the quantity here. */
    allocated_quantity?: number | string | null;

    batch_no?: string;
    bin_code?: string;
    location_id?: string;
  }>;
};

type DebitNoteLineValidationRow = {
  id: string;
  debit_note_id: string;
  item_id: string | null;
  warehouse_id: string | null;
  quantity: number | string | null;
  returned_quantity: number | string | null;
};

const round6 = (v: number) => Math.round((v + Number.EPSILON) * 1e6) / 1e6;

export class StockDeAllocationValidationService {
  static async validate(client: PoolClient, companyId: string, input: StockDeAllocationValidationInput) {
    const requiredQuantity = round6(Number(input.required_quantity || 0));

    if (requiredQuantity <= 0) {
      throw new Error("Required allocation quantity must be greater than zero.");
    }

    if (!input.allocations?.length) {
      throw new Error("At least one stock allocation is required.");
    }

    // 1. The debit note line
    let debitNoteLine: DebitNoteLineValidationRow | null = null;
    if (input.debit_note_line_id) {
      const dnLineResult = await client.query<DebitNoteLineValidationRow>(
        `SELECT dnl.id, dnl.debit_note_id, dnl.item_id, dnl.warehouse_id, dnl.quantity,
                COALESCE(dnl.returned_quantity, 0) AS returned_quantity
           FROM debit_note_lines dnl
          WHERE dnl.id = $1
            AND dnl.company_id = $2
            AND COALESCE(dnl.is_deleted, false) = false
          FOR UPDATE`,
        [input.debit_note_line_id, companyId],
      );
      if (!dnLineResult.rows.length) throw new Error("Debit Note line not found.");
      debitNoteLine = dnLineResult.rows[0];

      const remaining = round6(Number(debitNoteLine.quantity || 0) - Number(debitNoteLine.returned_quantity || 0));
      if (remaining <= 0) {
        throw new Error("This Debit Note line has no remaining quantity available for stock deallocation.");
      }
      if (requiredQuantity > remaining) {
        throw new Error(
          `Requested deallocation quantity (${requiredQuantity}) exceeds remaining Debit Note quantity (${remaining}).`,
        );
      }
    }

    // 2. Picks per layer
    const picks = new Map<string, number>();
    for (const a of input.allocations) {
      const layerId = String(a.source_allocation_id || a.inbound_entry_id || a.id || "").trim();
      const qty = round6(Number(a.return_quantity ?? a.allocated_quantity ?? 0));
      if (!layerId) throw new Error("Allocation record IDs are required.");
      if (!Number.isFinite(qty) || qty < 0) throw new Error("Allocated quantity can't be negative.");
      if (qty <= 0) continue;
      picks.set(layerId, round6((picks.get(layerId) ?? 0) + qty));
    }

    // 3. Each layer still has the quantity available (this debit note excluded)
    const firstLayer = await client.query<{ item_id: string; warehouse_id: string }>(
      `SELECT item_id::text AS item_id, warehouse_id::text AS warehouse_id
         FROM inventory_ledger_entries
        WHERE company_id = $1 AND id = ANY($2::uuid[]) AND direction = 'IN'`,
      [companyId, [...picks.keys()]],
    );
    const itemId = debitNoteLine?.item_id ?? firstLayer.rows[0]?.item_id;
    const warehouseId = debitNoteLine?.warehouse_id ?? firstLayer.rows[0]?.warehouse_id;
    if (!itemId) throw new Error("The allocated stock was not found.");

    const layers = await StockReservationService.availableLayers(client, companyId, {
      itemId: String(itemId),
      warehouseId: warehouseId ? String(warehouseId) : null,
      excludeDocument: debitNoteLine ? { type: "DEBIT_NOTE", id: String(debitNoteLine.debit_note_id) } : null,
      includeEmpty: true,
    });
    const byId = new Map(layers.map((l) => [l.layer_id, l]));

    let requestedTotal = 0;
    const trusted = [];
    for (const [layerId, qty] of picks) {
      const layer = byId.get(layerId);
      if (!layer) throw new Error(`Allocation ${layerId} could not be found in this item's stock.`);
      if (qty > layer.available + 0.000001) {
        throw new Error(
          `Requested quantity (${qty}) exceeds the available quantity (${layer.available})` +
            `${layer.batch_no ? ` of batch ${layer.batch_no}` : ""}.`,
        );
      }
      requestedTotal = round6(requestedTotal + qty);
      trusted.push({ ...layer, id: layer.layer_id, return_quantity: qty });
    }

    // 4. The picks add up to the quantity to return
    if (requestedTotal !== requiredQuantity) {
      throw new Error(`Allocation total (${requestedTotal}) must equal required quantity (${requiredQuantity}).`);
    }

    return {
      valid: true,
      requiredQuantity,
      allocatedQuantity: requestedTotal,
      remainingQuantity: round6(requiredQuantity - requestedTotal),
      allocations: trusted,
    };
  }
}
