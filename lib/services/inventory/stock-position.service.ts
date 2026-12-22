// lib/services/inventory/stock-position.service.ts
//
// One definition of an item's stock position per warehouse, used by every listing that shows
// Total / Allocated / Available stock (warehouse lookup, item card, stock availability report).
//
//   On hand   = remaining quantity of the open IN layers in the stock ledger
//               (inventory_ledger_entries) — what opening balances, receipts, journals,
//               shipments and transfers post to.
//   Allocated = outstanding sales-order reservations (capped by the line's quantity_reserved)
//             + stock held by unposted stock transfers (transfer_line_allocations).
//   Available = On hand − Allocated (never below zero).

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";

import { ensureTransferAllocationSchema } from "./transfer-stock-allocation.service";

export type StockPosition = {
  item_id: string;
  warehouse_id: string;
  on_hand: number;
  stock_value: number;
  sales_reserved: number;
  transfer_held: number;
  allocated: number;
  available: number;
};

type Queryable = Pick<PoolClient, "query">;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * SQL (CTEs + final SELECT) for stock positions. Parameters:
 *   $1 company id · $2 item ids (uuid[] or NULL = all) · $3 warehouse ids (uuid[] or NULL = all)
 * Call ensureTransferAllocationSchema() before running it.
 */
export const STOCK_POSITION_SQL = `
  WITH on_hand AS (
    SELECT
      ile.item_id,
      ile.warehouse_id,
      SUM(ile.remaining_quantity) AS quantity,
      SUM(COALESCE(ile.remaining_value, ile.remaining_quantity * ile.unit_cost, 0)) AS stock_value
    FROM inventory_ledger_entries ile
    WHERE ile.company_id = $1
      AND ile.direction = 'IN'
      AND ile.status <> 'CANCELLED'
      AND ile.remaining_quantity > 0
      AND ($2::uuid[] IS NULL OR ile.item_id = ANY($2::uuid[]))
      AND ($3::uuid[] IS NULL OR ile.warehouse_id = ANY($3::uuid[]))
    GROUP BY ile.item_id, ile.warehouse_id
  ),
  sales_lines AS (
    SELECT
      ia.item_id,
      sol.warehouse_id,
      sol.id AS sales_order_line_id,
      SUM(ia.allocated_quantity) AS allocated_quantity,
      GREATEST(COALESCE(sol.quantity_reserved, 0), 0) AS reserved_quantity
    FROM inventory_allocations ia
    JOIN sales_order_lines sol
      ON sol.id = ia.sales_order_line_id
     AND sol.company_id = ia.company_id
    WHERE ia.company_id = $1
      AND ia.status = 'ACTIVE'
      AND ia.outbound_entry_id IS NULL
      AND ia.inbound_entry_id IS NULL
      AND ia.source_allocation_id IS NOT NULL
      AND ia.sales_order_line_id IS NOT NULL
      AND COALESCE(sol.is_deleted, false) = false
      AND ($2::uuid[] IS NULL OR ia.item_id = ANY($2::uuid[]))
      AND ($3::uuid[] IS NULL OR sol.warehouse_id = ANY($3::uuid[]))
    GROUP BY ia.item_id, sol.warehouse_id, sol.id, sol.quantity_reserved
  ),
  sales_reserved AS (
    SELECT item_id, warehouse_id, SUM(LEAST(allocated_quantity, reserved_quantity)) AS quantity
    FROM sales_lines
    GROUP BY item_id, warehouse_id
  ),
  transfer_held AS (
    SELECT
      tl.item_id,
      h.warehouse_from_id AS warehouse_id,
      SUM(a.quantity) AS quantity
    FROM transfer_line_allocations a
    JOIN transfer_headers h
      ON h.id::text = a.transfer_id
     AND h.company_id::text = a.company_id
    JOIN transfer_lines tl
      ON tl.id::text = a.transfer_line_id
    WHERE h.company_id = $1
      AND COALESCE(h.is_posted, false) = false
      AND ($2::uuid[] IS NULL OR tl.item_id = ANY($2::uuid[]))
      AND ($3::uuid[] IS NULL OR h.warehouse_from_id = ANY($3::uuid[]))
    GROUP BY tl.item_id, h.warehouse_from_id
  ),
  keys AS (
    SELECT item_id, warehouse_id FROM on_hand
    UNION SELECT item_id, warehouse_id FROM sales_reserved
    UNION SELECT item_id, warehouse_id FROM transfer_held
  )
  SELECT
    k.item_id::text AS item_id,
    k.warehouse_id::text AS warehouse_id,
    COALESCE(o.quantity, 0) AS on_hand,
    COALESCE(o.stock_value, 0) AS stock_value,
    COALESCE(s.quantity, 0) AS sales_reserved,
    COALESCE(t.quantity, 0) AS transfer_held
  FROM keys k
  LEFT JOIN on_hand o ON o.item_id = k.item_id AND o.warehouse_id = k.warehouse_id
  LEFT JOIN sales_reserved s ON s.item_id = k.item_id AND s.warehouse_id = k.warehouse_id
  LEFT JOIN transfer_held t ON t.item_id = k.item_id AND t.warehouse_id = k.warehouse_id
  WHERE k.warehouse_id IS NOT NULL
`;

/** Stock positions by item and warehouse (filters optional). */
export async function stockPositions(
  companyId: string,
  filters: { itemIds?: string[] | null; warehouseIds?: string[] | null } = {},
  db: Queryable = pool,
): Promise<StockPosition[]> {
  await ensureTransferAllocationSchema();
  const items = filters.itemIds?.filter(Boolean);
  const warehouses = filters.warehouseIds?.filter(Boolean);
  const { rows } = await db.query(STOCK_POSITION_SQL, [companyId, items?.length ? items : null, warehouses?.length ? warehouses : null]);
  return rows.map((r) => {
    const onHand = num(r.on_hand);
    const sales = num(r.sales_reserved);
    const transfer = num(r.transfer_held);
    const allocated = sales + transfer;
    return {
      item_id: String(r.item_id),
      warehouse_id: String(r.warehouse_id),
      on_hand: onHand,
      stock_value: num(r.stock_value),
      sales_reserved: sales,
      transfer_held: transfer,
      allocated,
      available: Math.max(0, onHand - allocated),
    };
  });
}

/** Stock positions summed per warehouse (one item, or all items when itemId is empty). */
export async function stockByWarehouse(
  companyId: string,
  opts: { itemId?: string | null; warehouseIds?: string[] | null } = {},
): Promise<Map<string, { on_hand: number; allocated: number; available: number; sales_reserved: number; transfer_held: number }>> {
  const rows = await stockPositions(companyId, { itemIds: opts.itemId ? [opts.itemId] : null, warehouseIds: opts.warehouseIds });
  const map = new Map<string, { on_hand: number; allocated: number; available: number; sales_reserved: number; transfer_held: number }>();
  for (const r of rows) {
    const w = map.get(r.warehouse_id) ?? { on_hand: 0, allocated: 0, available: 0, sales_reserved: 0, transfer_held: 0 };
    w.on_hand += r.on_hand;
    w.allocated += r.allocated;
    w.available += r.available;
    w.sales_reserved += r.sales_reserved;
    w.transfer_held += r.transfer_held;
    map.set(r.warehouse_id, w);
  }
  return map;
}
