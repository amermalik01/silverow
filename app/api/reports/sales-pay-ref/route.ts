// app/api/reports/sales-pay-ref/route.ts
//
// Payments and Refunds from Customers: customer ledger payment and refund entries
// for a period, with the bank / G/L account used, payment method, and how much of
// each is allocated to invoices or credit notes.
//
// GET ?fromDate&toDate&customerIds&documentType=both|payment|refund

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
    const documentType = (q.get("documentType") || "both").toLowerCase();

    if (!isDate(fromDate) || !isDate(toDate)) {
      return NextResponse.json({ error: "Please choose both the Start and End dates." }, { status: 400 });
    }
    if (fromDate > toDate) {
      return NextResponse.json({ error: "The Start date must be on or before the End date." }, { status: 400 });
    }

    const params: unknown[] = [companyId, fromDate, toDate];
    const where = [
      "e.company_id = $1",
      "e.posting_date::date BETWEEN $2::date AND $3::date",
      documentType === "payment"
        ? "UPPER(e.document_type::text) LIKE '%PAYMENT%'"
        : documentType === "refund"
          ? "UPPER(e.document_type::text) LIKE '%REFUND%'"
          : "(UPPER(e.document_type::text) LIKE '%PAYMENT%' OR UPPER(e.document_type::text) LIKE '%REFUND%')",
    ];
    if (customerIds.length) {
      params.push(customerIds);
      where.push(`e.customer_id = ANY($${params.length}::uuid[])`);
    }

    const result = await pool.query(
      `
      SELECT
        e.id,
        CASE WHEN UPPER(e.document_type::text) LIKE '%REFUND%' THEN 'Refund' ELSE 'Payment' END AS doc_type,
        COALESCE(NULLIF(e.document_no, ''), je.entry_no::text, '—') AS doc_no,
        je.entry_no::text AS journal_no,
        to_char(e.posting_date::date, 'YYYY-MM-DD') AS posting_date,
        COALESCE(NULLIF(e.description, ''), NULLIF(jel.description, ''), '') AS description,
        e.customer_id,
        COALESCE(p.customer_code, '') AS customer_no,
        COALESCE(p.name, '—') AS customer_name,
        COALESCE(c.code, 'GBP') AS currency_code,
        COALESCE(NULLIF(e.exchange_rate, 0), 1) AS exchange_rate,
        ABS(COALESCE(e.original_amount_fcy, e.original_amount_lcy, 0)) AS amount_fcy,
        ABS(COALESCE(e.original_amount_lcy, 0)) AS amount_lcy,
        ABS(COALESCE(e.remaining_amount_lcy, 0)) AS remaining_lcy,
        COALESCE(e.is_open, false) AS is_open,
        bank.code AS bank_code,
        bank.name AS bank_name,
        NULLIF(to_jsonb(je)->>'payment_method', '') AS payment_method
      FROM customer_ledger_entries e
      LEFT JOIN parties p ON p.id = e.customer_id
      LEFT JOIN currencies c ON c.id = e.currency_id
      LEFT JOIN journal_entries je ON je.id = e.journal_entry_id
      LEFT JOIN journal_entry_lines jel ON jel.id = e.journal_line_id
      LEFT JOIN chart_of_accounts bank ON bank.id = jel.reference_id
      WHERE ${where.join(" AND ")}
      ORDER BY p.customer_code ASC NULLS LAST, p.name ASC, e.posting_date ASC, e.document_no ASC
      `,
      params,
    );

    const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;

    const data = result.rows.map((r) => {
      const amount = r2(r.amount_lcy);
      const remaining = r2(r.remaining_lcy);
      return {
        id: r.id,
        doc_type: r.doc_type as "Payment" | "Refund",
        doc_no: r.doc_no,
        journal_no: r.journal_no || "",
        posting_date: r.posting_date,
        description: r.description,
        customer_id: r.customer_id,
        customer_no: r.customer_no,
        customer_name: r.customer_name,
        currency_code: String(r.currency_code).toUpperCase(),
        exchange_rate: Number(r.exchange_rate) || 1,
        amount_fcy: r2(r.amount_fcy),
        amount_lcy: amount,
        allocated_lcy: r2(amount - remaining),
        unallocated_lcy: remaining,
        is_open: Boolean(r.is_open),
        bank_account: r.bank_code ? `${r.bank_code} – ${r.bank_name || ""}` : "",
        payment_method: r.payment_method || "",
      };
    });

    return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Payments and Refunds from Customers Error:", err);
    return NextResponse.json({ error: "Failed to generate the payments and refunds report." }, { status: 500 });
  }
}
