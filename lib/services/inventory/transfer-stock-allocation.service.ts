// lib/services/inventory/transfer-stock-allocation.service.ts
//
// Stock Transfer: stock on hand by location, stock allocation and the value-preserving move.
//
// Stock is read from the stock ledger (inventory_ledger_entries, IN layers with a remaining
// quantity), the same source as opening balances, receipts, item journals and the Items dashboard.
//
//  - Available in a layer = remaining quantity − quantity allocated to OTHER unposted transfers.
//  - The allocation picked in the modal is saved with the draft (transfer_line_allocations) and
//    is what posting moves: the chosen layers leave the source location and identical layers
//    (same batch, serial/bin, dates and cost) are created at the destination location.
//  - A transfer keeps the stock value: company-wide quantity and value do not change, so no
//    G/L entry is made.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";

import {
  InventoryCostingService,
  roundMoney,
  roundQuantity,
  roundUnitCost,
} from "./costing/inventory-costing.service";
import {
  InventoryLayerAllocationService,
  getLayerTrackingCode,
  type PhysicalLayerAllocation,
} from "./allocations/inventory-layer-allocation.service";
import { InventoryMovementService, type InventoryMovementLineInput } from "./inventory-movement.service";

export const TRANSFER_REFERENCE = "STOCK_TRANSFER";

/* ------------------------------------------------------------------ schema */

let schemaReady: Promise<void> | null = null;

/** Allocations saved with draft transfers. Ids are text so they match any key type. */
export function ensureTransferAllocationSchema(): Promise<void> {
  schemaReady ??= (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.transfer_line_allocations (
        id BIGSERIAL PRIMARY KEY,
        company_id TEXT NOT NULL,
        transfer_id TEXT NOT NULL,
        transfer_line_id TEXT NOT NULL,
        inbound_entry_id TEXT NOT NULL,
        location_id TEXT,
        batch_no TEXT,
        bin_code TEXT,
        expiry_date DATE,
        date_received DATE,
        prod_date DATE,
        quantity NUMERIC(18,6) NOT NULL CHECK (quantity > 0),
        unit_cost NUMERIC(18,6) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
    await pool.query(`CREATE INDEX IF NOT EXISTS transfer_line_allocations_transfer_idx ON public.transfer_line_allocations (company_id, transfer_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS transfer_line_allocations_layer_idx ON public.transfer_line_allocations (company_id, inbound_entry_id)`);
  })().catch((err) => {
    schemaReady = null;
    throw err;
  });
  return schemaReady;
}

/* ------------------------------------------------------------------ types */

export type TransferAllocationInput = {
  inbound_entry_id?: string | null;
  quantity?: number | string | null;
};

export type StockLayer = {
  id: string;
  inbound_entry_id: string;
  source_allocation_id: null;
  location_id: string;
  location_name: string;
  batch_no: string;
  bin_code: string;
  serial_no: string;
  expiry_date: string;
  date_received: string;
  prod_date: string;
  on_hand: number;
  reserved: number;
  available_quantity: number;
  available_qty: number;
  unit_cost: number;
};

export type LocationStock = { location_id: string; location_name: string; on_hand: number; available: number };

export type SavedAllocation = {
  inbound_entry_id: string;
  source_allocation_id: null;
  location_id: string;
  location_name: string;
  batch_no: string;
  bin_code: string;
  serial_no: string;
  expiry_date: string;
  date_received: string;
  prod_date: string;
  quantity: number;
  unit_cost: number;
};

type Queryable = Pick<PoolClient, "query">;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/* ------------------------------------------------------------------ stock */

/**
 * Open stock layers of an item in a warehouse (optionally one location), with what other
 * unposted transfers already hold. `excludeTransferId` = the transfer being edited.
 */
export async function stockLayers(
  db: Queryable,
  companyId: string,
  itemId: string,
  warehouseId: string,
  opts: { locationId?: string | null; excludeTransferId?: string | null } = {},
): Promise<StockLayer[]> {
  await ensureTransferAllocationSchema();
  const { rows } = await db.query(
    `
    SELECT
      ile.id::text AS id,
      COALESCE(ile.location_id::text, '') AS location_id,
      COALESCE(NULLIF(wl.title, ''), CASE WHEN ile.location_id IS NULL THEN 'No location' ELSE 'Location' END) AS location_name,
      COALESCE(ile.batch_no, '') AS batch_no,
      COALESCE(NULLIF(BTRIM(ile.serial_no), ''), NULLIF(BTRIM(ile.bin_code), ''), '') AS tracking,
      COALESCE(TO_CHAR(ile.expiry_date, 'YYYY-MM-DD'), '') AS expiry_date,
      COALESCE(TO_CHAR(ile.date_received, 'YYYY-MM-DD'), TO_CHAR(ile.posting_date, 'YYYY-MM-DD'), '') AS date_received,
      COALESCE(TO_CHAR(ile.prod_date, 'YYYY-MM-DD'), '') AS prod_date,
      ile.remaining_quantity AS on_hand,
      COALESCE(ile.remaining_value, ile.remaining_quantity * ile.unit_cost, 0) AS remaining_value,
      COALESCE(ile.unit_cost, 0) AS unit_cost,
      COALESCE(held.quantity, 0)
        -- stock held by sales orders, debit notes and negative item journals
        + COALESCE((
            SELECT SUM(r.quantity - r.consumed_quantity)
              FROM stock_reservations r
             WHERE r.company_id = ile.company_id
               AND r.layer_id = ile.id
               AND r.status = 'ACTIVE'
          ), 0) AS reserved
    FROM inventory_ledger_entries ile
    LEFT JOIN warehouse_locations wl ON wl.id = ile.location_id
    LEFT JOIN LATERAL (
      SELECT SUM(a.quantity) AS quantity
      FROM transfer_line_allocations a
      JOIN transfer_headers h ON h.id::text = a.transfer_id AND h.company_id::text = a.company_id
      WHERE a.company_id = ile.company_id::text
        AND a.inbound_entry_id = ile.id::text
        AND COALESCE(h.is_posted, false) = false
        AND ($5::text IS NULL OR a.transfer_id <> $5::text)
    ) held ON true
    WHERE ile.company_id = $1
      AND ile.item_id = $2
      AND ile.warehouse_id = $3
      AND ile.direction = 'IN'
      AND ile.remaining_quantity > 0
      AND ($4::uuid IS NULL OR ile.location_id = $4::uuid)
    ORDER BY ile.posting_date ASC, ile.created_at ASC, ile.id ASC
    `,
    [companyId, itemId, warehouseId, opts.locationId || null, opts.excludeTransferId || null],
  );

  return rows.map((r) => {
    const onHand = num(r.on_hand);
    const reserved = Math.min(onHand, num(r.reserved));
    const available = roundQuantity(Math.max(0, onHand - reserved));
    const unitCost = onHand > 0 ? roundUnitCost(num(r.remaining_value) / onHand) : num(r.unit_cost);
    return {
      id: String(r.id),
      inbound_entry_id: String(r.id),
      source_allocation_id: null,
      location_id: String(r.location_id || ""),
      location_name: String(r.location_name || ""),
      batch_no: String(r.batch_no || ""),
      bin_code: String(r.tracking || ""),
      serial_no: String(r.tracking || ""),
      expiry_date: String(r.expiry_date || ""),
      date_received: String(r.date_received || ""),
      prod_date: String(r.prod_date || ""),
      on_hand: onHand,
      reserved,
      available_quantity: available,
      available_qty: available,
      unit_cost: unitCost,
    };
  });
}

/** Stock of an item by location in a warehouse: on hand and available for a transfer. */
export async function stockByLocation(
  companyId: string,
  itemId: string,
  warehouseId: string,
  excludeTransferId?: string | null,
): Promise<LocationStock[]> {
  const layers = await stockLayers(pool, companyId, itemId, warehouseId, { excludeTransferId });
  const map = new Map<string, LocationStock>();
  for (const l of layers) {
    const row = map.get(l.location_id) ?? { location_id: l.location_id, location_name: l.location_name, on_hand: 0, available: 0 };
    row.on_hand = roundQuantity(row.on_hand + l.on_hand);
    row.available = roundQuantity(row.available + l.available_quantity);
    map.set(l.location_id, row);
  }
  return [...map.values()];
}

/* ------------------------------------------------------------------ saving */

export type TransferLineForAllocation = {
  lineId: string;
  lineNo: number;
  itemId: string;
  itemCode: string;
  qty: number;
  fromLocationId: string;
  allocations: TransferAllocationInput[];
};

/**
 * Check and save the allocations of a draft transfer (replacing what was saved).
 * Must run inside the caller's transaction after the transfer lines are written.
 * Allocations may be partial on a draft; posting needs them to equal the line quantity.
 */
export async function saveTransferAllocations(
  client: PoolClient,
  companyId: string,
  transferId: string,
  warehouseFromId: string,
  lines: TransferLineForAllocation[],
): Promise<void> {
  await ensureTransferAllocationSchema();
  await client.query(`DELETE FROM transfer_line_allocations WHERE company_id = $1::text AND transfer_id = $2::text`, [companyId, transferId]);

  // Layer availability is checked once per item / location
  const cache = new Map<string, Map<string, StockLayer>>();
  const usedOnLayer = new Map<string, number>();

  for (const line of lines) {
    const wanted = new Map<string, number>();
    for (const a of line.allocations ?? []) {
      const id = String(a.inbound_entry_id ?? "").trim();
      const qty = roundQuantity(num(a.quantity));
      if (!id || qty <= 0) continue;
      wanted.set(id, roundQuantity((wanted.get(id) ?? 0) + qty));
    }
    if (!wanted.size) continue;

    const label = `Line ${line.lineNo} (${line.itemCode || "item"})`;
    const total = roundQuantity([...wanted.values()].reduce((s, q) => s + q, 0));
    if (total > line.qty + 0.000001) {
      throw new Error(`${label}: ${total} is allocated but the transfer quantity is ${line.qty}.`);
    }

    const key = `${line.itemId}|${line.fromLocationId}`;
    if (!cache.has(key)) {
      const layers = await stockLayers(client, companyId, line.itemId, warehouseFromId, {
        locationId: line.fromLocationId,
        excludeTransferId: transferId,
      });
      cache.set(key, new Map(layers.map((l) => [l.inbound_entry_id, l])));
    }
    const layers = cache.get(key)!;

    for (const [layerId, qty] of wanted) {
      const layer = layers.get(layerId);
      if (!layer) {
        throw new Error(`${label}: an allocated stock batch is no longer in the source location. Allocate the line again.`);
      }
      const used = roundQuantity((usedOnLayer.get(layerId) ?? 0) + qty);
      if (used > layer.available_quantity + 0.000001) {
        const batch = layer.batch_no ? ` batch ${layer.batch_no}` : "";
        throw new Error(`${label}: only ${layer.available_quantity} is available in ${layer.location_name}${batch}.`);
      }
      usedOnLayer.set(layerId, used);

      await client.query(
        `INSERT INTO transfer_line_allocations
           (company_id, transfer_id, transfer_line_id, inbound_entry_id, location_id, batch_no, bin_code,
            expiry_date, date_received, prod_date, quantity, unit_cost)
         VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6, $7, $8::date, $9::date, $10::date, $11, $12)`,
        [
          companyId,
          transferId,
          line.lineId,
          layerId,
          layer.location_id || null,
          layer.batch_no || null,
          layer.bin_code || null,
          layer.expiry_date || null,
          layer.date_received || null,
          layer.prod_date || null,
          qty,
          layer.unit_cost,
        ],
      );
    }
  }
}

/** Saved allocations of a transfer, by transfer line id. */
export async function loadTransferAllocations(companyId: string, transferId: string): Promise<Map<string, SavedAllocation[]>> {
  await ensureTransferAllocationSchema();
  const { rows } = await pool.query(
    `SELECT a.transfer_line_id, a.inbound_entry_id, COALESCE(a.location_id, '') AS location_id,
            COALESCE(wl.title, '') AS location_name, COALESCE(a.batch_no, '') AS batch_no,
            COALESCE(a.bin_code, '') AS bin_code,
            COALESCE(TO_CHAR(a.expiry_date, 'YYYY-MM-DD'), '') AS expiry_date,
            COALESCE(TO_CHAR(a.date_received, 'YYYY-MM-DD'), '') AS date_received,
            COALESCE(TO_CHAR(a.prod_date, 'YYYY-MM-DD'), '') AS prod_date,
            a.quantity, a.unit_cost
       FROM transfer_line_allocations a
       LEFT JOIN warehouse_locations wl ON wl.id::text = a.location_id
      WHERE a.company_id = $1::text AND a.transfer_id = $2::text
      ORDER BY a.id`,
    [companyId, transferId],
  );
  const map = new Map<string, SavedAllocation[]>();
  for (const r of rows) {
    const list = map.get(String(r.transfer_line_id)) ?? [];
    list.push({
      inbound_entry_id: String(r.inbound_entry_id),
      source_allocation_id: null,
      location_id: String(r.location_id),
      location_name: String(r.location_name),
      batch_no: String(r.batch_no),
      bin_code: String(r.bin_code),
      serial_no: String(r.bin_code),
      expiry_date: String(r.expiry_date),
      date_received: String(r.date_received),
      prod_date: String(r.prod_date),
      quantity: num(r.quantity),
      unit_cost: num(r.unit_cost),
    });
    map.set(String(r.transfer_line_id), list);
  }
  return map;
}

/* ------------------------------------------------------------------ posting */

type PostLine = {
  id: string;
  lineNo: number;
  item_id: string;
  item_code: string;
  qty: number;
  uom: string | null;
  from_location_id: string;
  to_location_id: string;
};

/**
 * Move the stock of a transfer inside the caller's transaction:
 * for every allocated layer, an OUT entry at the source location and a new IN layer with the
 * same batch, tracking, dates and value at the destination location.
 * Lines without a saved allocation take their stock FIFO from the source location.
 */
export async function moveTransferStock(
  client: PoolClient,
  input: {
    companyId: string;
    transferId: string;
    transferNo: string;
    postingDate: string;
    warehouseFromId: string;
    warehouseToId: string;
    userId?: string | null;
    lines: PostLine[];
  },
): Promise<{ movedLines: number; layers: number; value: number }> {
  await ensureTransferAllocationSchema();
  const { companyId, transferId, warehouseFromId, warehouseToId, postingDate } = input;

  const savedRows = await client.query(
    `SELECT transfer_line_id, inbound_entry_id, quantity
       FROM transfer_line_allocations
      WHERE company_id = $1::text AND transfer_id = $2::text
      ORDER BY id`,
    [companyId, transferId],
  );
  const saved = new Map<string, { inbound: string; qty: number }[]>();
  for (const r of savedRows.rows) {
    const list = saved.get(String(r.transfer_line_id)) ?? [];
    list.push({ inbound: String(r.inbound_entry_id), qty: num(r.quantity) });
    saved.set(String(r.transfer_line_id), list);
  }

  const log: InventoryMovementLineInput[] = [];
  let layerCount = 0;
  let movedValue = 0;

  for (const line of input.lines) {
    const label = `Line ${line.lineNo} (${line.item_code || "item"})`;
    const qty = roundQuantity(line.qty);
    if (!(qty > 0)) throw new Error(`${label}: the quantity must be greater than zero.`);
    if (!line.from_location_id || !line.to_location_id) throw new Error(`${label}: choose the From and To locations.`);

    // Serialise with every other stock posting of this item
    await InventoryCostingService.lockBalance(client, companyId, line.item_id);

    const method = await costingMethod(client, companyId, line.item_id);
    const picks = saved.get(line.id) ?? [];
    let physical: PhysicalLayerAllocation[] = [];

    if (picks.length) {
      const total = roundQuantity(picks.reduce((s, p) => s + p.qty, 0));
      if (Math.abs(total - qty) > 0.000001) {
        throw new Error(`${label}: ${total} is allocated but the transfer quantity is ${qty}. Update the allocation before posting.`);
      }
      for (const p of picks) {
        try {
          const part = await InventoryLayerAllocationService.allocate(client, {
            companyId,
            itemId: line.item_id,
            warehouseId: warehouseFromId,
            quantity: p.qty,
            method: "FIFO",
            inboundEntryId: p.inbound,
            locationId: line.from_location_id,
            excludeTransferId: transferId,
          });
          physical = physical.concat(part);
        } catch {
          throw new Error(`${label}: an allocated batch no longer has ${p.qty} in the source location. Allocate the line again.`);
        }
      }
    } else {
      try {
        physical = await InventoryLayerAllocationService.allocate(client, {
          companyId,
          itemId: line.item_id,
          warehouseId: warehouseFromId,
          quantity: qty,
          method: "FIFO",
          locationId: line.from_location_id,
          excludeTransferId: transferId,
        });
      } catch {
        throw new Error(`${label}: there is not enough stock in the source location for ${qty}.`);
      }
    }

    // Value moves with the layers: financial cost = physical value of each layer
    const physicalTotal = roundMoney(physical.reduce((s, a) => s + a.physicalValue, 0));
    const financial = InventoryLayerAllocationService.calculateFinancialAllocations(physical, physicalTotal, "FIFO");

    const outIds: string[] = [];
    for (const a of financial) {
      const layer = a.layer;
      const tracking = getLayerTrackingCode(layer);
      const unitCost = roundUnitCost(a.financialCost / a.quantity);

      const out = await client.query<{ id: string }>(
        `INSERT INTO inventory_ledger_entries (
           company_id, posting_date, transaction_type, reference_type, reference_id, reference_line_id,
           item_id, warehouse_id, location_id, bin_code, batch_no, serial_no,
           expiry_date, date_received, prod_date,
           quantity, remaining_quantity, unit_cost, original_unit_cost, total_cost,
           costing_method, direction, status)
         VALUES ($1,$2,'STOCK_TRANSFER_OUT',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,0,$16,$17,$18,$19,'OUT','CLOSED')
         RETURNING id`,
        [
          companyId, postingDate, TRANSFER_REFERENCE, transferId, line.id,
          line.item_id, warehouseFromId, layer.locationId, tracking, layer.batchNo, tracking,
          layer.expiryDate, layer.dateReceived, layer.prodDate,
          a.quantity, unitCost, layer.unitCost, a.financialCost, method,
        ],
      );
      outIds.push(out.rows[0].id);

      await client.query(
        `INSERT INTO inventory_ledger_entries (
           company_id, posting_date, transaction_type, reference_type, reference_id, reference_line_id,
           item_id, warehouse_id, location_id, bin_code, batch_no, serial_no,
           expiry_date, date_received, prod_date,
           quantity, remaining_quantity, unit_cost, original_unit_cost, total_cost, remaining_value,
           costing_method, direction, status, origin_layer_id)
         VALUES ($1,$2,'STOCK_TRANSFER_IN',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15,$16,$17,$18,$18,$19,'IN','OPEN',
                 (SELECT COALESCE(src.origin_layer_id, src.id) FROM inventory_ledger_entries src WHERE src.id = $20::uuid))`,
        [
          companyId, postingDate, TRANSFER_REFERENCE, transferId, line.id,
          line.item_id, warehouseToId, line.to_location_id, tracking, layer.batchNo, tracking,
          layer.expiryDate, layer.dateReceived, layer.prodDate,
          a.quantity, unitCost, layer.unitCost, a.financialCost, method,
          layer.id,
        ],
      );

      log.push(
        { item_id: line.item_id, warehouse_id: warehouseFromId, location_id: layer.locationId, uom_id: null, quantity: a.quantity, unit_cost: unitCost, movement_direction: "OUT", batch_no: layer.batchNo, serial_no: tracking, expiry_date: layer.expiryDate },
        { item_id: line.item_id, warehouse_id: warehouseToId, location_id: line.to_location_id, uom_id: null, quantity: a.quantity, unit_cost: unitCost, movement_direction: "IN", batch_no: layer.batchNo, serial_no: tracking, expiry_date: layer.expiryDate },
      );
      layerCount += 1;
      movedValue = roundMoney(movedValue + a.financialCost);
    }

    // Link each OUT entry to its source layer and reduce the source layer
    await InventoryLayerAllocationService.consume(client, {
      companyId,
      itemId: line.item_id,
      warehouseId: warehouseFromId,
      outboundEntryIds: outIds,
      outboundLineId: line.id,
      allocations: physical,
      totalFinancialCost: physicalTotal,
      method: "FIFO",
    });
  }

  // Movement log (inventory transactions). The stock ledger above is the source of truth;
  // a failure in the older snapshot function must not block the transfer.
  await client.query("SAVEPOINT transfer_movement_log");
  try {
    await InventoryMovementService.postTransaction(client, {
      company_id: companyId,
      transaction_type: "TRANSFER",
      posting_date: postingDate,
      reference_type: TRANSFER_REFERENCE,
      reference_id: transferId,
      created_by: input.userId ?? null,
      lines: log,
    });
    await client.query("RELEASE SAVEPOINT transfer_movement_log");
  } catch (err) {
    await client.query("ROLLBACK TO SAVEPOINT transfer_movement_log");
    console.warn(`[stock transfer] movement log skipped for ${input.transferNo}:`, err instanceof Error ? err.message : err);
  }

  return { movedLines: input.lines.length, layers: layerCount, value: movedValue };
}

async function costingMethod(client: PoolClient, companyId: string, itemId: string): Promise<string> {
  const { rows } = await client.query(`SELECT costing_method FROM items WHERE company_id = $1 AND id = $2`, [companyId, itemId]);
  const m = String(rows[0]?.costing_method || "FIFO").toUpperCase();
  return ["FIFO", "LIFO", "WEIGHTED_AVERAGE", "STANDARD"].includes(m) ? m : "FIFO";
}
