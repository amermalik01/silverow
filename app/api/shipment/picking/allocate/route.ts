// /api/shipment/picking/allocate/route.ts
import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authorize } from "@/lib/auth/authorize";
import { InventoryAllocationEngineService } from "@/lib/services/inventory/inventory-allocation-engine.service";

// Signed-in users only; the company is always the signed-in one, never one sent in the body.
export async function POST(req: NextRequest) {
  const auth = await authorize("signed-in");
  if (!auth.ok) return auth.response;
  const companyId = auth.ctx.companyId;

  const body = await req.json();

  const { itemId, warehouseId, quantity, method } = body;
  if (!itemId || !warehouseId || !(Number(quantity) > 0)) {
    return NextResponse.json({ error: "Choose the item, warehouse and a quantity above zero" }, { status: 400 });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const allocations = await InventoryAllocationEngineService.allocate(
      client,
      companyId,
      itemId,
      warehouseId,
      quantity,
      method === "FEFO" ? "FEFO" : "FIFO",
    );

    await client.query("COMMIT");

    return NextResponse.json({
      success: true,
      allocations,
    });
  } catch (err) {
    await client.query("ROLLBACK");

    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Allocation failed",
      },
      { status: 500 },
    );
  } finally {
    client.release();
  }
}
