// lib/services/purchase-orders/po-pricing.service.ts
//
// Purchase Order line defaults in batches (one request for many lines):
//
//   resolvePurchasePrices  unit cost per line: the supplier's (or the general) active purchase
//                          price list price on the date, with its volume discount for the
//                          quantity; else the item's standard cost. Same rules as
//                          /api/purchase-orders/resolve-price, in one query for all lines.
//   purchaseItemDefaults   for items being added: default warehouse, unit cost and VAT %
//                          (what used to take three requests per item).

import { pool } from "@/lib/db";

export type PriceRequestLine = { key: string; item_id: string; quantity: number };

/** Which price lists apply: purchase (supplier) or sales (customer). */
export type PriceSide = "PURCHASE" | "SALES";
// Fallback price per side when no price list applies (fixed column names, not user input)
const FALLBACK_COLUMN: Record<PriceSide, string> = { PURCHASE: "standard_cost", SALES: "standard_sales_price" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Date().toISOString().slice(0, 10);

/** Unit cost per line key. Unknown items are left out. */
export async function resolvePurchasePrices(
  companyId: string,
  input: {
    /** Supplier (purchase) or customer (sales) the price lists are for. */
    supplierId?: string | null;
    postingDate?: string | null;
    lines: PriceRequestLine[];
    side?: PriceSide;
  },
): Promise<Record<string, number>> {
  const side: PriceSide = input.side === "SALES" ? "SALES" : "PURCHASE";
  const lines = input.lines.filter((l) => l && l.key && UUID.test(String(l.item_id))).slice(0, 1000);
  if (!lines.length) return {};
  const date = input.postingDate && DATE.test(input.postingDate) ? input.postingDate : today();
  const supplier = input.supplierId && UUID.test(input.supplierId) ? input.supplierId : null;

  const { rows } = await pool.query(
    `
    WITH req AS (
      SELECT * FROM unnest($3::text[], $4::uuid[], $5::numeric[]) AS r(key, item_id, qty)
    )
    SELECT r.key, i.${FALLBACK_COLUMN[side]}::float8 AS standard_cost,
           rule.offered_price::float8 AS offered_price,
           vd.discount_type, vd.discount_value::float8 AS discount_value, vd.discounted_price::float8 AS discounted_price
      FROM req r
      JOIN items i ON i.id = r.item_id AND i.company_id = $1
      LEFT JOIN LATERAL (
        SELECT pli.id, pli.offered_price, pli.has_volume_discount
          FROM price_list_items pli
          JOIN price_lists pl ON pl.id = pli.price_list_id
         WHERE pli.item_id = r.item_id
           AND pl.company_id = $1
           AND pl.list_type = $7
           AND pl.status = 1
           AND pl.start_date <= $2::date
           AND pl.end_date >= $2::date
           AND (pl.party_id = $6::uuid OR pl.party_id IS NULL)
         ORDER BY CASE WHEN pl.party_id IS NOT NULL THEN 0 ELSE 1 END
         LIMIT 1
      ) rule ON true
      LEFT JOIN LATERAL (
        SELECT d.discount_type, d.discount_value, d.discounted_price
          FROM price_list_volume_discounts d
         WHERE rule.has_volume_discount
           AND d.price_list_item_id = rule.id
           AND d.min_order_qty <= r.qty
         ORDER BY d.min_order_qty DESC
         LIMIT 1
      ) vd ON true
    `,
    [
      companyId,
      date,
      lines.map((l) => String(l.key)),
      lines.map((l) => l.item_id),
      lines.map((l) => (Number(l.quantity) > 0 ? Number(l.quantity) : 1)),
      supplier,
      side,
    ],
  );

  const out: Record<string, number> = {};
  for (const r of rows) {
    let cost = Number(r.standard_cost || 0);
    if (r.offered_price !== null && r.offered_price !== undefined) {
      cost = Number(r.offered_price || cost);
      if (r.discounted_price && Number(r.discounted_price) > 0) cost = Number(r.discounted_price);
      else if (r.discount_type === "PERCENTAGE") cost = cost * (1 - Number(r.discount_value || 0) / 100);
      else if (r.discount_type === "FIXED_AMOUNT") cost = Math.max(0, cost - Number(r.discount_value || 0));
    }
    out[String(r.key)] = cost;
  }
  return out;
}

export type ItemDefaults = {
  item_id: string;
  warehouse: { id: string; code: string; name: string } | null;
  unit_cost: number;
  vat_percent: number;
  /** Batch / serial tracking of the item (the allocation modal enforces it). */
  tracking_type: string;
};

/** Warehouse, unit cost and VAT % for items being added to an order — one round trip. */
export async function purchaseItemDefaults(
  companyId: string,
  input: {
    supplierId?: string | null;
    postingDate?: string | null;
    vatBusinessGroupId?: string | null;
    items: { item_id: string; vat_product_group_id?: string | null }[];
    side?: PriceSide;
  },
): Promise<Record<string, ItemDefaults>> {
  const items = input.items.filter((i) => UUID.test(String(i.item_id))).slice(0, 500);
  if (!items.length) return {};
  const ids = [...new Set(items.map((i) => i.item_id))];
  const productGroups = [...new Set(items.map((i) => i.vat_product_group_id).filter((g): g is string => Boolean(g && UUID.test(g))))];
  const business = input.vatBusinessGroupId && UUID.test(input.vatBusinessGroupId) ? input.vatBusinessGroupId : null;

  const [itemWarehouses, companyWarehouse, prices, vat, tracking] = await Promise.all([
    pool.query(
      `SELECT DISTINCT ON (iw.item_id) iw.item_id::text AS item_id, w.id::text AS id, w.code, w.name
         FROM item_warehouses iw
         JOIN warehouses w ON w.id = iw.warehouse_id
        WHERE iw.company_id = $1 AND iw.item_id = ANY($2::uuid[])
          AND iw.is_default = true AND iw.status = 1 AND w.status = 1
        ORDER BY iw.item_id`,
      [companyId, ids],
    ),
    pool.query(
      `SELECT w.id::text AS id, w.code, w.name FROM warehouses w
        WHERE w.company_id = $1 AND w.status = 1 AND w.is_default = true
        ORDER BY w.created_at ASC LIMIT 1`,
      [companyId],
    ),
    resolvePurchasePrices(companyId, {
      supplierId: input.supplierId,
      postingDate: input.postingDate,
      lines: ids.map((id) => ({ key: id, item_id: id, quantity: 1 })),
      side: input.side,
    }),
    business && productGroups.length
      ? pool.query(
          `SELECT vat_product_group_id::text AS product_group, vat_rate::float8 AS vat_rate
             FROM vat_posting_setup
            WHERE company_id = $1 AND vat_business_group_id = $2 AND vat_product_group_id = ANY($3::uuid[])`,
          [companyId, business, productGroups],
        )
      : Promise.resolve({ rows: [] as { product_group: string; vat_rate: number }[] }),
    pool.query<{ id: string; tracking_type: string | null }>(
      `SELECT id::text AS id, tracking_type FROM items WHERE company_id = $1 AND id = ANY($2::uuid[])`,
      [companyId, ids],
    ),
  ]);
  const trackingByItem = new Map(tracking.rows.map((r) => [r.id, r.tracking_type || "NONE"]));

  type Wh = { id: string; code: string; name: string };
  const warehouseByItem = new Map<string, Wh>(
    itemWarehouses.rows.map((r): [string, Wh] => [String(r.item_id), { id: String(r.id), code: String(r.code ?? ""), name: String(r.name ?? "") }]),
  );
  const fallback = companyWarehouse.rows[0]
    ? { id: String(companyWarehouse.rows[0].id), code: String(companyWarehouse.rows[0].code ?? ""), name: String(companyWarehouse.rows[0].name ?? "") }
    : null;
  const vatByGroup = new Map<string, number>(
    (vat.rows as { product_group: string; vat_rate: number }[]).map((r): [string, number] => [String(r.product_group), Number(r.vat_rate || 0)]),
  );

  const out: Record<string, ItemDefaults> = {};
  for (const i of items) {
    out[i.item_id] = {
      item_id: i.item_id,
      warehouse: warehouseByItem.get(i.item_id) ?? fallback,
      unit_cost: prices[i.item_id] ?? 0,
      vat_percent: i.vat_product_group_id ? (vatByGroup.get(i.vat_product_group_id) ?? 0) : 0,
      tracking_type: trackingByItem.get(i.item_id) ?? "NONE",
    };
  }
  return out;
}

/** Sales prices: the customer's (or the general) SALES price list, else the item's sales price. */
export const resolveSalesPrices = (
  companyId: string,
  input: { customerId?: string | null; postingDate?: string | null; lines: PriceRequestLine[] },
) =>
  resolvePurchasePrices(companyId, {
    supplierId: input.customerId,
    postingDate: input.postingDate,
    lines: input.lines,
    side: "SALES",
  });

/** Warehouse, unit price and VAT % for items added to a sales order — one round trip. */
export const salesItemDefaults = (
  companyId: string,
  input: {
    customerId?: string | null;
    postingDate?: string | null;
    vatBusinessGroupId?: string | null;
    items: { item_id: string; vat_product_group_id?: string | null }[];
  },
) =>
  purchaseItemDefaults(companyId, {
    supplierId: input.customerId,
    postingDate: input.postingDate,
    vatBusinessGroupId: input.vatBusinessGroupId,
    items: input.items,
    side: "SALES",
  });
