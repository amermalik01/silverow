// app/api/inventory/transfer-stock/available-batches/route.ts
//
// Stock Transfer allocation modal: the open stock layers (stock ledger) of an item in the
// source warehouse, optionally one location, with what other unposted transfers already hold.
// GET ?item_id=&warehouse_id=&location_id=&transfer_id=

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";
import { stockLayers } from "@/lib/services/inventory/transfer-stock-allocation.service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

    const params = new URL(req.url).searchParams;
    const itemId = params.get("item_id");
    const warehouseId = params.get("warehouse_id");
    const locationId = params.get("location_id") || null;
    const transferId = params.get("transfer_id") || null;

    if (!itemId || !warehouseId) {
      return NextResponse.json({ success: false, error: "item_id and warehouse_id are required." }, { status: 400 });
    }
    if (locationId && !UUID.test(locationId)) {
      return NextResponse.json({ success: false, error: "location_id is not valid." }, { status: 400 });
    }

    const data = (await stockLayers(pool, companyId, itemId, warehouseId, { locationId, excludeTransferId: transferId })).filter(
      (layer) => layer.available_quantity > 0,
    );

    return NextResponse.json({ success: true, count: data.length, data });
  } catch (error) {
    console.error("[STOCK_TRANSFER_AVAILABLE_BATCHES_ERROR]", error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Failed to fetch available stock." },
      { status: 500 },
    );
  }
}
