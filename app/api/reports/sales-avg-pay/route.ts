// app/api/reports/sales-avg-pay/route.ts
//
// Customer Average Payment Days.
// Every allocation of a customer payment to a sales invoice whose payment date falls
// in the period: days from invoice date to payment date (and against the due date).
// Averages on the page are weighted by the amount paid.
// Allocations saved on draft journals that are not posted are left out.
//
// GET ?fromDate&toDate&customerIds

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
    const customerIds = ids(q.get("customerIds"));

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
      customerFilter = `AND inv.customer_id = ANY($${params.length}::uuid[])`;
    }

    const result = await pool.query(
      `
      WITH paid AS (
        SELECT
          a.id AS allocation_id,
          inv.id AS invoice_id,
          inv.customer_id,
          inv.document_no AS invoice_no,
          inv.posting_date::date AS invoice_date,
          inv.due_date::date AS due_date,
          COALESCE(pay.posting_date::date, a.allocation_date::date) AS payment_date,
          COALESCE(NULLIF(pay.document_no, ''), je.entry_no::text, '') AS payment_no,
          ABS(COALESCE(a.allocated_amount_fcy, 0)) * COALESCE(NULLIF(inv.exchange_rate, 0), 1) AS amount_lcy
        FROM ledger_allocations a
        JOIN customer_ledger_entries inv
          ON inv.id = a.ledger_entry_id
         AND inv.company_id = a.company_id
         AND UPPER(inv.document_type::text) LIKE '%INVOICE%'
        LEFT JOIN customer_ledger_entries pay
          ON pay.journal_line_id = a.journal_line_id
         AND pay.company_id = a.company_id
         AND a.journal_line_id IS NOT NULL
        LEFT JOIN journal_entries je ON je.id = a.payment_entry_id
        WHERE a.company_id = $1
          AND COALESCE(je.is_posted, true) = true
          ${customerFilter}
      )
      SELECT
        paid.*,
        to_char(paid.invoice_date, 'YYYY-MM-DD') AS invoice_date_text,
        to_char(paid.due_date, 'YYYY-MM-DD') AS due_date_text,
        to_char(paid.payment_date, 'YYYY-MM-DD') AS payment_date_text,
        (paid.payment_date - paid.invoice_date) AS days_to_pay,
        CASE WHEN paid.due_date IS NULL THEN NULL ELSE (paid.payment_date - paid.due_date) END AS days_late,
        COALESCE(p.customer_code, '') AS customer_no,
        COALESCE(p.name, '—') AS customer_name
      FROM paid
      LEFT JOIN parties p ON p.id = paid.customer_id
      WHERE paid.payment_date BETWEEN $2::date AND $3::date
      ORDER BY p.customer_code ASC NULLS LAST, p.name ASC, paid.payment_date ASC, paid.invoice_no ASC
      `,
      params,
    );

    const data = result.rows.map((r) => ({
      id: r.allocation_id,
      customer_id: r.customer_id,
      customer_no: r.customer_no,
      customer_name: r.customer_name,
      invoice_no: r.invoice_no || "—",
      invoice_date: r.invoice_date_text,
      due_date: r.due_date_text,
      payment_no: r.payment_no || "—",
      payment_date: r.payment_date_text,
      amount_lcy: Math.round((Number(r.amount_lcy) || 0) * 100) / 100,
      days_to_pay: Number(r.days_to_pay) || 0,
      days_late: r.days_late === null || r.days_late === undefined ? null : Number(r.days_late),
    }));

    return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Customer Average Payment Days Error:", err);
    return NextResponse.json({ error: "Failed to generate the customer average payment days." }, { status: 500 });
  }
}
