// app/api/lookups/site-invoices/route.ts
//
// Posted invoices a site payment row can be linked to.
//   side=SALES    -> posted sales invoices of the customer (posted sales orders + sales_invoices)
//   side=PURCHASE -> posted purchase invoices of the supplier (posted purchase orders + purchase_invoices)
// An invoice document raised for an order that is itself posted as the invoice is left out,
// so nothing is listed twice.
//
// GET ?side=SALES|PURCHASE&partyId=&q=&page=&limit=
//   -> { data: [{ id, source, invoice_no, party_doc_no, invoice_date, total, currency }], pagination }

import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

export const dynamic = "force-dynamic";

const isUuid = (v: string | null): v is string => Boolean(v && /^[0-9a-f-]{36}$/i.test(v));

const SALES_SQL = `
  SELECT so.id::text AS id, 'sales_order' AS source,
         so.sales_invoice_no AS invoice_no,
         NULLIF(to_jsonb(so)->>'customer_order_no', '') AS party_doc_no,
         COALESCE(so.posting_date, so.posted_at, so.order_date)::date AS invoice_date,
         COALESCE(so.total_amount, 0) AS total,
         c.code AS currency
    FROM sales_orders so
    LEFT JOIN currencies c ON c.id = so.currency_id
   WHERE so.company_id = $1 AND so.customer_id = $2
     AND so.is_posted = true AND NULLIF(so.sales_invoice_no, '') IS NOT NULL
  UNION ALL
  SELECT si.id::text, 'sales_invoice',
         si.invoice_no,
         NULL,
         si.invoice_date::date,
         COALESCE(si.total_amount, 0),
         c.code
    FROM sales_invoices si
    LEFT JOIN currencies c ON c.id = NULLIF(to_jsonb(si)->>'currency_id', '')::uuid
    LEFT JOIN sales_orders sio ON sio.id = NULLIF(to_jsonb(si)->>'sales_order_id', '')::uuid
   WHERE si.company_id = $1 AND si.customer_id = $2
     AND si.is_posted = true
     AND NOT (COALESCE(sio.is_posted, false) AND NULLIF(sio.sales_invoice_no, '') IS NOT NULL)`;

const PURCHASE_SQL = `
  SELECT po.id::text AS id, 'purchase_order' AS source,
         po.purchase_invoice_no AS invoice_no,
         po.supplier_invoice_no AS party_doc_no,
         COALESCE(po.posting_date, po.invoice_date, po.order_date)::date AS invoice_date,
         COALESCE(po.total_amount, 0) AS total,
         c.code AS currency
    FROM purchase_orders po
    LEFT JOIN currencies c ON c.id = po.currency_id
   WHERE po.company_id = $1 AND po.supplier_id = $2
     AND po.is_posted = true AND NULLIF(po.purchase_invoice_no, '') IS NOT NULL
  UNION ALL
  SELECT pi.id::text, 'purchase_invoice',
         pi.invoice_no,
         pi.supplier_invoice_no,
         pi.invoice_date::date,
         COALESCE(pi.total_amount, 0),
         c.code
    FROM purchase_invoices pi
    LEFT JOIN currencies c ON c.id = pi.currency_id
    LEFT JOIN purchase_orders pio ON pio.id = pi.purchase_order_id
   WHERE pi.company_id = $1 AND pi.supplier_id = $2
     AND pi.status::text IN ('posted', 'completed')
     AND NOT (COALESCE(pio.is_posted, false) AND NULLIF(pio.purchase_invoice_no, '') IS NOT NULL)`;

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const q = req.nextUrl.searchParams;
    const side = q.get("side") === "PURCHASE" ? "PURCHASE" : "SALES";
    const partyId = q.get("partyId");
    if (!isUuid(partyId)) {
      return NextResponse.json({ error: "Choose the customer or supplier first." }, { status: 400 });
    }
    const search = (q.get("q") || "").trim();
    const page = Math.max(1, parseInt(q.get("page") || "1", 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(q.get("limit") || "10", 10) || 10));

    const values: (string | number)[] = [companyId, partyId];
    let where = "";
    if (search) {
      values.push(`%${search}%`);
      where = `WHERE (inv.invoice_no ILIKE $3 OR inv.party_doc_no ILIKE $3)`;
    }

    const base = `WITH inv AS (${side === "SALES" ? SALES_SQL : PURCHASE_SQL})`;

    const count = await pool.query<{ total: string }>(
      `${base} SELECT COUNT(*)::text AS total FROM inv ${where}`,
      values,
    );
    const total = Number(count.rows[0]?.total ?? 0);

    const rows = await pool.query(
      `${base}
       SELECT * FROM inv ${where}
       ORDER BY inv.invoice_date DESC NULLS LAST, inv.invoice_no DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, (page - 1) * limit],
    );

    return NextResponse.json({
      data: rows.rows.map((r) => ({
        id: String(r.id),
        source: String(r.source),
        invoice_no: r.invoice_no ? String(r.invoice_no) : "",
        party_doc_no: r.party_doc_no ? String(r.party_doc_no) : "",
        invoice_date: r.invoice_date ? new Date(r.invoice_date).toISOString().slice(0, 10) : "",
        total: Number(r.total) || 0,
        currency: r.currency ? String(r.currency) : "",
      })),
      pagination: { total, totalPages: Math.max(1, Math.ceil(total / limit)), page, limit },
    });
  } catch (error) {
    console.error("Site invoice lookup error:", error);
    return NextResponse.json({ error: "Failed to load invoices." }, { status: 500 });
  }
}
