// app/api/sales/sales-returns/[id]/lines/route.ts
//
// Lines of a credit note with their return allocations. Same data (and the same code) as the
// credit note screen: SalesReturnService.loadLines.

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { SalesReturnService } from "@/lib/services/sales/sales-return.service";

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

    const [noteResult, lines] = await Promise.all([
      pool.query(`SELECT id FROM credit_notes WHERE id = $1 AND company_id = $2 LIMIT 1`, [id, companyId]),
      SalesReturnService.loadLines(pool, companyId, id),
    ]);

    if (!noteResult.rows.length) {
      return NextResponse.json({ success: false, error: "Credit note not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, lines });
  } catch (err) {
    console.error("Credit note lines error:", err);
    return NextResponse.json({ success: false, error: "Failed to load credit note lines" }, { status: 500 });
  }
}
