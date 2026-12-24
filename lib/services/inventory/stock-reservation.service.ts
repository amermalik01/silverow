// lib/services/inventory/stock-reservation.service.ts
//
// One definition of available stock, and the holds documents place on it.
//
//   Stock layer   an open IN entry of the stock ledger (inventory_ledger_entries): what
//                 receipts, opening balances, positive journals, returns and transfers in
//                 create. Its remaining_quantity is real stock on hand.
//   Hold          a reservation (stock_reservations) of part of one layer for a document line
//                 that has not shipped yet: SALES_ORDER, DEBIT_NOTE, ITEM_JOURNAL (negative).
//                 Unposted stock transfers hold layers in transfer_line_allocations.
//   Available     remaining_quantity − holds of other documents − transfer holds.
//
// Every allocation modal reads availableLayers(); every document saves its picks with
// saveLineReservations(); shipping / posting consumes the holds (consume()), so stock that
// has left never shows as available again.

import type { PoolClient } from "pg";

import { InventoryCostingService } from "./costing/inventory-costing.service";
import { ensureTransferAllocationSchema } from "./transfer-stock-allocation.service";

export type ReservationDocumentType = "SALES_ORDER" | "DEBIT_NOTE" | "ITEM_JOURNAL";

type Queryable = Pick<PoolClient, "query">;

const EPS = 0.000001;
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round6 = (v: number) => Math.round((v + Number.EPSILON) * 1e6) / 1e6;

export type AvailableLayer = {
  layer_id: string;
  item_id: string;
  warehouse_id: string;
  location_id: string | null;
  location_name: string | null;
  batch_no: string | null;
  serial_no: string | null;
  expiry_date: string | null;
  date_received: string | null;
  prod_date: string | null;
  posting_date: string | null;
  /** Quantity the layer came in with. */
  received_quantity: number;
  /** Still in stock. */
  on_hand: number;
  /** Held by other documents and unposted transfers. */
  held_by_others: number;
  /** on_hand − held_by_others (never below zero). */
  available: number;
  unit_cost: number;
  transaction_type: string | null;
  reference_type: string | null;
  reference_line_id: string | null;
};

export type ReservationRow = {
  id: string;
  layer_id: string;
  document_type: ReservationDocumentType;
  document_id: string;
  document_line_id: string;
  item_id: string;
  warehouse_id: string;
  location_id: string | null;
  location_name: string | null;
  batch_no: string | null;
  serial_no: string | null;
  expiry_date: string | null;
  date_received: string | null;
  prod_date: string | null;
  unit_cost: number;
  quantity: number;
  consumed_quantity: number;
  /** quantity − consumed_quantity */
  open_quantity: number;
  status: string;
};

export type ReservationPick = { layer_id: string; quantity: number };

export type AvailableLayersOptions = {
  itemId: string;
  warehouseId?: string | null;
  locationId?: string | null;
  /** Holds of this document do not count against it (editing the document). */
  excludeDocument?: { type: ReservationDocumentType; id: string } | null;
  /** Holds of this transfer do not count against it. */
  excludeTransferId?: string | null;
  /** Only layers received on these purchase order lines (debit note: return what was bought). */
  purchaseOrderLineIds?: string[] | null;
  /** Layers with nothing available are left out unless true. */
  includeEmpty?: boolean;
};

/**
 * SQL of the quantity held on a layer `ile` by others. Parameters: $1 company, then the
 * caller's own numbered parameters for the excluded document type / id and transfer id.
 */
function heldSql(docTypeParam: string, docIdParam: string, transferParam: string): string {
  return `(
      COALESCE((
        SELECT SUM(r.quantity - r.consumed_quantity)
          FROM stock_reservations r
         WHERE r.company_id = ile.company_id
           AND r.layer_id = ile.id
           AND r.status = 'ACTIVE'
           AND NOT (r.document_type = ${docTypeParam}::text AND r.document_id::text = ${docIdParam}::text)
      ), 0)
      +
      COALESCE((
        SELECT SUM(a.quantity)
          FROM transfer_line_allocations a
          JOIN transfer_headers h ON h.id::text = a.transfer_id AND h.company_id::text = a.company_id
         WHERE a.company_id = ile.company_id::text
           AND a.inbound_entry_id = ile.id::text
           AND COALESCE(h.is_posted, false) = false
           AND a.transfer_id <> COALESCE(${transferParam}::text, '')
      ), 0)
    )`;
}

function mapLayer(r: Record<string, unknown>): AvailableLayer {
  const onHand = num(r.on_hand);
  const held = num(r.held_by_others);
  return {
    layer_id: String(r.layer_id),
    item_id: String(r.item_id),
    warehouse_id: String(r.warehouse_id),
    location_id: (r.location_id as string) ?? null,
    location_name: (r.location_name as string) ?? null,
    batch_no: (r.batch_no as string) || null,
    serial_no: (r.serial_no as string) || null,
    expiry_date: (r.expiry_date as string) || null,
    date_received: (r.date_received as string) || null,
    prod_date: (r.prod_date as string) || null,
    posting_date: (r.posting_date as string) || null,
    received_quantity: num(r.received_quantity),
    on_hand: onHand,
    held_by_others: held,
    available: Math.max(0, round6(onHand - held)),
    unit_cost: num(r.unit_cost),
    transaction_type: (r.transaction_type as string) ?? null,
    reference_type: (r.reference_type as string) ?? null,
    reference_line_id: (r.reference_line_id as string) ?? null,
  };
}

const LAYER_COLUMNS = `
  ile.id::text AS layer_id,
  ile.item_id::text AS item_id,
  ile.warehouse_id::text AS warehouse_id,
  ile.location_id::text AS location_id,
  wl.title AS location_name,
  NULLIF(BTRIM(ile.batch_no), '') AS batch_no,
  COALESCE(NULLIF(BTRIM(ile.serial_no), ''), NULLIF(BTRIM(ile.bin_code), '')) AS serial_no,
  TO_CHAR(ile.expiry_date, 'YYYY-MM-DD') AS expiry_date,
  TO_CHAR(COALESCE(ile.date_received, ile.posting_date), 'YYYY-MM-DD') AS date_received,
  TO_CHAR(ile.prod_date, 'YYYY-MM-DD') AS prod_date,
  TO_CHAR(ile.posting_date, 'YYYY-MM-DD') AS posting_date,
  ile.quantity AS received_quantity,
  ile.remaining_quantity AS on_hand,
  ile.unit_cost,
  ile.transaction_type::text AS transaction_type,
  ile.reference_type::text AS reference_type,
  ile.reference_line_id::text AS reference_line_id
`;

const RESERVATION_COLUMNS = `
  r.id::text AS id,
  r.layer_id::text AS layer_id,
  r.document_type,
  r.document_id::text AS document_id,
  r.document_line_id::text AS document_line_id,
  r.item_id::text AS item_id,
  r.warehouse_id::text AS warehouse_id,
  r.location_id::text AS location_id,
  wl.title AS location_name,
  r.batch_no,
  r.serial_no,
  TO_CHAR(r.expiry_date, 'YYYY-MM-DD') AS expiry_date,
  TO_CHAR(r.date_received, 'YYYY-MM-DD') AS date_received,
  TO_CHAR(r.prod_date, 'YYYY-MM-DD') AS prod_date,
  r.unit_cost,
  r.quantity,
  r.consumed_quantity,
  r.status
`;

function mapReservation(r: Record<string, unknown>): ReservationRow {
  const quantity = num(r.quantity);
  const consumed = num(r.consumed_quantity);
  return {
    id: String(r.id),
    layer_id: String(r.layer_id),
    document_type: r.document_type as ReservationDocumentType,
    document_id: String(r.document_id),
    document_line_id: String(r.document_line_id),
    item_id: String(r.item_id),
    warehouse_id: String(r.warehouse_id),
    location_id: (r.location_id as string) ?? null,
    location_name: (r.location_name as string) ?? null,
    batch_no: (r.batch_no as string) || null,
    serial_no: (r.serial_no as string) || null,
    expiry_date: (r.expiry_date as string) || null,
    date_received: (r.date_received as string) || null,
    prod_date: (r.prod_date as string) || null,
    unit_cost: num(r.unit_cost),
    quantity,
    consumed_quantity: consumed,
    open_quantity: Math.max(0, round6(quantity - consumed)),
    status: String(r.status),
  };
}

export const StockReservationService = {
  /**
   * Open stock layers of an item (optionally one warehouse / location / PO line) with what
   * is still available for the given document. Use-by date first (FEFO), then oldest first.
   */
  async availableLayers(db: Queryable, companyId: string, opts: AvailableLayersOptions): Promise<AvailableLayer[]> {
    await ensureTransferAllocationSchema();

    const params: unknown[] = [
      companyId,
      opts.itemId,
      opts.excludeDocument?.type ?? "",
      opts.excludeDocument?.id ?? "",
      opts.excludeTransferId ?? null,
    ];
    const where: string[] = [
      "ile.company_id = $1",
      "ile.item_id = $2",
      "ile.direction = 'IN'",
      "ile.remaining_quantity > 0",
    ];
    if (opts.warehouseId) {
      params.push(opts.warehouseId);
      where.push(`ile.warehouse_id = $${params.length}`);
    }
    if (opts.locationId) {
      params.push(opts.locationId);
      where.push(`ile.location_id = $${params.length}`);
    }
    if (opts.purchaseOrderLineIds && opts.purchaseOrderLineIds.length) {
      params.push(opts.purchaseOrderLineIds);
      // Stock received on these PO lines: the receipt layer itself, or a layer it was
      // transferred into (and back) since. The warehouse filter above keeps it to stock
      // that is in the debit note's warehouse now.
      where.push(`COALESCE(ile.origin_layer_id, ile.id) IN (
          SELECT rl.id
            FROM inventory_ledger_entries rl
            JOIN purchase_receipt_lines prl ON prl.id = rl.reference_line_id
           WHERE rl.company_id = ile.company_id
             AND rl.direction = 'IN'
             AND rl.reference_type = 'PURCHASE_RECEIPT'
             AND prl.company_id = ile.company_id
             AND prl.purchase_order_line_id = ANY($${params.length}::uuid[])
             AND COALESCE(prl.is_deleted, false) = false
        )`);
    }

    const { rows } = await db.query(
      `SELECT ${LAYER_COLUMNS},
              ${heldSql("$3", "$4", "$5")} AS held_by_others
         FROM inventory_ledger_entries ile
         LEFT JOIN warehouse_locations wl ON wl.id = ile.location_id
        WHERE ${where.join(" AND ")}
        ORDER BY ile.expiry_date ASC NULLS LAST, ile.posting_date ASC, ile.created_at ASC, ile.id ASC`,
      params,
    );
    const layers = rows.map(mapLayer);
    return opts.includeEmpty ? layers : layers.filter((l) => l.available > EPS);
  },

  /** Open holds of document lines (open_quantity > 0), oldest first. */
  async lineReservations(
    db: Queryable,
    companyId: string,
    type: ReservationDocumentType,
    lineIds: string[],
    opts: { includeClosed?: boolean } = {},
  ): Promise<ReservationRow[]> {
    if (!lineIds.length) return [];
    const { rows } = await db.query(
      `SELECT ${RESERVATION_COLUMNS}
         FROM stock_reservations r
         LEFT JOIN warehouse_locations wl ON wl.id = r.location_id
        WHERE r.company_id = $1
          AND r.document_type = $2
          AND r.document_line_id = ANY($3::uuid[])
          ${opts.includeClosed ? "AND r.status <> 'RELEASED'" : "AND r.status = 'ACTIVE' AND r.quantity > r.consumed_quantity"}
        ORDER BY r.created_at, r.id`,
      [companyId, type, lineIds],
    );
    return rows.map(mapReservation);
  },

  /**
   * Replaces the open holds of one document line with `picks` (one per layer). Checks each
   * layer belongs to the line's item and warehouse and still has the quantity available,
   * under the item's stock lock, so two documents can't hold the same stock.
   * Holds already partly consumed (shipped) are kept as they are.
   */
  async saveLineReservations(
    client: PoolClient,
    companyId: string,
    doc: { type: ReservationDocumentType; id: string; lineId: string; itemId: string; warehouseId: string; label?: string },
    picks: ReservationPick[],
    opts: { maxQuantity?: number } = {},
  ): Promise<number> {
    const label = doc.label || "This line";

    // Same lock order as every stock posting: item balance first, then the layers
    await InventoryCostingService.lockBalance(client, companyId, doc.itemId);

    await client.query(
      `DELETE FROM stock_reservations
        WHERE company_id = $1 AND document_type = $2 AND document_line_id = $3
          AND status = 'ACTIVE' AND consumed_quantity = 0`,
      [companyId, doc.type, doc.lineId],
    );

    const byLayer = new Map<string, number>();
    for (const p of picks) {
      const qty = round6(num(p.quantity));
      if (qty < 0) throw new Error(`${label}: an allocated quantity can't be negative.`);
      if (!p.layer_id || qty <= EPS) continue;
      byLayer.set(String(p.layer_id), round6((byLayer.get(String(p.layer_id)) ?? 0) + qty));
    }

    const total = round6([...byLayer.values()].reduce((s, q) => s + q, 0));
    if (opts.maxQuantity !== undefined && total > opts.maxQuantity + EPS) {
      throw new Error(`${label}: ${total} is allocated but the line quantity is ${opts.maxQuantity}.`);
    }
    if (!byLayer.size) return 0;

    await ensureTransferAllocationSchema();
    const layerIds = [...byLayer.keys()];
    const { rows } = await client.query(
      `SELECT ${LAYER_COLUMNS},
              ${heldSql("$3", "$4", "$5")} AS held_by_others,
              ile.direction
         FROM inventory_ledger_entries ile
         LEFT JOIN warehouse_locations wl ON wl.id = ile.location_id
        WHERE ile.company_id = $1
          AND ile.id = ANY($2::uuid[])
        FOR UPDATE OF ile`,
      // Nothing excluded: this line's open holds were just removed, and other lines of the
      // same document must not hold the same stock twice
      [companyId, layerIds, "", "", null],
    );
    const layers = new Map(rows.map((r) => [String(r.layer_id), { ...mapLayer(r), direction: String(r.direction) }]));

    for (const [layerId, qty] of byLayer) {
      const layer = layers.get(layerId);
      if (!layer || layer.direction !== "IN") {
        throw new Error(`${label}: an allocated stock batch was not found. Allocate the line again.`);
      }
      if (layer.item_id !== String(doc.itemId) || layer.warehouse_id !== String(doc.warehouseId)) {
        throw new Error(`${label}: an allocated batch belongs to another item or warehouse.`);
      }
      if (qty > layer.available + EPS) {
        const what = [layer.batch_no && `batch ${layer.batch_no}`, layer.serial_no && `serial ${layer.serial_no}`, layer.location_name]
          .filter(Boolean)
          .join(", ");
        throw new Error(
          `${label}: only ${layer.available} is available${what ? ` in ${what}` : ""} (${qty} allocated). Allocate the line again.`,
        );
      }
      await client.query(
        `INSERT INTO stock_reservations (
           company_id, layer_id, item_id, warehouse_id, location_id, batch_no, serial_no,
           expiry_date, date_received, prod_date, unit_cost,
           document_type, document_id, document_line_id, quantity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::date, $10::date, $11, $12, $13, $14, $15)`,
        [
          companyId,
          layerId,
          layer.item_id,
          layer.warehouse_id,
          layer.location_id,
          layer.batch_no,
          layer.serial_no,
          layer.expiry_date,
          layer.date_received,
          layer.prod_date,
          layer.unit_cost,
          doc.type,
          doc.id,
          doc.lineId,
          qty,
        ],
      );
    }
    return total;
  },

  /** Frees the open holds of document lines (deleted lines, cancelled documents). */
  async releaseLines(client: Queryable, companyId: string, type: ReservationDocumentType, lineIds: string[]): Promise<void> {
    if (!lineIds.length) return;
    await client.query(
      `DELETE FROM stock_reservations
        WHERE company_id = $1 AND document_type = $2 AND document_line_id = ANY($3::uuid[])
          AND status = 'ACTIVE' AND consumed_quantity = 0`,
      [companyId, type, lineIds],
    );
    await client.query(
      `UPDATE stock_reservations SET status = 'RELEASED', updated_at = NOW()
        WHERE company_id = $1 AND document_type = $2 AND document_line_id = ANY($3::uuid[])
          AND status = 'ACTIVE'`,
      [companyId, type, lineIds],
    );
  },

  /** Records that `quantity` of a hold has left stock (shipped / returned / written off). */
  async consume(client: Queryable, companyId: string, reservationId: string, quantity: number): Promise<void> {
    const qty = round6(num(quantity));
    if (qty <= EPS) return;
    const res = await client.query(
      `UPDATE stock_reservations
          SET consumed_quantity = LEAST(quantity, consumed_quantity + $3),
              status = CASE WHEN quantity - (consumed_quantity + $3) <= 0.000001 THEN 'CONSUMED' ELSE status END,
              consumed_at = NOW(),
              updated_at = NOW()
        WHERE id = $1 AND company_id = $2 AND status = 'ACTIVE'`,
      [reservationId, companyId, qty],
    );
    if (res.rowCount !== 1) {
      throw new Error("A stock reservation being shipped is no longer active. Allocate the line again.");
    }
  },

  /** Open holds of a document line's quantity (sum), e.g. for quantity_reserved. */
  async openQuantity(db: Queryable, companyId: string, type: ReservationDocumentType, lineId: string): Promise<number> {
    const { rows } = await db.query(
      `SELECT COALESCE(SUM(quantity - consumed_quantity), 0) AS q
         FROM stock_reservations
        WHERE company_id = $1 AND document_type = $2 AND document_line_id = $3 AND status = 'ACTIVE'`,
      [companyId, type, lineId],
    );
    return num(rows[0]?.q);
  },
};

export default StockReservationService;
