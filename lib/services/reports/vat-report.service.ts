// lib/services/reports/vat-report.service.ts
//
// VAT Report (UK VAT return boxes 1–9) from posted G/L entries.
//
// A document is in the report when it is a posted sales invoice, sales credit note, purchase
// invoice or purchase debit note, or any other posted journal that touched a VAT account.
// VAT accounts are the ones in the company's VAT posting setup and sales / purchase posting
// groups; receivable / payable accounts of the posting groups give each document's total.
//
// "Open" entries are not yet in a submitted VAT return (gl_ledger_entries.vat_settlement_transaction_id
// is empty); submitting a return will close them. Every query is filtered by the company.

import type { Pool, PoolClient } from "pg";

import { pool } from "@/lib/db";
import {
  VAT_DOCUMENT_TYPES,
  toEntry,
  vatBoxes,
  type VatEntry,
  type VatReportResult,
  type VatSourceRow,
  type VatStatusFilter,
} from "@/lib/reports/vat-boxes";

export class VatReportError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const SOURCE_SQL = `
  WITH vat_side AS (
    SELECT vat_account_id AS id, 'S' AS side FROM sales_posting_groups WHERE company_id = $1 AND vat_account_id IS NOT NULL
    UNION SELECT vat_account_id, 'P' FROM purchase_posting_groups WHERE company_id = $1 AND vat_account_id IS NOT NULL
    UNION SELECT sales_vat_account_id, 'S' FROM vat_posting_setup WHERE company_id = $1 AND sales_vat_account_id IS NOT NULL
    UNION SELECT purchase_vat_account_id, 'P' FROM vat_posting_setup WHERE company_id = $1 AND purchase_vat_account_id IS NOT NULL
  ),
  vat_acc AS (
    SELECT id, bool_or(side = 'S') AS is_sales, bool_or(side = 'P') AS is_purchase FROM vat_side GROUP BY id
  ),
  control_acc AS (
    SELECT DISTINCT id FROM (
      SELECT receivable_account_id AS id FROM sales_posting_groups WHERE company_id = $1
      UNION SELECT payable_account_id FROM purchase_posting_groups WHERE company_id = $1
    ) c WHERE id IS NOT NULL AND id NOT IN (SELECT id FROM vat_acc)
  ),
  scope AS (
    SELECT je.id FROM journal_entries je
     WHERE je.company_id = $1 AND je.journal_type = ANY($5::text[])
    UNION
    SELECT g.source_journal_id FROM gl_ledger_entries g
     WHERE g.company_id = $1 AND g.account_id IN (SELECT id FROM vat_acc) AND g.posting_date <= $3::date
  ),
  agg AS (
    SELECT g.source_journal_id AS journal_id,
           to_char(MIN(g.posting_date), 'YYYY-MM-DD') AS posting_date,
           MAX(COALESCE(NULLIF(g.document_no, ''), g.source_document_no, g.reference)) AS document_no,
           MAX(g.source_type) AS source_type,
           (array_agg(g.party_id) FILTER (WHERE g.party_id IS NOT NULL))[1] AS party_id,
           COALESCE(SUM(g.debit - g.credit) FILTER (WHERE v.id IS NOT NULL), 0)::float8 AS vat_dr,
           COUNT(*) FILTER (WHERE v.id IS NOT NULL)::int AS vat_lines,
           COALESCE(bool_or(v.is_sales), false) AS hits_sales_vat,
           COALESCE(bool_or(v.is_purchase), false) AS hits_purchase_vat,
           COALESCE(SUM(g.debit - g.credit) FILTER (WHERE c.id IS NOT NULL), 0)::float8 AS control_dr,
           COUNT(*) FILTER (WHERE c.id IS NOT NULL)::int AS control_lines,
           COALESCE(SUM(g.debit) FILTER (WHERE v.id IS NULL AND c.id IS NULL), 0)::float8 AS other_debit,
           COALESCE(SUM(g.credit) FILTER (WHERE v.id IS NULL AND c.id IS NULL), 0)::float8 AS other_credit,
           bool_and(g.vat_settlement_transaction_id IS NOT NULL) AS closed,
           MIN(COALESCE(g.vat_transaction_id, g.transaction_id))::bigint AS entry_no
      FROM gl_ledger_entries g
      LEFT JOIN vat_acc v ON v.id = g.account_id
      LEFT JOIN control_acc c ON c.id = g.account_id
     WHERE g.company_id = $1
       AND g.source_journal_id IN (SELECT id FROM scope)
       AND g.posting_date <= $3::date
       AND (g.posting_date >= $2::date OR $4::boolean)
     GROUP BY g.source_journal_id
  )
  SELECT a.*, je.journal_type, p.name AS party_name,
         COALESCE(NULLIF(p.customer_code, ''), NULLIF(p.supplier_code, '')) AS party_code,
         bg.name AS business_group
    FROM agg a
    LEFT JOIN journal_entries je ON je.id = a.journal_id AND je.company_id = $1
    LEFT JOIN parties p ON p.id = a.party_id AND p.company_id = $1
    LEFT JOIN sales_orders so ON so.company_id = $1 AND so.id::text = je.source_id::text AND je.journal_type = 'SALES_INVOICE'
    LEFT JOIN credit_notes cn ON cn.company_id = $1 AND cn.id::text = je.source_id::text AND je.journal_type = 'SALES_CREDIT_NOTE'
    LEFT JOIN purchase_orders po ON po.company_id = $1 AND po.id::text = je.source_id::text AND je.journal_type = 'PURCHASE_INVOICE'
    LEFT JOIN debit_notes dn ON dn.company_id = $1 AND dn.id::text = je.source_id::text AND je.journal_type = 'DEBIT_NOTE'
    LEFT JOIN vat_business_posting_groups bg ON bg.company_id = $1
         AND bg.id = COALESCE(so.vat_business_posting_group_id, cn.vat_business_posting_group_id, po.vat_business_posting_group_id, dn.vat_business_posting_group_id)
   WHERE (a.vat_lines > 0 OR je.journal_type = ANY($5::text[]))
     -- A VAT return's own settlement journal (and its reversal) is not VAT to report
     AND COALESCE(je.journal_type, '') NOT IN ('VAT_SETTLEMENT', 'VAT_SETTLEMENT_REVERSAL')
     AND ($6 = 'all' OR ($6 = 'open') <> a.closed)
   ORDER BY a.posting_date, document_no, a.entry_no`;

/** The company's VAT accounts (VAT posting setup and sales / purchase posting groups). */
export async function vatAccountIds(db: Pool | PoolClient, companyId: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT DISTINCT id::text AS id FROM (
       SELECT vat_account_id AS id FROM sales_posting_groups WHERE company_id = $1
       UNION SELECT vat_account_id FROM purchase_posting_groups WHERE company_id = $1
       UNION SELECT sales_vat_account_id FROM vat_posting_setup WHERE company_id = $1
       UNION SELECT purchase_vat_account_id FROM vat_posting_setup WHERE company_id = $1
     ) a WHERE id IS NOT NULL`,
    [companyId],
  );
  return rows.map((r) => r.id);
}

/** Business groups that mean EU trade (Boxes 8 and 9): "EU", "European Union", "EC" … */
const isEuGroup = (name: string | null) => !!name && /\b(EU|EC|EEC|European)\b/i.test(name) && !/\bnon[-\s]?eu\b/i.test(name);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const VatReportService = {
  async run(
    companyId: string,
    input: { fromDate?: unknown; toDate?: unknown; vatStatus?: unknown; includeOpenBefore?: unknown; view?: unknown },
  ): Promise<VatReportResult> {
    const from = String(input.fromDate ?? "");
    const to = String(input.toDate ?? "");
    if (!DATE.test(from) || !DATE.test(to)) throw new VatReportError("Choose the From and To dates.", 422);
    if (to < from) throw new VatReportError("The To date is before the From date.", 422);
    const raw = String(input.vatStatus ?? "open").toLowerCase();
    const status: VatStatusFilter = raw === "closed" ? "closed" : raw === "all" || raw.includes("&") ? "all" : "open";
    const includeOpenBefore = input.includeOpenBefore === true;

    const vatAccounts = await vatAccountIds(pool, companyId);

    // The period, plus everything before it when open entries before "from" are wanted
    const withBefore = includeOpenBefore || input.view === "open_before";
    const { rows } = await pool.query<VatSourceRow>(SOURCE_SQL, [companyId, from, to, withBefore, VAT_DOCUMENT_TYPES, status]);
    const all: VatEntry[] = rows.map((r) =>
      toEntry(
        {
          ...r,
          vat_dr: Number(r.vat_dr) || 0,
          control_dr: Number(r.control_dr) || 0,
          other_debit: Number(r.other_debit) || 0,
          other_credit: Number(r.other_credit) || 0,
          entry_no: r.entry_no == null ? null : Number(r.entry_no),
        },
        isEuGroup,
      ),
    );
    const inPeriod = all.filter((e) => e.posting_date >= from);
    const openBefore = all.filter((e) => e.posting_date < from && e.status === "Open");
    const entries = includeOpenBefore ? [...openBefore, ...inPeriod] : inPeriod;

    const cur = await pool.query<{ base_currency: string | null }>(`SELECT base_currency FROM companies WHERE id = $1`, [companyId]);
    return {
      from,
      to,
      status,
      include_open_before: includeOpenBefore,
      boxes: vatBoxes(entries),
      entries,
      open_before: openBefore,
      vat_accounts: vatAccounts.length,
      currency: cur.rows[0]?.base_currency || "GBP",
    };
  },
};
