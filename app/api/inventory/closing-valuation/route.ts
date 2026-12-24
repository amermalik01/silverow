// app/api/inventory/closing-valuation/route.ts
//
// Closing stock valuation (periodic inventory system).
// GET  ?as_of_date=YYYY-MM-DD   preview: stock value, inventory GL balance and adjustment per account
// POST { as_of_date }           post the adjustment journal at that date

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { InventoryClosingService } from "@/lib/services/inventory/inventory-closing.service";
import { InventorySettingsError } from "@/lib/services/inventory/inventory-settings.service";

function errorResponse(error: unknown) {
  if (error instanceof InventorySettingsError) {
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }
  console.error("[CLOSING_VALUATION_ERROR]", error);
  return NextResponse.json(
    { success: false, error: error instanceof Error ? error.message : "Closing stock valuation failed." },
    { status: 500 },
  );
}

export async function GET(req: NextRequest) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const asOf = new URL(req.url).searchParams.get("as_of_date") || new Date().toISOString().slice(0, 10);

  const client = await pool.connect();
  try {
    const data = await InventoryClosingService.preview(client, companyId, asOf);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return errorResponse(error);
  } finally {
    client.release();
  }
}

export async function POST(req: NextRequest) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { as_of_date?: string };
  const userId = req.headers.get("x-user-id") || null;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const data = await InventoryClosingService.post(client, companyId, String(body.as_of_date || ""), userId);
    await client.query("COMMIT");
    return NextResponse.json({ success: true, data });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    return errorResponse(error);
  } finally {
    client.release();
  }
}
