// app/api/inventory/transfer-stock/location-stock/route.ts
//
// Stock Transfer lines: an item's stock by location in a warehouse, for the
// "Location (qty)" labels of the From / To location lists.
// GET ?item_id=&warehouse_id=&transfer_id=
//   → { data: [{ location_id, location_name, on_hand, available }] }
// `available` leaves out what other unposted transfers already hold.

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { stockByLocation } from "@/lib/services/inventory/transfer-stock-allocation.service";

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

    const params = new URL(req.url).searchParams;
    const itemId = params.get("item_id");
    const warehouseId = params.get("warehouse_id");
    if (!itemId || !warehouseId) {
      return NextResponse.json({ success: false, error: "item_id and warehouse_id are required." }, { status: 400 });
    }

    const data = await stockByLocation(companyId, itemId, warehouseId, params.get("transfer_id") || null);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("[STOCK_TRANSFER_LOCATION_STOCK_ERROR]", error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Failed to load location stock." },
      { status: 500 },
    );
  }
}
