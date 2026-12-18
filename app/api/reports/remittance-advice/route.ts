// app/api/reports/remittance-advice/route.ts
//
// Remittance Advice: supplier payments made in a period, each with the documents it paid
// (invoices, credit memos ...) from ledger_allocations.
//
// POST { fromDate, toDate, supplierIds?: string[] }
//   -> { company, payments: RemittancePayment[] }

import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { ensureJournalNotesColumn } from "@/lib/services/journal.service";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const round2 = (n: number) => Math.round(n * 100) / 100;

export type RemittanceAllocation = {
  document_type: string;
  document_no: string;
  supplier_invoice_no: string;
  document_date: string | null;
  due_date: string | null;
  /** Full document amount (document currency, positive). */
  document_amount: number;
  /** Paid by this payment (positive; a credit memo used is negative). */
  amount_paid: number;
  /** Still open on the document now. */
  remaining: number;
};

export type RemittancePayment = {
  id: string;
  supplier_id: string;
  supplier_no: string;
  supplier_name: string;
  supplier_email: string;
  payment_no: string;
  payment_date: string | null;
  reference: string;
  payment_method: string;
  description: string;
  currency_code: string;
  /** Payment amount in its currency (positive). */
  amount: number;
  /** Payment amount in the base currency. */
  amount_lcy: number;
  allocations: RemittanceAllocation[];
  /** Part of the payment not allocated to any document. */
  unallocated: number;
};

export async function POST(request: Request) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const fromDate = String(body.fromDate ?? "");
    const toDate = String(body.toDate ?? "");
    const supplierIds = (Array.isArray(body.supplierIds) ? body.supplierIds : [])
      .map((id) => String(id).trim())
      .filter((id) => UUID.test(id));

    if (!DATE.test(fromDate) || !DATE.test(toDate)) {
      return NextResponse.json({ error: "Please choose both the Start and End dates." }, { status: 400 });
    }
    if (fromDate > toDate) {
      return NextResponse.json({ error: "The Start date must be on or before the End date." }, { status: 400 });
    }

    // journal_entries.payment_method is newer than the table
    await ensureJournalNotesColumn();

    const companyRes = await pool.query(`SELECT name, vat_reg_no FROM companies WHERE id = $1`, [companyId]);

    // 1. Payments
    const paymentsRes = await pool.query(
      `
      SELECT
        e.id,
        e.vendor_id                                   AS supplier_id,
        COALESCE(p.supplier_code, '')                 AS supplier_no,
        COALESCE(p.name, '')                          AS supplier_name,
        COALESCE(p.email, '')                         AS supplier_email,
        COALESCE(e.document_no, '')                   AS payment_no,
        e.posting_date::date::text                    AS payment_date,
        COALESCE(je.reference, '')                    AS reference,
        COALESCE(je.payment_method, '')               AS payment_method,
        COALESCE(e.description, '')                   AS description,
        UPPER(COALESCE(c.code, base.code, 'GBP'))     AS currency_code,
        ABS(COALESCE(e.original_amount_fcy, 0))::float8 AS amount,
        ABS(COALESCE(e.original_amount_lcy, e.original_amount_fcy * COALESCE(e.exchange_rate, 1), 0))::float8 AS amount_lcy
      FROM vendor_ledger_entries e
      LEFT JOIN parties p ON p.id = e.vendor_id
      LEFT JOIN currencies c ON c.id = e.currency_id
      LEFT JOIN journal_entries je ON je.id = e.journal_entry_id
      LEFT JOIN LATERAL (
        SELECT bc.code
          FROM company_currencies cc
          JOIN currencies bc ON bc.id = cc.currency_id
         WHERE cc.company_id = e.company_id AND cc.is_base = true
         LIMIT 1
      ) base ON true
      WHERE e.company_id = $1
        AND UPPER(e.document_type::text) IN ('VENDOR_PAYMENT', 'PAYMENT')
        AND e.posting_date::date BETWEEN $2::date AND $3::date
        AND ($4::uuid[] IS NULL OR e.vendor_id = ANY($4::uuid[]))
      ORDER BY supplier_name, e.posting_date, payment_no
      `,
      [companyId, fromDate, toDate, supplierIds.length ? supplierIds : null],
    );

    const payments: RemittancePayment[] = paymentsRes.rows.map((r) => ({
      ...r,
      amount: round2(Number(r.amount) || 0),
      amount_lcy: round2(Number(r.amount_lcy) || 0),
      allocations: [],
      unallocated: 0,
    }));

    // 2. What each payment paid
    if (payments.length) {
      const allocRes = await pool.query(
        `
        SELECT
          a.payment_entry_id,
          UPPER(COALESCE(d.document_type::text, ''))   AS document_type,
          COALESCE(d.document_no, '')                  AS document_no,
          COALESCE(inv.supplier_invoice_no, '')        AS supplier_invoice_no,
          d.posting_date::date::text                   AS document_date,
          d.due_date::date::text                       AS due_date,
          ABS(COALESCE(d.original_amount_fcy, 0))::float8 AS document_amount,
          SUM(a.allocated_amount_fcy)::float8          AS amount_paid,
          ABS(COALESCE(d.remaining_amount_fcy, 0))::float8 AS remaining
        FROM ledger_allocations a
        JOIN vendor_ledger_entries d ON d.id = a.ledger_entry_id
        LEFT JOIN LATERAL (
          SELECT po.supplier_invoice_no
            FROM purchase_orders po
           WHERE po.company_id = d.company_id
             AND (po.id::text = d.document_id::text OR po.purchase_invoice_no = d.document_no)
             AND COALESCE(po.supplier_invoice_no, '') <> ''
           LIMIT 1
        ) inv ON true
        WHERE a.company_id = $1
          AND a.payment_entry_id = ANY($2::uuid[])
          AND COALESCE(a.is_unapplied, false) = false
        GROUP BY a.payment_entry_id, d.id, d.document_type, d.document_no, inv.supplier_invoice_no,
                 d.posting_date, d.due_date, d.original_amount_fcy, d.remaining_amount_fcy
        ORDER BY d.posting_date, d.document_no
        `,
        [companyId, payments.map((p) => p.id)],
      );

      const byPayment = new Map(payments.map((p) => [p.id, p]));
      for (const r of allocRes.rows) {
        const payment = byPayment.get(String(r.payment_entry_id));
        if (!payment) continue;
        const type = String(r.document_type || "");
        // A credit memo / debit note used in the payment reduces it
        const credit = type.includes("CREDIT") || type.includes("DEBIT_NOTE");
        payment.allocations.push({
          document_type: type,
          document_no: r.document_no,
          supplier_invoice_no: r.supplier_invoice_no,
          document_date: r.document_date,
          due_date: r.due_date,
          document_amount: round2(Number(r.document_amount) || 0),
          amount_paid: round2(Math.abs(Number(r.amount_paid) || 0) * (credit ? -1 : 1)),
          remaining: round2(Number(r.remaining) || 0),
        });
      }
      for (const p of payments) {
        const paid = p.allocations.reduce((s, a) => s + a.amount_paid, 0);
        p.unallocated = round2(Math.max(0, p.amount - paid));
      }
    }

    return NextResponse.json(
      { company: companyRes.rows[0] ?? null, payments },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[REMITTANCE ADVICE]", error);
    return NextResponse.json({ error: "Failed to generate the remittance advice." }, { status: 500 });
  }
}
