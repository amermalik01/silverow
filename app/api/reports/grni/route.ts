// app/api/reports/grni/route.ts
//
// Goods Received Not Invoiced (GRNI): stock received on purchase orders (posted purchase
// receipts) whose order was not invoiced (posted) as at a date.
//
// A receipt counts when it was posted on or before the date; it stops counting once its
// purchase order is invoiced on or before the date. Values are the receipt's commercial value
// (grni_entries) in the order currency and in the base currency at the receipt's rate.
//
// POST { asOf: "YYYY-MM-DD" } -> { asOf, rows: GrniLine[] }

import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type GrniLine = {
  purchase_order_id: string;
  order_no: string;
  order_date: string | null;
  supplier_id: string | null;
  supplier_no: string;
  supplier_name: string;
  currency_code: string;
  receipt_no: string;
  receipt_date: string | null;
  item_code: string;
  item_name: string;
  warehouse_code: string;
  quantity: number;
  unit_cost: number;
  /** Received value in the order currency. */
  amount: number;
  /** Received value in the base currency (receipt exchange rate). */
  amount_lcy: number;
  /** Days from the receipt's posting date to the As at date. */
  days: number;
};

export async function POST(request: Request) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as { asOf?: unknown };
    const asOf = String(body.asOf ?? "");
    if (!DATE.test(asOf)) {
      return NextResponse.json({ error: "Please choose the As at date." }, { status: 400 });
    }

    const result = await pool.query(
      `
      SELECT
        po.id                                        AS purchase_order_id,
        COALESCE(po.order_no, '')                    AS order_no,
        po.order_date::date::text                    AS order_date,
        po.supplier_id,
        COALESCE(NULLIF(po.supplier_no, ''), p.supplier_code, '') AS supplier_no,
        COALESCE(p.name, '')                         AS supplier_name,
        UPPER(COALESCE(c.code, base.code, 'GBP'))    AS currency_code,
        COALESCE(pr.receipt_no, '')                  AS receipt_no,
        COALESCE(pr.posting_date, pr.receipt_date)::date::text AS receipt_date,
        COALESCE(i.item_code, '')                    AS item_code,
        COALESCE(i.name, '')                         AS item_name,
        COALESCE(w.code, '')                         AS warehouse_code,
        COALESCE(g.qty_received, prl.quantity, 0)::float8 AS quantity,
        COALESCE(prl.unit_cost, 0)::float8           AS unit_cost,
        COALESCE(g.amount, prl.total_cost, prl.quantity * prl.unit_cost, 0)::float8 AS amount,
        COALESCE(
          g.base_amount,
          COALESCE(g.amount, prl.total_cost, prl.quantity * prl.unit_cost, 0)
            * COALESCE(NULLIF(g.exchange_rate, 0), NULLIF(po.exchange_rate, 0), 1)
        )::float8                                    AS amount_lcy,
        ($2::date - COALESCE(pr.posting_date, pr.receipt_date)::date)::int AS days
      FROM purchase_receipts pr
      JOIN purchase_receipt_lines prl
        ON prl.purchase_receipt_id = pr.id
      JOIN purchase_orders po
        ON po.id = pr.purchase_order_id
       AND po.company_id = pr.company_id
      LEFT JOIN grni_entries g
        ON g.purchase_receipt_line_id = prl.id
      LEFT JOIN parties p ON p.id = po.supplier_id
      LEFT JOIN items i ON i.id = prl.item_id
      LEFT JOIN warehouses w ON w.id = prl.warehouse_id
      LEFT JOIN currencies c ON c.id = po.currency_id
      LEFT JOIN LATERAL (
        SELECT bc.code
          FROM company_currencies cc
          JOIN currencies bc ON bc.id = cc.currency_id
         WHERE cc.company_id = pr.company_id AND cc.is_base = true
         LIMIT 1
      ) base ON true
      WHERE pr.company_id = $1
        AND pr.is_posted = true
        AND COALESCE(pr.posting_date, pr.receipt_date)::date <= $2::date
        -- not invoiced (posted) by the As at date
        AND NOT (
          (COALESCE(po.is_invoiced, false) OR COALESCE(po.is_posted, false))
          AND COALESCE(po.posting_date, po.invoice_date, DATE '1900-01-01')::date <= $2::date
        )
      ORDER BY supplier_name, po.order_no, receipt_date, pr.receipt_no, prl.line_no
      `,
      [companyId, asOf],
    );

    const rows: GrniLine[] = result.rows
      .map((r) => ({
        ...r,
        quantity: Number(r.quantity) || 0,
        unit_cost: Number(r.unit_cost) || 0,
        amount: Math.round((Number(r.amount) || 0) * 100) / 100,
        amount_lcy: Math.round((Number(r.amount_lcy) || 0) * 100) / 100,
        days: Math.max(0, Number(r.days) || 0),
      }))
      .filter((r) => r.quantity !== 0 || r.amount !== 0);

    return NextResponse.json({ asOf, rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[GRNI REPORT]", error);
    return NextResponse.json({ error: "Failed to generate the Goods Received Not Invoiced report." }, { status: 500 });
  }
}
