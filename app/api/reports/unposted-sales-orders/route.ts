// app/api/reports/unposted-sales-orders/route.ts
//
// Unposted Sales Orders: sales orders not posted (invoiced) yet and not cancelled.
//
// GET ?fromDate&toDate&reportType=By Order Date|By Posting Date|By Delivery Date
//     &customerIds&salespersonIds&orderStageIds
//
// Salesperson is the employee matched from the order's salesperson field; the order
// stage is the stage set on the order (common_order_stages). Amounts are in local
// currency, taken from the order lines (header totals as a fallback).

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { salespersonLateral } from "@/lib/reports/sales-lines";

export const dynamic = "force-dynamic";

const ids = (value: string | null) =>
  (value ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id));

const isDate = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

export async function GET(req: NextRequest) {
  const companyId = await getCompanyId();
  if (!companyId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = req.nextUrl.searchParams;
  const fromDate = q.get("fromDate");
  const toDate = q.get("toDate");
  const reportType = q.get("reportType") || "By Order Date";
  const customerIds = ids(q.get("customerIds"));
  const salespersonIds = ids(q.get("salespersonIds"));
  const orderStageIds = ids(q.get("orderStageIds"));

  const params: unknown[] = [companyId];
  const where: string[] = [
    "so.company_id = $1",
    "COALESCE(so.is_posted, false) = false",
    "LOWER(COALESCE(so.status::text, '')) NOT IN ('cancelled', 'canceled', 'invoiced')",
  ];

  if (isDate(fromDate) && isDate(toDate)) {
    params.push(fromDate, toDate);
    const dateExpr =
      reportType === "By Posting Date"
        ? "COALESCE(so.posting_date, so.order_date)::date"
        : reportType === "By Delivery Date"
          ? "COALESCE(so.delivery_date, so.requested_delivery_date)::date"
          : "so.order_date::date";
    where.push(`${dateExpr} BETWEEN $${params.length - 1}::date AND $${params.length}::date`);
  }
  if (customerIds.length) {
    params.push(customerIds);
    where.push(`so.customer_id = ANY($${params.length}::uuid[])`);
  }
  if (salespersonIds.length) {
    params.push(salespersonIds);
    where.push(`sp.id = ANY($${params.length}::uuid[])`);
  }
  if (orderStageIds.length) {
    params.push(orderStageIds);
    where.push(`so.stage_id = ANY($${params.length}::uuid[])`);
  }

  try {
    const result = await pool.query(
      `
      SELECT
        so.id,
        to_char(so.order_date::date, 'YYYY-MM-DD') AS order_date,
        so.order_no,
        COALESCE(p.customer_code, NULLIF(to_jsonb(so)->>'customer_no', ''), '') AS cust_no,
        COALESCE(p.name, NULLIF(so.customer_name, ''), '—') AS customer_name,
        COALESCE(sp.name, NULLIF(so.salesperson, '')) AS salesperson,
        to_char(so.requested_delivery_date::date, 'YYYY-MM-DD') AS req_delivery_date,
        to_char(so.delivery_date::date, 'YYYY-MM-DD') AS delivery_date,
        COALESCE(l.net, so.subtotal, 0) * x.rate AS amount_lcy,
        (COALESCE(l.net, so.subtotal, 0) + COALESCE(l.vat, so.vat_amount, 0)) * x.rate AS amount_incl_vat_lcy,
        COALESCE(cos.name, INITCAP(REPLACE(COALESCE(so.status::text, ''), '_', ' '))) AS order_stage
      FROM sales_orders so
      LEFT JOIN parties p ON p.id = so.customer_id
      LEFT JOIN common_order_stages cos ON cos.id = so.stage_id
      LEFT JOIN LATERAL (
        SELECT
          SUM(COALESCE(ol.net_amount, COALESCE(ol.quantity, 0) * COALESCE(ol.unit_price, 0) - COALESCE(ol.discount_amount, 0))) AS net,
          SUM(COALESCE(ol.vat_amount, 0)) AS vat
        FROM sales_order_lines ol
        WHERE ol.sales_order_id = so.id AND COALESCE(ol.is_deleted, false) = false
      ) l ON true
      CROSS JOIN LATERAL (
        SELECT
          COALESCE(NULLIF(so.exchange_rate, 0), 1) AS rate,
          NULLIF(so.salesperson, '') AS sp_text
      ) x
      ${salespersonLateral("x.sp_text", "so.company_id")}
      WHERE ${where.join(" AND ")}
      ORDER BY so.order_date DESC, so.order_no DESC
      `,
      params,
    );

    const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;

    return NextResponse.json(
      {
        data: result.rows.map((r) => ({
          ...r,
          salesperson: r.salesperson || null,
          amount_lcy: r2(r.amount_lcy),
          amount_incl_vat_lcy: r2(r.amount_incl_vat_lcy),
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("Unposted Sales Orders report error:", err);
    return NextResponse.json({ error: "Failed to generate the Unposted Sales Orders report." }, { status: 500 });
  }
}
