// app/api/reports/sales-unposted-det/route.ts
//
// Unposted Customer Orders Detail – Breakdown by Items (G.L).
// Lines of documents that are not posted yet, per customer:
//   - sales orders not posted (and not cancelled)
//   - credit notes not posted
//   - sales quotes not converted / cancelled / lost (only when includeQuotes=true)
// Item lines show the item no.; G/L lines show the G/L account no.
// Amounts in local currency (document amount × exchange rate).
//
// GET ?fromDate&toDate&customerIds&includeQuotes=true|false&dateBy=posting|order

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

/** A date column that may not exist on every table: read through to_jsonb. */
const jdate = (alias: string, col: string) => `NULLIF(to_jsonb(${alias})->>'${col}', '')::date`;

/** Common line columns. alias = line table, h = header table. */
const lineCols = (l: string, h: string) => `
  ${l}.id AS line_id,
  COALESCE(${l}.line_no, 0) AS line_no,
  COALESCE(i.item_code, coa.code, '') AS item_no,
  COALESCE(NULLIF(${l}.description, ''), i.name, coa.name, '') AS description,
  COALESCE(u.name, NULLIF(to_jsonb(${l})->>'uom_name', ''), CASE WHEN ${l}.item_id IS NOT NULL THEN 'Pcs' ELSE '' END) AS uom,
  COALESCE(${l}.vat_percent, 0) AS vat_percent,
  COALESCE(${l}.quantity, 0) AS qty,
  COALESCE(${l}.unit_price, 0) * COALESCE(NULLIF(${h}.exchange_rate, 0), 1) AS unit_price,
  COALESCE(${l}.discount_amount, 0) * COALESCE(NULLIF(${h}.exchange_rate, 0), 1) AS discount,
  COALESCE(
    ${l}.net_amount,
    COALESCE(${l}.quantity, 0) * COALESCE(${l}.unit_price, 0) - COALESCE(${l}.discount_amount, 0)
  ) * COALESCE(NULLIF(${h}.exchange_rate, 0), 1) AS amount`;

const lineJoins = (l: string) => `
  LEFT JOIN items i ON i.id = ${l}.item_id
  LEFT JOIN chart_of_accounts coa ON coa.id = ${l}.gl_account_id
  LEFT JOIN uoms u ON u.id = COALESCE(NULLIF(to_jsonb(${l})->>'uom_id', '')::uuid, i.base_uom_id)`;

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const q = req.nextUrl.searchParams;
    const fromDate = q.get("fromDate");
    const toDate = q.get("toDate");
    const customerIds = ids(q.get("customerIds"));
    const includeQuotes = q.get("includeQuotes") === "true";
    const dateBy = q.get("dateBy") === "order" ? "order" : "posting";

    if (!isDate(fromDate) || !isDate(toDate)) {
      return NextResponse.json({ error: "Please choose both the Start and End dates." }, { status: 400 });
    }
    if (fromDate > toDate) {
      return NextResponse.json({ error: "The Start date must be on or before the End date." }, { status: 400 });
    }

    const params: unknown[] = [companyId, fromDate, toDate];
    let customerFilter = "";
    if (customerIds.length) {
      params.push(customerIds);
      customerFilter = `AND d.customer_id = ANY($${params.length}::uuid[])`;
    }

    const orders = `
      SELECT
        'order' AS section,
        so.id AS doc_id,
        so.order_no AS doc_no,
        COALESCE(so.posting_date::date, so.order_date::date) AS posting_date,
        so.order_date::date AS order_date,
        so.customer_id,
        COALESCE(p.customer_code, NULLIF(to_jsonb(so)->>'customer_no', ''), '') AS customer_no,
        COALESCE(p.name, NULLIF(so.customer_name, ''), '—') AS customer_name,
        ${lineCols("ol", "so")}
      FROM sales_orders so
      JOIN sales_order_lines ol ON ol.sales_order_id = so.id AND COALESCE(ol.is_deleted, false) = false
      LEFT JOIN parties p ON p.id = so.customer_id
      ${lineJoins("ol")}
      WHERE so.company_id = $1
        AND COALESCE(so.is_posted, false) = false
        AND LOWER(COALESCE(so.status::text, '')) NOT IN ('cancelled', 'canceled', 'invoiced', 'closed')
    `;

    const credits = `
      SELECT
        'credit' AS section,
        cn.id AS doc_id,
        cn.credit_note_no AS doc_no,
        COALESCE(cn.posting_date::date, cn.credit_note_date::date) AS posting_date,
        COALESCE(cn.credit_note_date::date, cn.posting_date::date) AS order_date,
        cn.customer_id,
        COALESCE(p.customer_code, NULLIF(cn.customer_no, ''), '') AS customer_no,
        COALESCE(p.name, NULLIF(cn.customer_name, ''), '—') AS customer_name,
        ${lineCols("cl", "cn")}
      FROM credit_notes cn
      JOIN credit_note_lines cl ON cl.credit_note_id = cn.id AND COALESCE(cl.is_deleted, false) = false
      LEFT JOIN parties p ON p.id = cn.customer_id
      ${lineJoins("cl")}
      WHERE cn.company_id = $1
        AND COALESCE(cn.is_posted, false) = false
        AND LOWER(COALESCE(cn.status::text, '')) NOT IN ('cancelled', 'canceled', 'posted', 'completed')
    `;

    const quotes = `
      SELECT
        'quote' AS section,
        sq.id AS doc_id,
        sq.quote_no AS doc_no,
        COALESCE(${jdate("sq", "posting_date")}, ${jdate("sq", "order_date")}, ${jdate("sq", "quote_date")}, sq.created_at::date) AS posting_date,
        COALESCE(${jdate("sq", "order_date")}, ${jdate("sq", "quote_date")}, sq.created_at::date) AS order_date,
        sq.customer_id,
        COALESCE(p.customer_code, NULLIF(to_jsonb(sq)->>'customer_no', ''), '') AS customer_no,
        COALESCE(p.name, NULLIF(to_jsonb(sq)->>'customer_name', ''), '—') AS customer_name,
        ${lineCols("ql", "sq")}
      FROM sales_quotes sq
      JOIN sales_quote_lines ql
        ON ql.sales_quote_id = sq.id
       AND COALESCE(NULLIF(to_jsonb(ql)->>'is_deleted', '')::boolean, false) = false
      LEFT JOIN parties p ON p.id = sq.customer_id
      ${lineJoins("ql")}
      WHERE sq.company_id = $1
        AND UPPER(COALESCE(sq.status::text, '')) NOT IN ('CONVERTED', 'CANCELLED', 'CANCELED', 'LOST', 'REJECTED', 'CLOSED', 'EXPIRED')
    `;

    const sql = `
      WITH d AS (
        ${[orders, credits, includeQuotes ? quotes : ""].filter(Boolean).join("\n        UNION ALL\n")}
      )
      SELECT
        d.*,
        to_char(d.posting_date, 'YYYY-MM-DD') AS posting_date_text,
        to_char(d.order_date, 'YYYY-MM-DD') AS order_date_text
      FROM d
      WHERE ${dateBy === "order" ? "d.order_date" : "d.posting_date"} BETWEEN $2::date AND $3::date
        ${customerFilter}
      ORDER BY d.customer_no ASC, d.customer_name ASC, d.section ASC,
               ${dateBy === "order" ? "d.order_date" : "d.posting_date"} ASC, d.doc_no ASC, d.line_no ASC
    `;

    const result = await pool.query(sql, params);
    const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;

    const data = result.rows.map((r) => ({
      section: r.section as "order" | "credit" | "quote",
      doc_id: r.doc_id,
      doc_no: r.doc_no || "—",
      posting_date: r.posting_date_text,
      order_date: r.order_date_text,
      customer_id: r.customer_id,
      customer_no: r.customer_no,
      customer_name: r.customer_name,
      line_id: r.line_id,
      item_no: r.item_no,
      description: r.description,
      uom: r.uom,
      vat_percent: Number(r.vat_percent) || 0,
      qty: Number(r.qty) || 0,
      unit_price: r2(r.unit_price),
      discount: r2(r.discount),
      amount: r2(r.amount),
    }));

    return NextResponse.json({ success: true, dateBy, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Unposted Customer Orders Detail Error:", err);
    return NextResponse.json({ error: "Failed to generate the unposted customer orders detail." }, { status: 500 });
  }
}
