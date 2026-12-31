// app/api/finance/accounts/[id]/ledger/route.ts
//
// GET the G/L entries of one account (Chart of Accounts › Ledger Entries).
//   ?q=             search across document no., description, reference and entry no.
//   ?<column>=      per-column filters (text contains; amounts also take =, >, >=, <, <=, e.g. ">1000")
//   ?sort=&dir=     sort by a column (asc / desc); default newest first
//   ?page=&limit=   paging (limit up to 200); ?export=csv returns every filtered entry
// Totals (debit, credit, net) cover every filtered entry, not just the page.
// Every value is a bound parameter; the account must belong to the signed-in company.

import { NextRequest, NextResponse } from "next/server";

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

/** Sortable / filterable columns → their SQL over the "l" row set below. */
const TEXT_COLUMNS: Record<string, string> = {
  posting_date: "to_char(l.posting_date, 'DD/MM/YYYY')",
  document_type: "l.document_type",
  document_no: "l.document_no",
  gl_no: "l.gl_no",
  name: "l.name",
  source_no: "l.source_no",
  currency_code: "l.currency_code",
  balancing_account_type: "l.balancing_account_type",
  balancing_account_no: "l.balancing_account_no",
  balancing_account_name: "l.balancing_account_name",
  posted_by: "l.posted_by",
  entry_no: "l.entry_no",
};

const AMOUNT_COLUMNS: Record<string, string> = {
  debit_lcy: "l.debit_lcy",
  credit_lcy: "l.credit_lcy",
  amount_lcy: "l.amount_lcy",
  amount_fcy: "l.amount_fcy",
};

const SORT_SQL: Record<string, string> = {
  posting_date: "l.posting_date",
  document_type: "l.document_type",
  document_no: "l.document_no",
  gl_no: "l.gl_no",
  name: "l.name",
  source_no: "l.source_no",
  currency_code: "l.currency_code",
  posted_by: "l.posted_by",
  entry_no: "l.entry_sort",
  ...AMOUNT_COLUMNS,
};

const AMOUNT_FILTER = /^\s*(>=|<=|>|<|=)?\s*(-?[\d,]*\.?\d+)\s*$/;

async function handleGET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid account" }, { status: 400 });
    const sp = new URL(req.url).searchParams;

    const isExport = sp.get("export") === "csv";
    const page = Math.max(1, parseInt(sp.get("page") || "1", 10) || 1);
    const limit = Math.max(1, Math.min(200, parseInt(sp.get("limit") || "50", 10) || 50));

    const values: unknown[] = [id, companyId];
    const where: string[] = [];

    const q = (sp.get("q") || "").trim();
    if (q) {
      values.push(`%${q}%`);
      const i = values.length;
      where.push(`(l.document_no ILIKE $${i} OR l.name ILIKE $${i} OR l.source_no ILIKE $${i} OR l.entry_no ILIKE $${i} OR l.document_type ILIKE $${i})`);
    }
    for (const [key, sql] of Object.entries(TEXT_COLUMNS)) {
      const v = sp.get(key)?.trim();
      if (!v) continue;
      values.push(`%${v}%`);
      where.push(`COALESCE(${sql}, '') ILIKE $${values.length}`);
    }
    for (const [key, sql] of Object.entries(AMOUNT_COLUMNS)) {
      const v = sp.get(key)?.trim();
      if (!v) continue;
      const m = AMOUNT_FILTER.exec(v);
      if (m) {
        values.push(Number(m[2].replace(/,/g, "")));
        where.push(`COALESCE(${sql}, 0) ${m[1] ?? "="} $${values.length}`);
      } else {
        values.push(`%${v}%`);
        where.push(`COALESCE(${sql}, 0)::text ILIKE $${values.length}`);
      }
    }

    const sortKey = sp.get("sort") || "";
    const dir = sp.get("dir") === "asc" ? "ASC" : "DESC";
    const order = SORT_SQL[sortKey]
      ? `${SORT_SQL[sortKey]} ${dir} NULLS LAST, l.posting_date DESC, l.entry_sort DESC`
      : "l.posting_date DESC, l.entry_sort DESC";

    const base = `
      WITH l AS (
        SELECT gle.id,
               gle.posting_date,
               INITCAP(REPLACE(gle.source_type::text, '_', ' ')) AS document_type,
               COALESCE(NULLIF(gle.document_no, ''), gle.source_document_no, gle.entry_no) AS document_no,
               coa.code AS gl_no,
               coa.name AS gl_name,
               gle.reference AS source_no,
               COALESCE(NULLIF(gle.description, ''), coa.name) AS name,
               COALESCE(curr.code, base.code, 'GBP') AS currency_code,
               gle.exchange_rate,
               COALESCE(gle.debit, 0)::float8 AS debit_lcy,
               COALESCE(gle.credit, 0)::float8 AS credit_lcy,
               (COALESCE(gle.debit, 0) - COALESCE(gle.credit, 0))::float8 AS amount_lcy,
               COALESCE(gle.debit_fcy, 0)::float8 AS debit_fcy,
               COALESCE(gle.credit_fcy, 0)::float8 AS credit_fcy,
               (COALESCE(gle.debit_fcy, 0) - COALESCE(gle.credit_fcy, 0))::float8 AS amount_fcy,
               gle.party_type::text AS balancing_account_type,
               CASE WHEN gle.party_type = 'customer' THEN p.customer_code WHEN gle.party_type = 'supplier' THEN p.supplier_code END AS balancing_account_no,
               p.name AS balancing_account_name,
               gle.transaction_id::text AS entry_no,
               gle.transaction_id AS entry_sort,
               COALESCE(u.name, 'System') AS posted_by
          FROM gl_ledger_entries gle
          JOIN chart_of_accounts coa ON coa.id = gle.account_id AND coa.company_id = gle.company_id
          LEFT JOIN currencies curr ON curr.id = gle.currency_id
          LEFT JOIN LATERAL (
            SELECT c.code FROM company_currencies cc JOIN currencies c ON c.id = cc.currency_id
             WHERE cc.company_id = gle.company_id AND cc.is_base = true LIMIT 1
          ) base ON true
          LEFT JOIN parties p ON p.id = gle.party_id AND p.company_id = gle.company_id
          LEFT JOIN users u ON u.id = gle.posted_by
         WHERE gle.account_id = $1 AND gle.company_id = $2
      )`;
    const filter = where.length ? `WHERE ${where.join(" AND ")}` : "";

    if (isExport) {
      const r = await pool.query(`${base} SELECT * FROM l ${filter} ORDER BY ${order} LIMIT 50000`, values);
      return NextResponse.json({ data: r.rows });
    }

    const totals = await pool.query(
      `${base} SELECT COUNT(*)::int AS total, COALESCE(SUM(debit_lcy), 0)::float8 AS debit, COALESCE(SUM(credit_lcy), 0)::float8 AS credit
         FROM l ${filter}`,
      values,
    );
    const total = Number(totals.rows[0]?.total) || 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    values.push(limit, (safePage - 1) * limit);
    const rows = await pool.query(`${base} SELECT * FROM l ${filter} ORDER BY ${order} LIMIT $${values.length - 1} OFFSET $${values.length}`, values);

    const debit = Number(totals.rows[0]?.debit) || 0;
    const credit = Number(totals.rows[0]?.credit) || 0;
    return NextResponse.json({
      data: rows.rows,
      pagination: { page: safePage, limit, total, totalPages },
      totals: { debit, credit, net: Math.round((debit - credit) * 100) / 100 },
    });
  } catch (error) {
    console.error("Ledger Drilldown API Error:", error);
    return NextResponse.json({ error: "Failed to fetch ledger entries" }, { status: 500 });
  }
}

export const GET = withFinancePermission([["chart_of_accounts", "view"]], handleGET);
