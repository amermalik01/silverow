// app/api/finance/item-journal/master-data/route.ts
//
// What the item journal screen needs before it can show lines, in one request:
// the company's active warehouses and all their locations. (It used to load the warehouses,
// then make one locations request per warehouse.)

import { NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { withFinancePermission } from "@/lib/services/finance/finance-access";

async function handleGET() {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

    const [warehouses, locations] = await Promise.all([
      pool.query(
        `SELECT w.id::text AS id, w.code, w.name
           FROM warehouses w
          WHERE w.company_id = $1 AND w.status = 1
          ORDER BY w.code NULLS LAST, w.name`,
        [companyId],
      ),
      pool.query(
        `SELECT wl.id::text AS id, wl.title, wl.code, wl.warehouse_id::text AS warehouse_id, wl.is_primary
           FROM warehouse_locations wl
          WHERE wl.company_id = $1 AND wl.status = 1
          ORDER BY wl.warehouse_id, wl.is_primary DESC NULLS LAST, wl.title, wl.code`,
        [companyId],
      ),
    ]);

    return NextResponse.json({
      success: true,
      warehouses: warehouses.rows.map((w) => ({ id: w.id, code: w.code || "", name: w.name || "" })),
      locations: locations.rows.map((l) => ({
        id: l.id,
        title: l.title || l.code || "",
        warehouse_id: l.warehouse_id,
      })),
    });
  } catch (error) {
    console.error("[ITEM_JOURNAL_MASTER_DATA_ERROR]", error);
    return NextResponse.json({ success: false, error: "Failed to load warehouses and locations." }, { status: 500 });
  }
}

export const GET = withFinancePermission([["item_journal", "view"]], handleGET);
