// /app/api/sales/sales-orders/[id]/shipment/route.ts
// Ships sales order lines. Signed-in users of the order's company only: every line must belong
// to this order, and every reservation, stock and line change is limited to that company.
import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authorize } from "@/lib/auth/authorize";
import { InventoryAllocationService } from "@/lib/services/inventory/inventory-allocation.service";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authorize("signed-in");
  if (!auth.ok) return auth.response;
  const companyId = auth.ctx.companyId;

  const { id: orderId } = await params;
  const body = await req.json();
  const { lines } = body as {
    lines: Array<{
      salesOrderLineId: string;
      itemId: string;
      warehouseId: string;
      quantity: number;
    }>;
  };

  if (!Array.isArray(lines) || !lines.length) {
    return NextResponse.json({ error: "No lines to ship" }, { status: 400 });
  }
  if (lines.some((l) => !(Number(l.quantity) > 0))) {
    return NextResponse.json({ error: "Each quantity must be more than zero" }, { status: 400 });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // The order and its lines must be this company's
    const owned = await client.query<{ id: string }>(
      `SELECT sol.id::text AS id
         FROM sales_order_lines sol
         JOIN sales_orders so ON so.id = sol.sales_order_id AND so.company_id = sol.company_id
        WHERE so.id::text = $1 AND so.company_id = $2 AND sol.id::text = ANY($3::text[])`,
      [orderId, companyId, lines.map((l) => String(l.salesOrderLineId))],
    );
    const ownedIds = new Set(owned.rows.map((r) => r.id));
    if (lines.some((l) => !ownedIds.has(String(l.salesOrderLineId)))) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Sales order or line not found" }, { status: 404 });
    }

    for (const line of lines) {
      // 1. Locate the reservation active for this Sales Order Line row
      const resResult = await client.query<{ id: string; company_id: string }>(
        `
        SELECT id, company_id 
        FROM inventory_reservations
        WHERE line_reference_id = $1
          AND company_id = $2
          AND reference_type = 'SALES_ORDER'
          AND status IN ('OPEN', 'PARTIAL', 'ALLOCATED')
        LIMIT 1
        `,
        [line.salesOrderLineId, companyId]
      );

      if (!resResult.rows.length) {
        throw new Error(`No active reservation entry found for Order Line row: ${line.salesOrderLineId}`);
      }

      const reservation = resResult.rows[0];

      // 2. Process reservation depletion and status changes
      await InventoryAllocationService.consumeReservation(
        client,
        reservation.id,
        line.quantity
      );

      // 3. Subtract physical item balances directly out of the Warehouse stock
      await client.query(
        `
        UPDATE inventory_stock
        SET 
          quantity_on_hand = GREATEST(0, quantity_on_hand - $1),
          updated_at = now()
        WHERE company_id = $2
          AND item_id = $3
          AND warehouse_id = $4
        `,
        [line.quantity, reservation.company_id, line.itemId, line.warehouseId]
      );

      // 4. Record new physical values directly to the Sales Order document row
      await client.query(
        `
        UPDATE sales_order_lines
        SET 
          shipped_quantity = COALESCE(shipped_quantity, 0) + $1,
          quantity_reserved = GREATEST(0, COALESCE(quantity_reserved, 0) - $1)
        WHERE id = $2 AND company_id = $3
        `,
        [line.quantity, line.salesOrderLineId, companyId]
      );
    }

    await client.query("COMMIT");
    return NextResponse.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Shipment route failed:", err);
    return NextResponse.json(
      { error: "Shipment processing failed" },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}