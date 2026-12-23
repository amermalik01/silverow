// app/api/purchase-orders/[id]/lines/route.ts
//
// GET → { lines }: the order's lines with item / account / warehouse / location names and each
// line's own stock allocations (the same set the order form loads: no sales-order reservations
// or other child allocations). Dates are plain YYYY-MM-DD so they do not shift with time zones.

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_req: NextRequest, { params }: RouteContext) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await params;

    const result = await pool.query(
      `
    SELECT
      pol.*,
      (pol.quantity - COALESCE(pol.received_quantity, 0)) AS remaining_quantity,

      i.item_code,
      i.name AS item_name,

      gl.code AS account_code,
      gl.name AS account_name,

      w.code AS warehouse_code,
      w.name AS warehouse_name,

      wl.id AS location_id,
      wl.code AS location_code,
      wl.title AS location_name,

      u.name AS uom_name,
      u.code AS uom_code,

      es.site_no AS energy_site_no,
      (to_jsonb(es)->>'client_site_no') AS energy_client_site_no,

      COALESCE(
        (
          SELECT json_agg(
            json_build_object(
              'id', ia.id,
              'location_id', ia.warehouse_location_id,
              'location_code', al.code,
              'location_name', al.title,
              'quantity', ia.allocated_quantity,
              'batch_no', COALESCE(ia.batch_no, ''),
              'bin_code', COALESCE(ia.bin_code, ''),
              'serial_no', COALESCE(ia.serial_no, ''),
              'expiry_date', COALESCE(TO_CHAR(ia.expiry_date, 'YYYY-MM-DD'), ''),
              'date_received', COALESCE(TO_CHAR(ia.date_received, 'YYYY-MM-DD'), ''),
              'prod_date', COALESCE(TO_CHAR(ia.prod_date, 'YYYY-MM-DD'), '')
            )
            ORDER BY ia.created_at, ia.id
          )
          FROM inventory_allocations ia
          LEFT JOIN warehouse_locations al ON al.id = ia.warehouse_location_id AND al.company_id = $1
          WHERE ia.purchase_order_line_id = pol.id
            AND ia.company_id = $1
            AND ia.status = 'ACTIVE'
            AND ia.source_allocation_id IS NULL
            AND ia.sales_order_line_id IS NULL
        ),
        '[]'::json
      ) AS allocations

    FROM purchase_order_lines pol
    JOIN purchase_orders po ON po.id = pol.purchase_order_id AND po.company_id = $1
    LEFT JOIN items i ON i.id = pol.item_id AND i.company_id = $1
    LEFT JOIN chart_of_accounts gl ON gl.id = pol.gl_account_id AND gl.company_id = $1
    LEFT JOIN warehouses w ON w.id = pol.warehouse_id AND w.company_id = $1
    LEFT JOIN warehouse_locations wl ON wl.id::text = (to_jsonb(pol)->>'warehouse_location_id') AND wl.company_id = $1
    LEFT JOIN uoms u ON u.id = pol.uom_id
    -- Linked energy site (read through jsonb so this works before the column exists)
    LEFT JOIN energy_sites es
      ON es.id::text = (to_jsonb(pol)->>'energy_site_id') AND es.company_id = $1

    WHERE pol.company_id = $1 AND pol.purchase_order_id = $2 AND pol.is_deleted = false
    ORDER BY pol.line_no
    `,
      [companyId, id],
    );

    const lines = result.rows.map((line) => {
      const allocations = (Array.isArray(line.allocations) ? line.allocations : []).map((a: Record<string, unknown>) => ({
        ...a,
        location_id: String(a.location_id ?? ""),
        location_name: String(a.location_name ?? ""),
        quantity: Number(a.quantity) || 0,
      }));
      const allocated = allocations.reduce((s: number, a: { quantity: number }) => s + a.quantity, 0);
      return {
        ...line,
        allocations,
        initialAllocations: allocations,
        is_allocated: allocations.length > 0 && Math.abs(allocated - Number(line.quantity)) < 0.000001,
      };
    });

    return NextResponse.json({ lines });
  } catch (error) {
    console.error("GET Purchase Order Lines Error:", error);
    return NextResponse.json({ error: "Failed to fetch purchase order lines" }, { status: 500 });
  }
}
