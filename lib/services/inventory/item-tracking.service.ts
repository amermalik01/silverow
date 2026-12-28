// lib/services/inventory/item-tracking.service.ts
//
// Item tracking rules (items.tracking_type), applied to every row of stock coming in:
//   NONE          nothing required
//   BATCH         every row needs a batch number
//   SERIAL        every row needs a serial number, quantity 1, serial not repeated and
//                 not already in stock for the item
//   BATCH_SERIAL  both
// The allocation modals apply the same rules (validateStockAllocations); this is the
// server-side check, so an import, an old draft or another client can't get round them.

import type { PoolClient } from "pg";

export type ItemTrackingType = "NONE" | "BATCH" | "SERIAL" | "BATCH_SERIAL";

export const TRACKING_TYPES: ItemTrackingType[] = ["NONE", "BATCH", "SERIAL", "BATCH_SERIAL"];

export const normalizeTrackingType = (value: unknown): ItemTrackingType => {
  const v = String(value ?? "").trim().toUpperCase();
  return (TRACKING_TYPES as string[]).includes(v) ? (v as ItemTrackingType) : "NONE";
};

export const needsBatch = (t: ItemTrackingType) => t === "BATCH" || t === "BATCH_SERIAL";
export const needsSerial = (t: ItemTrackingType) => t === "SERIAL" || t === "BATCH_SERIAL";

type Db = Pick<PoolClient, "query">;

/** Tracking type of each item (company-scoped). */
export async function getTrackingTypes(
  db: Db,
  companyId: string,
  itemIds: string[],
): Promise<Map<string, { type: ItemTrackingType; code: string }>> {
  const ids = [...new Set(itemIds.filter(Boolean).map(String))];
  const out = new Map<string, { type: ItemTrackingType; code: string }>();
  if (!ids.length) return out;
  const { rows } = await db.query<{ id: string; code: string | null; tracking_type: string | null }>(
    `SELECT id::text AS id, item_code AS code, tracking_type
       FROM items
      WHERE company_id = $1 AND id = ANY($2::uuid[])`,
    [companyId, ids],
  );
  for (const r of rows) out.set(r.id, { type: normalizeTrackingType(r.tracking_type), code: r.code || "" });
  return out;
}

export type TrackedInboundRow = {
  itemId: string;
  quantity: number;
  batchNo?: string | null;
  serialNo?: string | null;
  /** Where the row is, for the message (e.g. "Line 2"). */
  label?: string;
};

/**
 * Throws when a row breaks its item's tracking rule.
 *
 * `checkInStock`: serial numbers must not already be in stock for the item.
 * `excludeReferenceId`: stock brought in by this document doesn't count (re-posting).
 */
export async function assertInboundTracking(
  db: Db,
  companyId: string,
  rows: TrackedInboundRow[],
  options: { checkInStock?: boolean; excludeReferenceId?: string | null } = {},
): Promise<void> {
  const live = rows.filter((r) => r.itemId && Number(r.quantity || 0) > 0);
  if (!live.length) return;

  const types = await getTrackingTypes(db, companyId, live.map((r) => r.itemId));
  const seen = new Map<string, string>();
  const serialsToCheck: { itemId: string; serial: string; label: string; code: string }[] = [];

  for (const row of live) {
    const t = types.get(row.itemId);
    if (!t || t.type === "NONE") continue;
    const where = row.label ? `${row.label}: ` : "";
    const item = t.code ? `item ${t.code}` : "this item";

    if (needsBatch(t.type) && !String(row.batchNo ?? "").trim()) {
      throw new Error(`${where}${item} is batch tracked: enter a batch number.`);
    }

    if (needsSerial(t.type)) {
      const serial = String(row.serialNo ?? "").trim();
      if (!serial) throw new Error(`${where}${item} is serial tracked: enter a serial number for every unit.`);
      if (Math.abs(Number(row.quantity) - 1) > 0.000001) {
        throw new Error(`${where}${item} is serial tracked: each serial number is one unit (quantity 1 per row).`);
      }
      const key = `${row.itemId}|${serial.toUpperCase()}`;
      const first = seen.get(key);
      if (first !== undefined) {
        throw new Error(`${where}serial number ${serial} of ${item} is entered twice${first ? ` (also ${first})` : ""}.`);
      }
      seen.set(key, row.label || "");
      serialsToCheck.push({ itemId: row.itemId, serial, label: where, code: item });
    }
  }

  if (!options.checkInStock || !serialsToCheck.length) return;

  const { rows: inStock } = await db.query<{ item_id: string; serial: string }>(
    `SELECT DISTINCT ile.item_id::text AS item_id, UPPER(BTRIM(ile.serial_no)) AS serial
       FROM inventory_ledger_entries ile
      WHERE ile.company_id = $1
        AND ile.direction = 'IN'
        AND ile.remaining_quantity > 0
        AND ile.serial_no IS NOT NULL
        AND ile.item_id = ANY($2::uuid[])
        AND UPPER(BTRIM(ile.serial_no)) = ANY($3::text[])
        AND ($4::uuid IS NULL OR ile.reference_id IS DISTINCT FROM $4::uuid)`,
    [
      companyId,
      [...new Set(serialsToCheck.map((s) => s.itemId))],
      [...new Set(serialsToCheck.map((s) => s.serial.toUpperCase()))],
      options.excludeReferenceId ?? null,
    ],
  );
  const taken = new Set(inStock.map((r) => `${r.item_id}|${r.serial}`));
  for (const s of serialsToCheck) {
    if (taken.has(`${s.itemId}|${s.serial.toUpperCase()}`)) {
      throw new Error(`${s.label}serial number ${s.serial} of ${s.code} is already in stock.`);
    }
  }
}
