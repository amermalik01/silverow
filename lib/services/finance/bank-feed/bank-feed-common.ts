// lib/services/finance/bank-feed/bank-feed-common.ts
//
// Shared by the Bank Feed services: the error type, numbers, the company's first-use setup
// (settings row and its own "bank_feed" / "bank_reconciliation" number series) and the
// G/L entry query of a feed account.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import type { TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";

export class BankFeedError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export type Db = Pick<PoolClient, "query">;

export type BankFeedUser = { companyId: string; userId: string; isAdmin: boolean };

export const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const round2 = (n: number): number => Math.round(n * 100) / 100;
export const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : num(v));

const SERIES = [
  { name: "bank_feed", label: "Bank Feed", prefix: "BF-" },
  { name: "bank_reconciliation", label: "Bank Reconciliation", prefix: "REC-" },
] as const;

const readyCompanies = new Set<string>();

/** Settings row and the company's own number series, the first time it uses Bank Feed. */
export async function ensureCompanyBankFeed(companyId: string): Promise<void> {
  if (readyCompanies.has(companyId)) return;
  await pool.query(`INSERT INTO bank_feed_settings (company_id) VALUES ($1) ON CONFLICT (company_id) DO NOTHING`, [companyId]);
  for (const s of SERIES) {
    await pool.query(
      `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
       SELECT $1::varchar, $2::varchar, $3::varchar, 1, 4, true
       WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = $1::varchar)`,
      [s.name, s.label, s.prefix],
    );
  }
  // Each company numbers its own imports and reconciliations, never shared with another company
  await pool.query(
    `INSERT INTO sequences (company_id, module, display_name, prefix, current_value, padding)
     SELECT $1, m.name, m.display_name, m.default_prefix, GREATEST(COALESCE(m.default_start, 1) - 1, 0), COALESCE(m.default_padding, 4)
       FROM ref_modules m WHERE m.name IN ('bank_feed', 'bank_reconciliation')
     ON CONFLICT (company_id, module) DO NOTHING`,
    [companyId],
  );
  readyCompanies.add(companyId);
}

export async function nextNumber(db: Db, companyId: string, series: "bank_feed" | "bank_reconciliation"): Promise<string> {
  const { rows } = await db.query<{ code: string }>(`SELECT public.get_next_sequence($1, $2) AS code`, [companyId, series]);
  const code = rows[0]?.code;
  if (!code) throw new BankFeedError("The number series could not give a number. Check Setup › Number Series.", 500);
  return code;
}

export type BankFeedSettings = {
  match_date_window: number;
  amount_tolerance: number;
  stale_after_days: number;
  suspense_account_id: string | null;
  suspense_account_label: string | null;
  notify_emails: string | null;
};

export async function getSettings(db: Db, companyId: string): Promise<BankFeedSettings> {
  const { rows } = await db.query(
    `SELECT s.match_date_window, s.amount_tolerance, s.stale_after_days, s.suspense_account_id, s.notify_emails,
            CASE WHEN a.id IS NULL THEN NULL ELSE a.code || ' - ' || a.name END AS suspense_account_label
       FROM bank_feed_settings s
       LEFT JOIN chart_of_accounts a ON a.id = s.suspense_account_id AND a.company_id = s.company_id
      WHERE s.company_id = $1`,
    [companyId],
  );
  const r = rows[0] ?? {};
  return {
    match_date_window: r.match_date_window ?? 7,
    amount_tolerance: num(r.amount_tolerance),
    stale_after_days: r.stale_after_days ?? 7,
    suspense_account_id: r.suspense_account_id ?? null,
    suspense_account_label: r.suspense_account_label ?? null,
    notify_emails: r.notify_emails ?? null,
  };
}

/**
 * Feed setups with their company bank account's name, type, G/L account and currency
 * (view bank_feed_account_details). Write to bank_feed_accounts, read from this.
 */
export const FEED_ACCOUNTS = "bank_feed_account_details";

/** The feed account, checked to belong to the company. */
export async function loadAccount(db: Db, companyId: string, accountId: string, lock = false) {
  if (lock) await db.query(`SELECT id FROM bank_feed_accounts WHERE id::text = $1 AND company_id = $2 FOR UPDATE`, [accountId, companyId]);
  const { rows } = await db.query(`SELECT * FROM ${FEED_ACCOUNTS} WHERE id::text = $1 AND company_id = $2`, [accountId, companyId]);
  if (!rows[0]) throw new BankFeedError("Bank feed account not found.", 404);
  if (!rows[0].gl_account_id) {
    throw new BankFeedError("Its bank account has no G/L account: set it in Setup › Company › Bank Accounts.", 409);
  }
  return rows[0] as {
    id: string;
    bank_account_id: string;
    name: string;
    gl_account_id: string;
    currency: string;
    opening_balance: string;
    opening_balance_date: string | null;
    import_template: unknown;
    is_active: boolean;
  };
}

/**
 * G/L entries on the account's G/L account, as money in (+) / money out (−):
 * debit − credit. Joined with their bank line match and reconciliation (when any).
 * $1 company, $2 G/L account.
 */
export const GL_ENTRY_SELECT = `
  SELECT g.id::text AS id, to_char(g.posting_date, 'YYYY-MM-DD') AS posting_date,
         ROUND((COALESCE(g.debit, 0) - COALESCE(g.credit, 0))::numeric, 2) AS amount,
         COALESCE(g.document_no, g.source_document_no, g.reference) AS document_no,
         g.reference, g.description, g.source_type, g.source_journal_id::text AS journal_id,
         g.party_type::text AS party_type,
         COALESCE(p.name, '') AS party_name,
         m.line_id::text AS matched_line_id,
         ri.reconciliation_id::text AS reconciliation_id
    FROM gl_ledger_entries g
    LEFT JOIN parties p ON p.id = g.party_id AND p.company_id = g.company_id
    LEFT JOIN bank_feed_matches m ON m.company_id = g.company_id AND m.gl_entry_id = g.id::text
    LEFT JOIN bank_reconciliation_items ri ON ri.company_id = g.company_id AND ri.gl_entry_id = g.id::text
   WHERE g.company_id = $1 AND g.account_id = $2`;

export type GlEntry = {
  id: string;
  posting_date: string;
  amount: number;
  document_no: string | null;
  reference: string | null;
  description: string | null;
  source_type: string | null;
  journal_id: string | null;
  party_type: string | null;
  party_name: string;
  matched_line_id: string | null;
  reconciliation_id: string | null;
};

export const mapGlEntry = (r: Record<string, unknown>): GlEntry => ({
  id: String(r.id),
  posting_date: String(r.posting_date),
  amount: num(r.amount),
  document_no: (r.document_no as string) ?? null,
  reference: (r.reference as string) ?? null,
  description: (r.description as string) ?? null,
  source_type: (r.source_type as string) ?? null,
  journal_id: (r.journal_id as string) ?? null,
  party_type: (r.party_type as string) ?? null,
  party_name: String(r.party_name ?? ""),
  matched_line_id: (r.matched_line_id as string) ?? null,
  reconciliation_id: (r.reconciliation_id as string) ?? null,
});

/* ------------------------------------------------------------------ tables */

export type ColumnKind = "text" | "select" | "date" | "number";
export type ColumnSql = Record<string, { sql: string; kind: ColumnKind }>;

/**
 * WHERE parts and parameters for the column filters of a table (DataTable sends
 * { key: { value | from | to } }). Starts from the given parameters ($1 = company).
 */
export function columnWhere(columns: ColumnSql, filters: TableQueryInput["columns"], params: unknown[], where: string[]): void {
  const add = (sql: (n: number) => string, v: unknown) => {
    params.push(v);
    where.push(sql(params.length));
  };
  for (const [key, f] of Object.entries(filters)) {
    const c = columns[key];
    if (!c || !f) continue;
    if (c.kind === "date" || c.kind === "number") {
      const cast = c.kind === "date" ? "date" : "numeric";
      if (f.from) add((n) => `${c.sql} >= $${n}::${cast}`, f.from);
      if (f.to) add((n) => `${c.sql} <= $${n}::${cast}`, f.to);
      if (f.value && c.kind === "number") add((n) => `${c.sql} = $${n}::numeric`, f.value);
    } else if (f.value) {
      if (c.kind === "select") add((n) => `${c.sql}::text = $${n}`, f.value);
      else add((n) => `${c.sql}::text ILIKE $${n}`, `%${f.value}%`);
    }
  }
}

export const limitOffset = (q: Pick<TableQueryInput, "page" | "pageSize">) => `LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`;
