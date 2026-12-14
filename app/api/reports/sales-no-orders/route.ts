// app/api/reports/sales-no-orders/route.ts
//
// Customer With No Orders: customers who have not placed a sales order since a date.
// A customer counts as ordering when it has a sales order (not cancelled) dated on or
// after the date. Each customer shows its last order before that date, if any.
//
// GET ?sinceDate=yyyy-MM-dd&salespersonIds=uuid,uuid&includeInactive=true|false

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

const ids = (value: string | null) =>
  (value ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id));

const isDate = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const q = req.nextUrl.searchParams;
    const sinceDate = q.get("sinceDate");
    const salespersonIds = ids(q.get("salespersonIds"));
    const includeInactive = q.get("includeInactive") === "true";

    if (!isDate(sinceDate)) {
      return NextResponse.json({ error: "Please choose the 'Date Since'." }, { status: 400 });
    }

    const params: unknown[] = [companyId, sinceDate];
    const where = ["p.company_id = $1", "p.is_customer = true"];
    if (!includeInactive) where.push("LOWER(COALESCE(p.status::text, 'active')) = 'active'");
    if (salespersonIds.length) {
      params.push(salespersonIds);
      where.push(`p.salesperson_id = ANY($${params.length}::uuid[])`);
    }

    const result = await pool.query(
      `
      SELECT
        p.id,
        COALESCE(p.customer_code, '') AS customer_no,
        p.name AS customer_name,
        COALESCE(p.status::text, '') AS status,
        COALESCE(NULLIF(p.phone, ''), NULLIF(p.mobile, ''), '') AS phone,
        COALESCE(p.email, '') AS email,
        p.salesperson_id,
        COALESCE(NULLIF(e.display_name, ''), NULLIF(TRIM(CONCAT(e.first_name, ' ', e.last_name)), '')) AS salesperson,
        last_so.order_no AS last_order_no,
        to_char(last_so.order_date, 'YYYY-MM-DD') AS last_order_date,
        last_so.amount AS last_order_amount,
        (CURRENT_DATE - last_so.order_date) AS days_since_last_order,
        COALESCE(all_so.orders, 0) AS orders_before
      FROM parties p
      LEFT JOIN employees e ON e.id = p.salesperson_id
      -- Last order before the date
      LEFT JOIN LATERAL (
        SELECT
          so.order_no,
          so.order_date::date AS order_date,
          COALESCE(so.subtotal, 0) * COALESCE(NULLIF(so.exchange_rate, 0), 1) AS amount
        FROM sales_orders so
        WHERE so.company_id = p.company_id
          AND so.customer_id = p.id
          AND LOWER(COALESCE(so.status::text, '')) NOT IN ('cancelled', 'canceled')
          AND so.order_date::date < $2::date
        ORDER BY so.order_date DESC, so.created_at DESC
        LIMIT 1
      ) last_so ON true
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS orders
        FROM sales_orders so
        WHERE so.company_id = p.company_id
          AND so.customer_id = p.id
          AND LOWER(COALESCE(so.status::text, '')) NOT IN ('cancelled', 'canceled')
          AND so.order_date::date < $2::date
      ) all_so ON true
      WHERE ${where.join(" AND ")}
        AND NOT EXISTS (
          SELECT 1
          FROM sales_orders so
          WHERE so.company_id = p.company_id
            AND so.customer_id = p.id
            AND LOWER(COALESCE(so.status::text, '')) NOT IN ('cancelled', 'canceled')
            AND so.order_date::date >= $2::date
        )
      ORDER BY salesperson ASC NULLS LAST, last_so.order_date DESC NULLS LAST, p.customer_code ASC
      `,
      params,
    );

    const data = result.rows.map((r) => ({
      id: r.id,
      customer_no: r.customer_no,
      customer_name: r.customer_name,
      status: r.status,
      phone: r.phone,
      email: r.email,
      salesperson_id: r.salesperson_id,
      salesperson: r.salesperson || "",
      last_order_no: r.last_order_no || "",
      last_order_date: r.last_order_date || null,
      last_order_amount: r.last_order_amount === null ? null : Math.round(Number(r.last_order_amount) * 100) / 100,
      days_since_last_order: r.days_since_last_order === null ? null : Number(r.days_since_last_order),
      orders_before: Number(r.orders_before) || 0,
    }));

    return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Customer With No Orders Error:", err);
    return NextResponse.json({ error: "Failed to generate the customers with no orders." }, { status: 500 });
  }
}
