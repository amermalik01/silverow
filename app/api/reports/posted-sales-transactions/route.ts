// app/api/reports/posted-sales-transactions/route.ts
//
// Posted Sales Invoices & Credit Notes.
//
// Invoices: posted sales orders (posting an order raises its invoice on the order:
// sales_orders.sales_invoice_no, amounts from its lines) and posted sales_invoices
// documents, never counting one invoice twice. Credit notes: posted credit notes.
// Amounts are in local currency (document amount × exchange rate) and positive;
// the page shows credit notes as deductions.
//
// GET ?fromDate&toDate&documentType=both|sales invoices|posted credit notes
//     &finance=Both|Include|Exclude&insurance=Both|Include|Exclude&salespersons=uuid,uuid

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { salespersonLateral } from "@/lib/reports/sales-lines";

export const dynamic = "force-dynamic";

const isDate = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

export async function GET(req: NextRequest) {
  const companyId = await getCompanyId();
  if (!companyId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = req.nextUrl.searchParams;
  const fromDate = q.get("fromDate");
  const toDate = q.get("toDate");
  const documentType = (q.get("documentType") || "both").toLowerCase();
  const finance = q.get("finance") || "Both";
  const insurance = q.get("insurance") || "Both";
  const salespersons = (q.get("salespersons") || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-f-]{36}$/i.test(s));

  if (!isDate(fromDate) || !isDate(toDate)) {
    return NextResponse.json({ error: "Please choose both the From and To dates." }, { status: 400 });
  }

  const params: unknown[] = [companyId, fromDate, toDate];
  const outer: string[] = ["d.posting_date BETWEEN $2::date AND $3::date"];

  const channel = (option: string, column: string) => {
    if (option === "Include") outer.push(`d.${column} = true`);
    if (option === "Exclude") outer.push(`d.${column} = false`);
  };
  channel(finance, "finance_channel");
  channel(insurance, "insurance_channel");

  if (salespersons.length) {
    params.push(salespersons);
    outer.push(`d.salesperson_id = ANY($${params.length}::uuid[])`);
  }

  const wantInvoices = documentType !== "posted credit notes";
  const wantCredits = documentType !== "sales invoices";

  const invoiceBranches = `
    -- Posted sales orders (their invoice)
    SELECT
      so.id,
      COALESCE(so.posting_date, so.posted_at, so.order_date)::date AS posting_date,
      'Invoice'::text AS document_type,
      so.sales_invoice_no AS document_no,
      COALESCE(p.customer_code, '') AS customer_no,
      COALESCE(p.name, NULLIF(so.customer_name, ''), '—') AS customer_name,
      sp.id AS salesperson_id,
      COALESCE(sp.name, x.sp_text, '') AS salesperson_name,
      COALESCE(x.remarks ILIKE '%finance%', false) AS finance_channel,
      COALESCE(x.remarks ILIKE '%insurance%', false) AS insurance_channel,
      COALESCE(l.net, so.subtotal, 0) * x.rate AS amount_excluding_vat,
      COALESCE(l.vat, so.vat_amount, 0) * x.rate AS vat_amount,
      (COALESCE(l.net, so.subtotal, 0) + COALESCE(l.vat, so.vat_amount, 0)) * x.rate AS amount_including_vat
    FROM sales_orders so
    LEFT JOIN parties p ON p.id = so.customer_id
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
        NULLIF(so.salesperson, '') AS sp_text,
        COALESCE(NULLIF(to_jsonb(so)->>'remarks', ''), so.notes, '')::text AS remarks
    ) x
    ${salespersonLateral("x.sp_text", "so.company_id")}
    WHERE so.company_id = $1
      AND so.is_posted = true
      AND NULLIF(so.sales_invoice_no, '') IS NOT NULL

    UNION ALL

    -- Posted sales_invoices documents (not already counted as a posted order)
    SELECT
      si.id,
      si.invoice_date::date AS posting_date,
      'Invoice'::text AS document_type,
      si.invoice_no AS document_no,
      COALESCE(p.customer_code, '') AS customer_no,
      COALESCE(p.name, NULLIF(to_jsonb(si)->>'customer_name', ''), '—') AS customer_name,
      sp.id AS salesperson_id,
      COALESCE(sp.name, x.sp_text, '') AS salesperson_name,
      COALESCE(x.remarks ILIKE '%finance%', false) AS finance_channel,
      COALESCE(x.remarks ILIKE '%insurance%', false) AS insurance_channel,
      COALESCE(si.subtotal, 0) * x.rate AS amount_excluding_vat,
      COALESCE(si.vat_amount, 0) * x.rate AS vat_amount,
      COALESCE(si.total_amount, 0) * x.rate AS amount_including_vat
    FROM sales_invoices si
    LEFT JOIN parties p ON p.id = si.customer_id
    LEFT JOIN sales_orders so ON so.id = NULLIF(to_jsonb(si)->>'sales_order_id', '')::uuid
    CROSS JOIN LATERAL (
      SELECT
        COALESCE(NULLIF(si.exchange_rate, 0), 1) AS rate,
        COALESCE(NULLIF(to_jsonb(si)->>'salesperson', ''), NULLIF(so.salesperson, '')) AS sp_text,
        COALESCE(si.remarks::text, '') AS remarks
    ) x
    ${salespersonLateral("x.sp_text", "si.company_id")}
    WHERE si.company_id = $1
      AND si.is_posted = true
      AND NOT (COALESCE(so.is_posted, false) AND NULLIF(so.sales_invoice_no, '') IS NOT NULL)
  `;

  const creditBranch = `
    SELECT
      cn.id,
      cn.posting_date::date AS posting_date,
      'Credit Note'::text AS document_type,
      COALESCE(NULLIF(cn.posted_credit_note_no, ''), cn.credit_note_no) AS document_no,
      COALESCE(p.customer_code, NULLIF(cn.customer_no, ''), '') AS customer_no,
      COALESCE(p.name, NULLIF(cn.customer_name, ''), '—') AS customer_name,
      sp.id AS salesperson_id,
      COALESCE(sp.name, x.sp_text, '') AS salesperson_name,
      COALESCE(x.remarks ILIKE '%finance%', false) AS finance_channel,
      COALESCE(x.remarks ILIKE '%insurance%', false) AS insurance_channel,
      COALESCE(cn.subtotal, 0) * x.rate AS amount_excluding_vat,
      COALESCE(cn.vat_amount, 0) * x.rate AS vat_amount,
      COALESCE(cn.total_amount, 0) * x.rate AS amount_including_vat
    FROM credit_notes cn
    LEFT JOIN parties p ON p.id = cn.customer_id
    CROSS JOIN LATERAL (
      SELECT
        COALESCE(NULLIF(cn.exchange_rate, 0), 1) AS rate,
        NULLIF(cn.salesperson, '') AS sp_text,
        COALESCE(cn.notes::text, '') AS remarks
    ) x
    ${salespersonLateral("x.sp_text", "cn.company_id")}
    WHERE cn.company_id = $1
      AND cn.is_posted = true
  `;

  const branches = [wantInvoices ? invoiceBranches : "", wantCredits ? creditBranch : ""].filter(Boolean);

  const sql = `
    WITH d AS (
      ${branches.join("\n      UNION ALL\n")}
    )
    SELECT
      d.*,
      to_char(d.posting_date, 'YYYY-MM-DD') AS posting_date
    FROM d
    WHERE ${outer.join(" AND ")}
    ORDER BY d.posting_date DESC, d.document_no DESC
  `;

  try {
    const result = await pool.query(sql, params);

    const data = result.rows.map((row) => ({
      id: row.id,
      posting_date: row.posting_date,
      document_type: row.document_type,
      document_no: row.document_no,
      customer_no: row.customer_no,
      customer_name: row.customer_name,
      salesperson_name: row.salesperson_name,
      finance_channel: Boolean(row.finance_channel),
      insurance_channel: Boolean(row.insurance_channel),
      amount_excluding_vat: Number(row.amount_excluding_vat || 0),
      vat_amount: Number(row.vat_amount || 0),
      amount_including_vat: Number(row.amount_including_vat || 0),
    }));

    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Posted sales transactions report error:", err);
    return NextResponse.json({ error: "Failed to load posted sales invoices and credit notes." }, { status: 500 });
  }
}
