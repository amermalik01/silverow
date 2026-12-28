// app/api/finance/item-journal/item-defaults/route.ts
//
// POST { item_ids: string[] } → per item: its default warehouse, tracking type and stock on hand per
// warehouse, in one request for any number of items. (Adding items used to make one
// default-warehouse request per item, and the lines one stock request per item.)

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { stockPositions } from "@/lib/services/inventory/stock-position.service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function handlePOST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as { item_ids?: unknown };
    const itemIds = [...new Set((Array.isArray(body.item_ids) ? body.item_ids : []).map(String))]
      .filter((id) => UUID.test(id))
      .slice(0, 500);
    if (!itemIds.length) return NextResponse.json({ success: true, data: {} });

    const [defaults, companyDefault, positions, tracking] = await Promise.all([
      // The item's own default warehouse
      pool.query<{ item_id: string; id: string; code: string | null; name: string | null }>(
        `SELECT DISTINCT ON (iw.item_id)
                iw.item_id::text AS item_id, w.id::text AS id, w.code, w.name
           FROM item_warehouses iw
           JOIN warehouses w ON w.id = iw.warehouse_id AND w.company_id = iw.company_id
          WHERE iw.company_id = $1
            AND iw.item_id = ANY($2::uuid[])
            AND iw.is_default = true
            AND iw.status = 1
            AND w.status = 1
          ORDER BY iw.item_id, iw.created_at`,
        [companyId, itemIds],
      ),
      // Otherwise the company's default warehouse
      pool.query<{ id: string; code: string | null; name: string | null }>(
        `SELECT w.id::text AS id, w.code, w.name
           FROM warehouses w
          WHERE w.company_id = $1 AND w.status = 1 AND w.is_default = true
          ORDER BY w.created_at
          LIMIT 1`,
        [companyId],
      ),
      stockPositions(companyId, { itemIds }),
      // Batch / serial tracking of each item
      pool.query<{ id: string; tracking_type: string | null }>(
        `SELECT id::text AS id, tracking_type FROM items WHERE company_id = $1 AND id = ANY($2::uuid[])`,
        [companyId, itemIds],
      ),
    ]);
    const trackingByItem = new Map(tracking.rows.map((r) => [r.id, r.tracking_type || "NONE"]));

    const fallback = companyDefault.rows[0] ?? null;
    const byItem = new Map(defaults.rows.map((r) => [r.item_id, r]));
    const data: Record<
      string,
      {
        default_warehouse: { id: string; code: string; name: string } | null;
        tracking_type: string;
        stock: Record<string, { on_hand: number; available: number }>;
      }
    > = {};
    for (const id of itemIds) {
      const w = byItem.get(id) ?? fallback;
      data[id] = {
        default_warehouse: w ? { id: w.id, code: w.code || "", name: w.name || "" } : null,
        tracking_type: trackingByItem.get(id) ?? "NONE",
        stock: {},
      };
    }
    for (const p of positions) {
      const entry = data[p.item_id];
      if (entry) entry.stock[p.warehouse_id] = { on_hand: p.on_hand, available: p.available };
    }

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("[ITEM_JOURNAL_ITEM_DEFAULTS_ERROR]", error);
    return NextResponse.json({ success: false, error: "Failed to load item defaults." }, { status: 500 });
  }
}

export const POST = withFinancePermission([["item_journal", "view"]], handlePOST);
