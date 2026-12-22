// app/api/inventory/items/[id]/warehouse-stock/route.ts
//
// An item's stock per warehouse for the signed-in company: on hand (stock ledger),
// reserved (sales-order reservations + draft stock transfers) and available.
// Same figures as the item card (ItemActivityService / warehouseStockQuery).

import { NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";
import { withItemPermission } from "@/lib/services/inventory/item-access";
import { warehouseStockQuery } from "@/lib/services/inventory/item-activity.service";
import { ensureTransferAllocationSchema } from "@/lib/services/inventory/transfer-stock-allocation.service";

type Params = { params: Promise<{ id: string }> };

async function handleGET(_request: Request, { params }: Params) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Item ID is required" }, { status: 400 });

  try {
    await ensureTransferAllocationSchema();
    const result = await pool.query(warehouseStockQuery, [companyId, id]);
    return NextResponse.json(
      result.rows.map((row) => ({
        warehouse_id: row.warehouse_id,
        warehouse_name: row.warehouse_name,
        warehouse_code: row.warehouse_code,
        location_id: row.location_id,
        location_name: row.location_title,
        quantity: Number(row.quantity) || 0,
        reserved_quantity: Number(row.reserved_quantity) || 0,
        available_quantity: Number(row.available_quantity) || 0,
        average_cost: Number(row.average_cost) || 0,
        batch_no: row.batch_no,
        serial_no: row.serial_no,
        last_movement_at: row.last_movement_at,
      })),
    );
  } catch (error) {
    console.error("Item warehouse stock error:", error);
    return NextResponse.json({ error: "Failed to load warehouse stock" }, { status: 500 });
  }
}

// Role permissions (Setup › Roles › Items), see lib/services/inventory/item-access.ts
export const GET = withItemPermission("view", handleGET);
