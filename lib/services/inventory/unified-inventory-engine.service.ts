// lib/services/inventory/unified-inventory-engine.service.ts

// import { PoolClient } from "pg";
import type { PoolClient } from "pg";

import {
  InventoryCostingService,
  assertNonNegativeCost,
  assertPositiveQuantity,
  roundMoney,
  roundUnitCost,
  roundQuantity,
  type InventoryCostBalance,
  type ItemCostingProfile,
} from "./costing/inventory-costing.service";

import { FifoCostingService } from "./costing/fifo-costing.service";
import { LifoCostingService } from "./costing/lifo-costing.service";
import { MovingAverageCostingService } from "./costing/moving-average-costing.service";
import { StandardCostingService } from "./costing/standard-costing.service";

import { ItemCostSyncService } from "./costing/item-cost-sync.service";

import { assertCostingMethodCurrent } from "./inventory-settings.service";

import {
  InventoryLayerAllocationService,
  getLayerTrackingCode,
  type PhysicalLayerAllocation,
} from "./allocations/inventory-layer-allocation.service";

export type InventoryTransactionType =
  | "PURCHASE_RECEIPT"
  | "PURCHASE_RETURN"
  | "SALES_SHIPMENT"
  | "STOCK_TRANSFER_OUT"
  | "STOCK_TRANSFER_IN"
  | "OPENING_BALANCE"
  | "ITEM_JOURNAL_IN"
  | "ITEM_JOURNAL_OUT"
  | "DEBIT_NOTE_RETURN"
  | "CREDIT_NOTE_RETURN"
  // Undo of an outbound movement (e.g. a deleted debit note shipment line): the stock
  // comes back as a new layer at the cost it went out at
  | "OUTBOUND_REVERSAL";

export interface StockLineInput {
  item_id: string;

  warehouse_id: string;
  to_warehouse_id?: string;

  location_id?: string | null;
  bin_code?: string | null;
  batch_no?: string | null;
  serial_no?: string | null;

  expiry_date?: string | null;
  date_received?: string | null;
  prod_date?: string | null;

  quantity: number;
  unit_cost?: number;

  reference_type: string; // e.g. 'PURCHASE_ORDER', 'SALES_ORDER', 'STOCK_TRANSFER', 'ITEM_JOURNAL'
  reference_id: string;
  reference_line_id?: string | null;

  source_allocation_id?: string | null;
  inbound_entry_id?: string | null;

  /** Holds (stock_reservations) this outbound movement ships: they don't block it. */
  reservation_ids?: string[] | null;
  /**
   * The purchase receipt layer this stock first came in on, when it is a copy of an
   * earlier layer (a transfer in, a reversal): debit notes find their stock through it.
   */
  origin_layer_id?: string | null;
  /** The transfer being posted (its own holds don't block it). */
  exclude_transfer_id?: string | null;
}

export interface InventoryLedgerEntry {
  id: string;
  company_id: string;
  item_id: string;
  warehouse_id: string;
  posting_date: string;
  transaction_type: string;
  reference_type: string | null;
  reference_id: string | null;
  reference_line_id: string | null;
  quantity: string;
  remaining_quantity: string;
  unit_cost: string;
  total_cost: string;
  direction: "IN" | "OUT";
  status: string;
}

export interface InboundStockResult {
  ledgerEntry: InventoryLedgerEntry;
  ppvAmount: number;
  totalCost: number;
  unitCost: number;
}

// export interface OutboundStockResult {
//   outboundEntry: InventoryLedgerEntry;
//   totalCost: number;
//   unitCost: number;
// }

export interface OutboundStockResult {
  /**
   * Backward-compatible first outbound entry.
   * New code should use outboundEntries.
   */
  outboundEntry: InventoryLedgerEntry;

  /**
   * One entry per physical inbound layer consumed.
   */
  outboundEntries: InventoryLedgerEntry[];

  /**
   * Aggregate financial cost across all physical layers.
   */
  totalCost: number;

  /**
   * Aggregate financial unit cost for the dispatched quantity.
   */
  unitCost: number;
}

// Document Module,        Action Required,        Engine Method Used,     Direction,      GL Accounting Impact

// Purchase Order,         Soft Reserve Stock,     reserveStock,           N/A,            No GL Impact
// Purchase Order,         Receive Goods,          processInboundStock,    IN,             DR Inventory / CR GRNI
// Sales Order/Invoice,    Reserve & Dispatch,     processOutboundStock,   OUT (FIFO),     DR COGS / CR Inventory
// Stock Transfer,         Inter-Warehouse Move,   transferStock,          OUT → IN,       In-Transit / Warehouse Asset Transfers
// Opening Balance,        Load Initial Stock,     processInboundStock,    IN,             DR Inventory / CR Equity (Opening Bal)
// Debit Note,             Vendor Return,          processOutboundStock,   OUT (FIFO),     DR Accounts Payable / CR Inventory
// Credit Note,            Customer Return,        processInboundStock,    IN,             DR Inventory / CR COGS
// Item Journal,           Positive Adjustment,    processInboundStock,    IN,             DR Inventory / CR Adj. Gain
// Item Journal,           Negative Adjustment,    processOutboundStock,   OUT (FIFO),     DR Adj. Loss / CR Inventory

export class UnifiedInventoryEngineService {
  //  * Guard against accidentally initializing existing
  //  * physical inventory with a zero financial balance.

  private static async assertBalanceInitialized(
    client: PoolClient,
    companyId: string,
    itemId: string,
  ): Promise<void> {
    const result = await client.query<{
      balance_exists: boolean;
      physical_quantity: string;
      estimated_value: string;
      inbound_layer_count: string;
    }>(
      `
    SELECT
      EXISTS (
        SELECT 1
        FROM inventory_cost_balances b
        WHERE b.company_id = $1
          AND b.item_id = $2
      ) AS balance_exists,

      COALESCE(
        SUM(ile.remaining_quantity),
        0
      )::text AS physical_quantity,

      COALESCE(
        SUM(
          ile.remaining_quantity *
          ile.unit_cost
        ),
        0
      )::text AS estimated_value,

      COUNT(ile.id)::text AS inbound_layer_count

    FROM inventory_ledger_entries ile
    WHERE ile.company_id = $1
      AND ile.item_id = $2
      AND ile.direction = 'IN'
      AND ile.remaining_quantity > 0
    `,
      [companyId, itemId],
    );

    const row = result.rows[0];

    if (!row || row.balance_exists) {
      return;
    }

    const physicalQuantity = Number(row.physical_quantity);

    if (!Number.isFinite(physicalQuantity)) {
      throw new Error(`Invalid historical stock quantity for item ${itemId}.`);
    }

    if (physicalQuantity <= 0) {
      return;
    }

    throw new Error(
      `Historical inventory migration required for item ${itemId}. ` +
        `Existing quantity: ${physicalQuantity}. ` +
        `Inbound layers: ${row.inbound_layer_count}. ` +
        `Estimated layer value: ${row.estimated_value}. ` +
        "Initialize and reconcile inventory_cost_balances " +
        "before posting new stock movements.",
    );
  }

  private static async prepare(
    client: PoolClient,
    companyId: string,
    itemId: string,
    postingDate?: string,
  ): Promise<{
    profile: ItemCostingProfile;
    balance: InventoryCostBalance;
  }> {
    // A costing method change that is due must be applied before stock moves under it
    if (postingDate) await assertCostingMethodCurrent(client, companyId, postingDate);

    await this.assertBalanceInitialized(client, companyId, itemId);

    const profile = await InventoryCostingService.getItemCostingProfile(
      client,
      companyId,
      itemId,
    );

    const balance = await InventoryCostingService.lockBalance(
      client,
      companyId,
      itemId,
    );

    return { profile, balance };
  }

  private static assertSupportedMovement(
    transactionType: InventoryTransactionType,
  ): void {
    if (
      transactionType === "STOCK_TRANSFER_OUT" ||
      transactionType === "STOCK_TRANSFER_IN"
    ) {
      throw new Error(
        "Stock transfers require a dedicated value-preserving " +
          "transfer operation. Do not post transfers as " +
          "independent financial IN/OUT movements.",
      );
    }

    if (transactionType === "CREDIT_NOTE_RETURN") {
      throw new Error(
        "Sales returns must restore original shipment cost. " +
          "Use a historical-allocation-aware return operation.",
      );
    }
  }

  static async processInboundStock(
    client: PoolClient,
    companyId: string,
    postingDate: string,
    transactionType: InventoryTransactionType,
    line: StockLineInput,
  ): Promise<InboundStockResult> {
    this.assertSupportedMovement(transactionType);

    return this.postInbound(client, companyId, postingDate, transactionType, line);
  }

  /**
   * Customer return (credit note receipt). The stock comes back at the cost it was
   * shipped at: the caller passes that cost as unit_cost (the cost of the shipment row
   * being returned). Weighted average adds it back at that cost; standard costing values
   * it at the standard cost, as it went out.
   */
  static async processSalesReturnInbound(
    client: PoolClient,
    companyId: string,
    postingDate: string,
    line: StockLineInput & { unit_cost: number },
  ): Promise<InboundStockResult> {
    if (!(Number(line.unit_cost) >= 0)) {
      throw new Error("A sales return needs the cost the stock was shipped at.");
    }
    return this.postInbound(client, companyId, postingDate, "CREDIT_NOTE_RETURN", line);
  }

  /**
   * Undoes the stock of one outbound document line (all its layers): each outbound entry
   * comes back as a new IN layer with the same location, batch, serial and dates, at the
   * cost it went out at, and the company cost balance goes back up by that cost. The
   * outbound entries stay as history, so stock movements still add up.
   *
   * Refuses a second reversal of the same line.
   */
  static async reverseOutbound(
    client: PoolClient,
    companyId: string,
    postingDate: string,
    input: { referenceType: string; referenceLineId: string },
  ): Promise<{ quantity: number; totalCost: number; entries: InventoryLedgerEntry[] }> {
    const already = await client.query(
      `SELECT 1 FROM inventory_ledger_entries
        WHERE company_id = $1 AND direction = 'IN' AND transaction_type = 'OUTBOUND_REVERSAL'
          AND reference_type = $2 AND reference_line_id = $3
        LIMIT 1`,
      [companyId, input.referenceType, input.referenceLineId],
    );
    if (already.rowCount) {
      throw new Error("The stock of this line has already been reversed.");
    }

    const outs = await client.query<{
      id: string;
      item_id: string;
      warehouse_id: string;
      location_id: string | null;
      batch_no: string | null;
      serial_no: string | null;
      bin_code: string | null;
      expiry_date: string | null;
      date_received: string | null;
      prod_date: string | null;
      quantity: string;
      total_cost: string;
      reference_id: string;
      origin_layer_id: string | null;
    }>(
      `SELECT id, item_id, warehouse_id, location_id, batch_no, serial_no, bin_code,
              expiry_date::text, date_received::text, prod_date::text,
              quantity::text, total_cost::text, reference_id::text,
              (SELECT COALESCE(src.origin_layer_id, src.id)::text
                 FROM inventory_allocations ia
                 JOIN inventory_ledger_entries src ON src.id = ia.inbound_entry_id
                WHERE ia.outbound_entry_id = inventory_ledger_entries.id
                LIMIT 1) AS origin_layer_id
         FROM inventory_ledger_entries
        WHERE company_id = $1 AND direction = 'OUT'
          AND reference_type = $2 AND reference_line_id = $3
          AND status <> 'CANCELLED'
        ORDER BY created_at, id`,
      [companyId, input.referenceType, input.referenceLineId],
    );

    const entries: InventoryLedgerEntry[] = [];
    let quantity = 0;
    let totalCost = 0;

    for (const out of outs.rows) {
      const qty = roundQuantity(Math.abs(Number(out.quantity)));
      if (!(qty > 0)) continue;
      const cost = roundMoney(Math.abs(Number(out.total_cost)));
      const result = await this.postInbound(client, companyId, postingDate, "OUTBOUND_REVERSAL", {
        item_id: out.item_id,
        warehouse_id: out.warehouse_id,
        location_id: out.location_id,
        batch_no: out.batch_no,
        serial_no: out.serial_no?.trim() || out.bin_code?.trim() || null,
        expiry_date: out.expiry_date,
        date_received: out.date_received,
        prod_date: out.prod_date,
        quantity: qty,
        unit_cost: roundUnitCost(cost / qty),
        reference_type: input.referenceType,
        reference_id: out.reference_id,
        reference_line_id: input.referenceLineId,
        origin_layer_id: out.origin_layer_id,
      });
      entries.push(result.ledgerEntry);
      quantity = roundQuantity(quantity + qty);
      totalCost = roundMoney(totalCost + result.totalCost);
    }

    return { quantity, totalCost, entries };
  }

  private static async postInbound(
    client: PoolClient,
    companyId: string,
    postingDate: string,
    transactionType: InventoryTransactionType,
    line: StockLineInput,
  ): Promise<InboundStockResult> {
    const quantity = roundQuantity(Number(line.quantity));

    assertPositiveQuantity(quantity);

    if (line.unit_cost === undefined) {
      throw new Error(
        "Inbound unit_cost is required. " +
          "Do not silently value receipts at zero.",
      );
    }

    const purchaseUnitCost = Number(line.unit_cost);
    assertNonNegativeCost(purchaseUnitCost);

    const { profile, balance } = await this.prepare(
      client,
      companyId,
      line.item_id,
      postingDate,
    );

    let effectiveUnitCost = purchaseUnitCost;
    let totalCost = roundMoney(quantity * purchaseUnitCost);
    let ppvAmount = 0;

    switch (profile.method) {
      case "FIFO": {
        const result = FifoCostingService.calculateInbound(
          quantity,
          purchaseUnitCost,
        );

        effectiveUnitCost = result.unitCost;
        totalCost = result.totalCost;
        break;
      }

      case "LIFO": {
        const result = LifoCostingService.calculateInbound(
          quantity,
          purchaseUnitCost,
        );

        effectiveUnitCost = result.unitCost;
        totalCost = result.totalCost;
        break;
      }

      case "WEIGHTED_AVERAGE": {
        const result = MovingAverageCostingService.calculateInbound(
          balance,
          quantity,
          purchaseUnitCost,
        );

        // Receipt layer retains original purchase cost.
        // Financial balance computes the company-wide average.
        effectiveUnitCost = result.purchaseUnitCost;
        totalCost = result.receiptValue;
        break;
      }

      case "STANDARD": {
        const result = StandardCostingService.calculateInbound(
          quantity,
          purchaseUnitCost,
          profile.fixedStandardCost ?? NaN,
        );

        effectiveUnitCost = result.standardUnitCost;
        totalCost = result.inventoryValue;
        ppvAmount = result.ppvAmount;
        break;
      }
    }

    // One tracking value: the serial number (bin_code is kept equal to it)
    const trackingCode = line.serial_no?.trim() || line.bin_code?.trim() || null;

    const inserted = await client.query<InventoryLedgerEntry>(
      `
      INSERT INTO inventory_ledger_entries (
        company_id,
        posting_date,
        transaction_type,
        reference_type,
        reference_id,
        reference_line_id,
        item_id,
        warehouse_id,
        location_id,
        bin_code,
        batch_no,
        serial_no,
        expiry_date,
        date_received,
        prod_date,
        quantity,
        remaining_quantity,
        unit_cost,
        original_unit_cost,
        total_cost,
        remaining_value,
        costing_method,
        origin_layer_id,
        direction,
        status
      )
      VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
        $11,$12,$13,$14,$15,$16,$16,$17,$18,
        $19,$19,$20,$21,'IN','OPEN'
      )
      RETURNING *
      `,
      [
        companyId,
        postingDate,
        transactionType,
        line.reference_type,
        line.reference_id,
        line.reference_line_id ?? null,
        line.item_id,
        line.warehouse_id,
        line.location_id ?? null,
        trackingCode,
        line.batch_no ?? null,
        trackingCode,
        line.expiry_date ?? null,
        line.date_received ?? null,
        line.prod_date ?? null,
        quantity,
        effectiveUnitCost,
        purchaseUnitCost,
        totalCost,
        profile.method,
        line.origin_layer_id ?? null,
      ],
    );

    const ledgerEntry = inserted.rows[0];

    if (!ledgerEntry) {
      throw new Error("Failed to create inbound ledger entry.");
    }

    await InventoryCostingService.applyMovement(client, balance, {
      companyId,
      itemId: line.item_id,
      warehouseId: line.warehouse_id,
      ledgerEntryId: ledgerEntry.id,
      postingDate,
      transactionType,
      direction: "IN",
      quantity,
      totalCost,
      costingMethod: profile.method,
      referenceType: line.reference_type,
      referenceId: line.reference_id,
      referenceLineId: line.reference_line_id,
    });

    await ItemCostSyncService.syncItemCost(
      client,
      companyId,
      line.item_id,
      balance,
    );

    return {
      ledgerEntry,
      ppvAmount,
      totalCost,
      unitCost: effectiveUnitCost,
    };
  }

  static async processOutboundStock(
    client: PoolClient,
    companyId: string,
    postingDate: string,
    transactionType: InventoryTransactionType,
    line: StockLineInput,
  ): Promise<OutboundStockResult> {
    this.assertSupportedMovement(transactionType);

    const quantity = roundQuantity(Number(line.quantity));

    assertPositiveQuantity(quantity);

    const { profile, balance } = await this.prepare(
      client,
      companyId,
      line.item_id,
      postingDate,
    );

    if (quantity > balance.quantityOnHand) {
      throw new Error(
        `Insufficient company-wide stock for item ${line.item_id}.`,
      );
    }

    // Lock and select the physical inbound layers.
    const allocations = await InventoryLayerAllocationService.allocate(client, {
      companyId,
      itemId: line.item_id,
      warehouseId: line.warehouse_id,
      quantity,
      method: profile.method,
      inboundEntryId: line.inbound_entry_id,
      sourceAllocationId: line.source_allocation_id,
      locationId: line.location_id,
      batchNo: line.batch_no,
      binCode: line.bin_code,
      serialNo: line.serial_no,
      expiryDate: line.expiry_date,
      reservationIds: line.reservation_ids ?? null,
      excludeTransferId: line.exclude_transfer_id ?? null,
    });

    let totalCost = this.calculateOutboundCost(
      profile,
      balance,
      quantity,
      allocations,
    );

    // The final company-wide issue must consume the exact
    // remaining inventory value, including rounding residue.
    if (roundQuantity(balance.quantityOnHand - quantity) === 0) {
      const difference = roundMoney(balance.inventoryValue - totalCost);

      if (Math.abs(difference) > 0.01) {
        throw new Error(
          "Final issue cost differs materially from " +
            "remaining inventory value. Reconcile before posting.",
        );
      }

      totalCost = roundMoney(balance.inventoryValue);
    }

    totalCost = roundMoney(totalCost);

    if (!Number.isFinite(totalCost) || totalCost < 0) {
      throw new Error("Invalid outbound inventory cost.");
    }

    const unitCost = roundUnitCost(totalCost / quantity);

    // Distribute the final financial cost across physical layers.
    // This is also used by consume(), ensuring the allocation
    // rows and outbound ledger entries receive matching values.
    const financialAllocations =
      InventoryLayerAllocationService.calculateFinancialAllocations(
        allocations,
        totalCost,
        profile.method,
      );

    const outboundEntries: InventoryLedgerEntry[] = [];

    // Create exactly one outbound ledger entry per physical layer.
    for (const allocation of financialAllocations) {
      const layer = allocation.layer;
      const trackingCode = getLayerTrackingCode(layer);

      const inserted = await client.query<InventoryLedgerEntry>(
        `
        INSERT INTO inventory_ledger_entries (
          company_id,
          posting_date,
          transaction_type,
          reference_type,
          reference_id,
          reference_line_id,
          item_id,
          warehouse_id,
          location_id,
          bin_code,
          batch_no,
          serial_no,
          expiry_date,
          date_received,
          prod_date,
          quantity,
          remaining_quantity,
          unit_cost,
          original_unit_cost,
          total_cost,
          costing_method,
          direction,
          status
        )
        VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
          $11,$12,$13,$14,$15,$16,0,$17,$18,$19,
          $20,'OUT','CLOSED'
        )
        RETURNING *
        `,
        [
          companyId,
          postingDate,
          transactionType,
          line.reference_type,
          line.reference_id,
          line.reference_line_id ?? null,
          line.item_id,
          line.warehouse_id,

          // Preserve the physical layer's actual location.
          layer.locationId,

          // bin_code and serial_no are mirrored aliases
          // for the canonical tracking value.
          trackingCode,
          layer.batchNo,
          trackingCode,

          layer.expiryDate,
          layer.dateReceived,
          layer.prodDate,
          allocation.quantity,
          allocation.financialUnitCost,
          layer.unitCost,
          allocation.financialCost,
          profile.method,
        ],
      );

      const outboundEntry = inserted.rows[0];

      if (!outboundEntry) {
        throw new Error(
          `Failed to create outbound ledger entry for layer ${layer.id}.`,
        );
      }

      outboundEntries.push(outboundEntry);
    }

    if (outboundEntries.length !== allocations.length) {
      throw new Error(
        "Outbound ledger entry count does not match physical layer allocation count.",
      );
    }

    // Save one allocation per physical layer. Each allocation
    // points to its own outbound ledger entry.
    await InventoryLayerAllocationService.consume(client, {
      companyId,
      itemId: line.item_id,
      warehouseId: line.warehouse_id,
      outboundEntryIds: outboundEntries.map((entry) => entry.id),
      outboundLineId: line.reference_line_id,
      sourceAllocationId: line.source_allocation_id,
      allocations,
      totalFinancialCost: totalCost,
      method: profile.method,
    });

    // Important: update the company-wide balance only once,
    // regardless of how many physical layers were consumed.
    //
    // This movement represents the whole dispatch, not one
    // particular physical outbound ledger entry.
    await InventoryCostingService.applyMovement(client, balance, {
      companyId,
      itemId: line.item_id,
      warehouseId: line.warehouse_id,
      ledgerEntryId: null,
      postingDate,
      transactionType,
      direction: "OUT",
      quantity,
      totalCost,
      costingMethod: profile.method,
      referenceType: line.reference_type,
      referenceId: line.reference_id,
      referenceLineId: line.reference_line_id,
    });

    await ItemCostSyncService.syncItemCost(
      client,
      companyId,
      line.item_id,
      balance,
    );

    const firstOutboundEntry = outboundEntries[0];

    if (!firstOutboundEntry) {
      throw new Error("No outbound ledger entries were created.");
    }

    return {
      // Keep existing callers working.
      outboundEntry: firstOutboundEntry,

      // New callers can inspect every physical layer entry.
      outboundEntries,

      totalCost,
      unitCost,
    };
  }

  private static calculateOutboundCost(
    profile: ItemCostingProfile,
    balance: InventoryCostBalance,
    quantity: number,
    allocations: PhysicalLayerAllocation[],
  ): number {
    if (profile.method === "WEIGHTED_AVERAGE") {
      return MovingAverageCostingService.calculateOutbound(balance, quantity)
        .totalCost;
    }

    if (profile.method === "STANDARD") {
      return StandardCostingService.calculateOutbound(
        quantity,
        profile.fixedStandardCost ?? NaN,
      ).totalCost;
    }

    // Explicit source selection can override the normal
    // FIFO/LIFO physical sequence. Cost always follows
    // the selected physical layers.
    const physicalTotal = roundMoney(
      allocations.reduce(
        (sum, allocation) => sum + allocation.physicalValue,
        0,
      ),
    );

    // Keep both costing strategies integrated and available
    // for document-level costing previews.
    if (profile.method === "FIFO") {
      return physicalTotal;
    }

    if (profile.method === "LIFO") {
      return physicalTotal;
    }

    throw new Error("Unsupported outbound costing method.");
  }
}
