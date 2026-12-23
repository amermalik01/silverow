// app/api/sales/sales-orders/[id]/lines/route.ts
//
// Lines of a sales order with their stock reservations. Same data (and the same code) as
// the order screen: SalesOrderService.loadLines. (This route used to return each
// reservation with its own row id and no source_allocation_id, so the next save failed.)

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { SalesOrderService } from "@/lib/services/sales/sales-order.service";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    const companyId = await getCompanyId();
    const { id } = await params;

    if (!companyId) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const [orderResult, lines] = await Promise.all([
      pool.query(`SELECT id FROM sales_orders WHERE id = $1 AND company_id = $2 LIMIT 1`, [id, companyId]),
      SalesOrderService.loadLines(pool, companyId, id),
    ]);

    if (!orderResult.rows.length) {
      return NextResponse.json({ success: false, error: "Sales order not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, lines });
  } catch (err) {
    console.error("Sales order lines error:", err);
    return NextResponse.json({ success: false, error: "Failed to load sales order lines" }, { status: 500 });
  }
}
