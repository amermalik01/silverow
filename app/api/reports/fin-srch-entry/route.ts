// app/api/reports/fin-srch-entry/route.ts
//
// Search Record by Entry No.: general ledger entries whose entry number
// (gl_ledger_entries.transaction_id) lies in a range, with account, source,
// amounts and who posted them.
//
// GET ?fromEntry=1000&toEntry=5000

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Most rows one search returns. */
const MAX_ROWS = 10000;

const DOC_TYPE_LABELS: Record<string, string> = {
  FX_VARIANCE: "Realized FX Variance",
  GENERAL_JOURNAL: "General Journal",
  GENERAL: "General Journal",
  CUSTOMER_JOURNAL: "Customer Journal",
  SUPPLIER_JOURNAL: "Supplier Journal",
  SALES: "Sales",
  PURCHASE: "Purchase",
  SALES_INVOICE: "Sales Invoice",
  PURCHASE_INVOICE: "Purchase Invoice",
};

const label = (v: string | null) => {
  if (!v) return "";
  const key = v.toUpperCase();
  return DOC_TYPE_LABELS[key] ?? key.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (s) => s.toUpperCase());
};

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const sp = req.nextUrl.searchParams;
    const from = Number(sp.get("fromEntry"));
    const to = Number(sp.get("toEntry"));

    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0) {
      return NextResponse.json({ error: "Please enter whole entry numbers for From and To." }, { status: 400 });
    }
    if (from > to) {
      return NextResponse.json({ error: "The From entry number must not be greater than the To entry number." }, { status: 400 });
    }

    const result = await pool.query(
      `
      SELECT
        gle.id,
        gle.transaction_id AS entry_no,
        to_char(gle.posting_date, 'YYYY-MM-DD') AS posting_date,
        COALESCE(NULLIF(gle.document_no, ''), NULLIF(gle.source_document_no, ''), gle.entry_no::text) AS document_no,
        gle.source_type::text AS source_type,
        coa.code AS gl_account_no,
        coa.name AS gl_account_name,
        COALESCE(p.customer_code, p.supplier_code, '') AS source_no,
        COALESCE(p.name, '') AS source_name,
        COALESCE(gle.debit, 0) AS debit,
        COALESCE(gle.credit, 0) AS credit,
        u.name AS posted_by,
        gle.posted_at
      FROM gl_ledger_entries gle
      JOIN chart_of_accounts coa ON coa.id = gle.account_id
      LEFT JOIN parties p ON p.id = gle.party_id
      LEFT JOIN users u ON u.id = gle.posted_by
      WHERE gle.company_id = $1
        AND gle.transaction_id BETWEEN $2 AND $3
      ORDER BY gle.transaction_id ASC, gle.id ASC
      LIMIT ${MAX_ROWS + 1}
      `,
      [companyId, from, to],
    );

    const truncated = result.rows.length > MAX_ROWS;
    const rows = result.rows.slice(0, MAX_ROWS).map((r) => ({
      id: r.id,
      entry_no: Number(r.entry_no),
      posting_date: r.posting_date,
      document_no: r.document_no || "",
      doc_type: label(r.source_type),
      gl_account_no: r.gl_account_no,
      gl_account_name: r.gl_account_name,
      source_no: r.source_no,
      source_name: r.source_name,
      debit: Number(r.debit) || 0,
      credit: Number(r.credit) || 0,
      posted_by: r.posted_by || "System",
      posted_at: r.posted_at,
    }));

    return NextResponse.json(
      { success: true, data: rows, truncated, maxRows: MAX_ROWS },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("Search Record by Entry No. Error:", err);
    return NextResponse.json({ error: "Failed to search the general ledger entries." }, { status: 500 });
  }
}
