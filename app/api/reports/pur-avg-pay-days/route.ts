// app/api/reports/pur-avg-pay-days/route.ts
//
// Supplier Average Payment Days.
// Every allocation of a payment to a supplier (purchase) invoice whose payment date falls
// in the period: days from the invoice posting date, or from the purchase order date,
// to the payment date (and against the due date).
// Averages on the page are weighted by the amount paid.
// Allocations saved on draft journals that are not posted are left out.
//
// GET ?fromDate&toDate&supplierIds&basis=posting|order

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
    const fromDate = q.get("fromDate");
    const toDate = q.get("toDate");
    const supplierIds = ids(q.get("supplierIds"));
    const basis = q.get("basis") === "order" ? "order" : "posting";

    if (!isDate(fromDate) || !isDate(toDate)) {
      return NextResponse.json({ error: "Please choose both the Start and End dates." }, { status: 400 });
    }
    if (fromDate > toDate) {
      return NextResponse.json({ error: "The Start date must be on or before the End date." }, { status: 400 });
    }

    const params: unknown[] = [companyId, fromDate, toDate];
    let supplierFilter = "";
    if (supplierIds.length) {
      params.push(supplierIds);
      supplierFilter = `AND inv.vendor_id = ANY($${params.length}::uuid[])`;
    }

    const result = await pool.query(
      `
      WITH paid AS (
        SELECT
          a.id AS allocation_id,
          inv.id AS invoice_id,
          inv.vendor_id AS supplier_id,
          inv.document_no AS invoice_no,
          po.supplier_invoice_no,
          po.order_no,
          inv.posting_date::date AS invoice_date,
          po.order_date::date AS order_date,
          inv.due_date::date AS due_date,
          COALESCE(pay.posting_date::date, payl.posting_date::date, a.allocation_date::date) AS payment_date,
          COALESCE(NULLIF(pay.document_no, ''), NULLIF(payl.document_no, ''), je.entry_no::text, '') AS payment_no,
          ABS(COALESCE(a.allocated_amount_fcy, 0)) * COALESCE(NULLIF(inv.exchange_rate, 0), 1) AS amount_lcy
        FROM ledger_allocations a
        JOIN vendor_ledger_entries inv
          ON inv.id = a.ledger_entry_id
         AND inv.company_id = a.company_id
         AND UPPER(inv.document_type::text) LIKE '%INVOICE%'
        LEFT JOIN purchase_orders po
          ON po.id::text = inv.document_id::text
         AND po.company_id = inv.company_id
        LEFT JOIN vendor_ledger_entries pay
          ON pay.journal_line_id = a.journal_line_id
         AND pay.company_id = a.company_id
         AND a.journal_line_id IS NOT NULL
        LEFT JOIN vendor_ledger_entries payl
          ON payl.id::text = a.payment_entry_id::text
         AND payl.company_id = a.company_id
        LEFT JOIN journal_entries je ON je.id::text = a.payment_entry_id::text
        WHERE a.company_id = $1
          AND COALESCE(a.is_unapplied, false) = false
          AND COALESCE(je.is_posted, true) = true
          ${supplierFilter}
      )
      SELECT
        paid.*,
        COALESCE(${basis === "order" ? "paid.order_date, paid.invoice_date" : "paid.invoice_date"}) AS start_date,
        to_char(paid.invoice_date, 'YYYY-MM-DD') AS invoice_date_text,
        to_char(paid.order_date, 'YYYY-MM-DD') AS order_date_text,
        to_char(paid.due_date, 'YYYY-MM-DD') AS due_date_text,
        to_char(paid.payment_date, 'YYYY-MM-DD') AS payment_date_text,
        (paid.payment_date - COALESCE(${basis === "order" ? "paid.order_date, paid.invoice_date" : "paid.invoice_date"})) AS days_to_pay,
        CASE WHEN paid.due_date IS NULL THEN NULL ELSE (paid.payment_date - paid.due_date) END AS days_late,
        COALESCE(p.supplier_code, '') AS supplier_no,
        COALESCE(p.name, '—') AS supplier_name
      FROM paid
      LEFT JOIN parties p ON p.id = paid.supplier_id
      WHERE paid.payment_date BETWEEN $2::date AND $3::date
      ORDER BY p.supplier_code ASC NULLS LAST, p.name ASC, paid.payment_date ASC, paid.invoice_no ASC
      `,
      params,
    );

    const data = result.rows.map((r) => ({
      id: r.allocation_id,
      supplier_id: r.supplier_id,
      supplier_no: r.supplier_no,
      supplier_name: r.supplier_name,
      invoice_no: r.invoice_no || "—",
      supplier_invoice_no: r.supplier_invoice_no || "",
      order_no: r.order_no || "",
      invoice_date: r.invoice_date_text,
      order_date: r.order_date_text,
      due_date: r.due_date_text,
      payment_no: r.payment_no || "—",
      payment_date: r.payment_date_text,
      amount_lcy: Math.round((Number(r.amount_lcy) || 0) * 100) / 100,
      days_to_pay: Number(r.days_to_pay) || 0,
      days_late: r.days_late === null || r.days_late === undefined ? null : Number(r.days_late),
    }));

    return NextResponse.json({ success: true, basis, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Supplier Average Payment Days Error:", err);
    return NextResponse.json({ error: "Failed to generate the supplier average payment days." }, { status: 500 });
  }
}
