// lib/services/finance/bank-feed/account.service.ts
//
// Feed setups: a company bank or credit card account (Setup › Company › Bank Accounts, where its
// name, number, currency and G/L account are kept) set up for Bank Feed, with the column layout
// (import template) of its statement exports and where its first reconciliation starts.

import { pool } from "@/lib/db";
import type { AccountInput, TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";
import type { BankAccountOption, FeedAccount, FeedAccountPage, ImportTemplate } from "@/types/finance/bank-feed";

import {
  BankFeedError,
  type BankFeedUser,
  FEED_ACCOUNTS,
  type ColumnSql,
  columnWhere,
  ensureCompanyBankFeed,
  limitOffset,
  num,
  numOrNull,
} from "./bank-feed-common";

export const ACCOUNT_COLUMNS = [
  "name",
  "account_type",
  "gl_account",
  "bank_name",
  "account_mask",
  "currency",
  "ledger_balance",
  "statement_balance",
  "statement_date",
  "last_import_at",
  "unmatched_count",
  "reconciled_date",
  "is_active",
  "actions",
] as const;

const COLUMN_SQL: ColumnSql = {
  name: { sql: "a.name", kind: "text" },
  account_type: { sql: "a.account_type", kind: "select" },
  gl_account: { sql: "(c.code || ' ' || c.name)", kind: "text" },
  bank_name: { sql: "a.bank_name", kind: "text" },
  account_mask: { sql: "a.account_mask", kind: "text" },
  currency: { sql: "a.currency", kind: "text" },
  ledger_balance: { sql: "COALESCE(lb.balance, 0)", kind: "number" },
  statement_balance: { sql: "a.statement_balance", kind: "number" },
  statement_date: { sql: "a.statement_date", kind: "date" },
  last_import_at: { sql: "a.last_import_at::date", kind: "date" },
  unmatched_count: { sql: "COALESCE(lc.unmatched, 0)", kind: "number" },
  reconciled_date: { sql: "a.reconciled_date", kind: "date" },
  is_active: { sql: "CASE WHEN a.is_active THEN 'active' ELSE 'inactive' END", kind: "select" },
  actions: { sql: "a.name", kind: "text" },
};

export const ACCOUNT_SELECT = `
  SELECT a.*, to_char(a.opening_balance_date, 'YYYY-MM-DD') AS opening_date,
         to_char(a.statement_date, 'YYYY-MM-DD') AS statement_day,
         to_char(a.reconciled_date, 'YYYY-MM-DD') AS reconciled_day,
         COALESCE(c.code || ' - ' || c.name, '') AS gl_account_label,
         COALESCE(lb.balance, 0) AS ledger_balance,
         COALESCE(lc.unmatched, 0) AS unmatched_count,
         COALESCE(lc.proposed, 0) AS proposed_count
    FROM bank_feed_account_details a
    LEFT JOIN chart_of_accounts c ON c.id = a.gl_account_id AND c.company_id = a.company_id
    LEFT JOIN LATERAL (
      SELECT ROUND(SUM(COALESCE(g.debit, 0) - COALESCE(g.credit, 0))::numeric, 2) AS balance
        FROM gl_ledger_entries g WHERE g.company_id = a.company_id AND g.account_id = a.gl_account_id
    ) lb ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE l.status = 'unmatched')::int AS unmatched,
             COUNT(*) FILTER (WHERE l.status = 'proposed')::int AS proposed
        FROM bank_statement_lines l WHERE l.company_id = a.company_id AND l.account_id = a.id
    ) lc ON true`;

export const toAccount = (r: Record<string, unknown>): FeedAccount => ({
  id: String(r.id),
  name: String(r.name),
  account_type: r.account_type === "credit_card" ? "credit_card" : "bank",
  gl_account_id: r.gl_account_id ? String(r.gl_account_id) : "",
  gl_account_label: String(r.gl_account_label ?? ""),
  bank_account_id: String(r.bank_account_id),
  bank_name: (r.bank_name as string) ?? null,
  account_mask: (r.account_mask as string) ?? null,
  currency: String(r.currency ?? "GBP"),
  feed_method: String(r.feed_method ?? "manual"),
  import_template: (r.import_template as ImportTemplate) ?? null,
  opening_balance: num(r.opening_balance),
  opening_balance_date: (r.opening_date as string) ?? null,
  statement_balance: numOrNull(r.statement_balance),
  statement_date: (r.statement_day as string) ?? null,
  last_import_at: r.last_import_at ? new Date(r.last_import_at as string).toISOString() : null,
  reconciled_balance: numOrNull(r.reconciled_balance),
  reconciled_date: (r.reconciled_day as string) ?? null,
  ledger_balance: num(r.ledger_balance),
  unmatched_count: num(r.unmatched_count),
  proposed_count: num(r.proposed_count),
  is_active: Boolean(r.is_active),
  notes: (r.notes as string) ?? null,
  created_at: r.created_at ? new Date(r.created_at as string).toISOString() : "",
});

/**
 * The company bank account to set up a feed for: of this company, with a G/L account, not set
 * up yet, and no other feed setup on the same G/L account (bank lines are matched by it).
 */
async function assertBankAccount(companyId: string, bankAccountId: string, exceptId?: string) {
  const { rows } = await pool.query(
    `SELECT id, account_id, COALESCE(NULLIF(preferred_name, ''), account_name) AS name FROM bank_accounts WHERE id::text = $1 AND company_id = $2`,
    [bankAccountId, companyId],
  );
  const bank = rows[0];
  if (!bank) throw new BankFeedError("Choose a bank account of this company (Setup › Company › Bank Accounts).");
  if (!bank.account_id) throw new BankFeedError(`Set the G/L account of "${bank.name}" in Setup › Company › Bank Accounts first.`);
  const used = await pool.query(
    `SELECT name, bank_account_id::text AS bank_account_id FROM ${FEED_ACCOUNTS}
      WHERE company_id = $1 AND ($3::uuid IS NULL OR id <> $3::uuid)
        AND (bank_account_id::text = $2 OR gl_account_id = $4)`,
    [companyId, bankAccountId, exceptId ?? null, bank.account_id],
  );
  if (used.rows.length) {
    throw new BankFeedError(
      used.rows[0].bank_account_id === bankAccountId
        ? `"${bank.name}" is already set up for Bank Feed.`
        : `"${used.rows[0].name}" is set up for Bank Feed on the same G/L account: give each bank account its own G/L account.`,
      409,
    );
  }
}

export class BankFeedAccountService {
  static async list(user: BankFeedUser, q: TableQueryInput): Promise<FeedAccountPage> {
    await ensureCompanyBankFeed(user.companyId);
    const params: unknown[] = [user.companyId];
    const where = ["a.company_id = $1"];
    if (q.search) {
      params.push(`%${q.search}%`);
      where.push(`(a.name ILIKE $${params.length} OR a.bank_name ILIKE $${params.length} OR a.account_mask ILIKE $${params.length})`);
    }
    if (q.status === "active") where.push("a.is_active");
    columnWhere(COLUMN_SQL, q.columns, params, where);
    const filter = `WHERE ${where.join(" AND ")}`;
    const sort = COLUMN_SQL[q.sort]?.sql ?? "a.name";
    const [rows, count] = await Promise.all([
      pool.query(`${ACCOUNT_SELECT} ${filter} ORDER BY ${sort} ${q.dir === "asc" ? "ASC" : "DESC"} NULLS LAST, a.name ${limitOffset(q)}`, params),
      pool.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM (${ACCOUNT_SELECT} ${filter}) x`,
        params,
      ),
    ]);
    return { rows: rows.rows.map(toAccount), total: count.rows[0]?.total ?? 0 };
  }

  /** Every active account (pickers). */
  static async options(user: BankFeedUser): Promise<FeedAccount[]> {
    await ensureCompanyBankFeed(user.companyId);
    const { rows } = await pool.query(`${ACCOUNT_SELECT} WHERE a.company_id = $1 ORDER BY a.is_active DESC, a.name`, [user.companyId]);
    return rows.map(toAccount);
  }

  static async get(user: BankFeedUser, id: string): Promise<FeedAccount> {
    const { rows } = await pool.query(`${ACCOUNT_SELECT} WHERE a.company_id = $1 AND a.id::text = $2`, [user.companyId, id]);
    if (!rows.length) throw new BankFeedError("Bank feed account not found.", 404);
    return toAccount(rows[0]);
  }

  static async create(user: BankFeedUser, input: AccountInput): Promise<string> {
    await ensureCompanyBankFeed(user.companyId);
    await assertBankAccount(user.companyId, input.bank_account_id);
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO bank_feed_accounts (company_id, bank_account_id, opening_balance, opening_balance_date, is_active, notes, import_template, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       RETURNING id`,
      [
        user.companyId,
        input.bank_account_id,
        input.opening_balance,
        input.opening_balance_date,
        input.is_active,
        input.notes,
        input.import_template ? JSON.stringify(input.import_template) : null,
        user.userId,
      ],
    );
    return rows[0].id;
  }

  /** The bank account itself is changed in Setup › Company › Bank Accounts; this is the feed setup only. */
  static async update(user: BankFeedUser, id: string, input: AccountInput): Promise<void> {
    const { rows } = await pool.query(
      `SELECT bank_account_id::text AS bank_account_id, opening_balance, to_char(opening_balance_date, 'YYYY-MM-DD') AS opening_day
         FROM bank_feed_accounts WHERE id::text = $1 AND company_id = $2`,
      [id, user.companyId],
    );
    const current = rows[0];
    if (!current) throw new BankFeedError("Bank feed account not found.", 404);
    if (current.bank_account_id !== input.bank_account_id) {
      throw new BankFeedError("The bank account of a feed setup can't change: set up the other bank account instead.", 409);
    }
    const finalised = await pool.query(`SELECT 1 FROM bank_reconciliations WHERE company_id = $1 AND account_id = $2 AND status = 'finalised' LIMIT 1`, [
      user.companyId,
      id,
    ]);
    // Kept once reconciled: the first reconciliation started from it
    const keepOpening = finalised.rows.length > 0;
    await pool.query(
      `UPDATE bank_feed_accounts
          SET opening_balance = CASE WHEN $3 THEN opening_balance ELSE $4 END,
              opening_balance_date = CASE WHEN $3 THEN opening_balance_date ELSE $5::date END,
              is_active = $6, notes = $7,
              import_template = CASE WHEN $8 THEN $9::jsonb ELSE import_template END,
              updated_at = now()
        WHERE id = $1 AND company_id = $2`,
      [
        id,
        user.companyId,
        keepOpening,
        input.opening_balance,
        input.opening_balance_date,
        input.is_active,
        input.notes,
        input.import_template !== undefined,
        input.import_template ? JSON.stringify(input.import_template) : null,
      ],
    );
  }

  static async saveTemplate(user: BankFeedUser, id: string, template: ImportTemplate): Promise<void> {
    const res = await pool.query(`UPDATE bank_feed_accounts SET import_template = $3::jsonb, updated_at = now() WHERE id::text = $1 AND company_id = $2`, [
      id,
      user.companyId,
      JSON.stringify(template),
    ]);
    if (!res.rowCount) throw new BankFeedError("Bank feed account not found.", 404);
  }

  static async remove(user: BankFeedUser, id: string): Promise<void> {
    const found = await pool.query(`SELECT 1 FROM bank_feed_accounts WHERE id::text = $1 AND company_id = $2`, [id, user.companyId]);
    if (!found.rows.length) throw new BankFeedError("Bank feed account not found.", 404);
    const used = await pool.query(`SELECT 1 FROM bank_statement_imports WHERE company_id = $1 AND account_id = $2 LIMIT 1`, [user.companyId, id]);
    if (used.rows.length) throw new BankFeedError("The account has statement imports: make it inactive instead.", 409);
    await pool.query(`DELETE FROM bank_feed_accounts WHERE id = $1 AND company_id = $2`, [id, user.companyId]);
  }

  /** Setup › Company › Bank Accounts records, with their G/L account and feed setup (the picker of a new feed setup). */
  static async bankAccounts(user: BankFeedUser): Promise<BankAccountOption[]> {
    const { rows } = await pool.query(
      `SELECT b.id::text AS id, COALESCE(NULLIF(b.preferred_name, ''), b.account_name) AS name, b.bank_name,
              CASE WHEN COALESCE(b.account_no, '') NOT IN ('', '-') THEN '****' || right(b.account_no, 4) END AS account_mask,
              b.sort_code, COALESCE(NULLIF(b.account_type, ''), 'bank') AS account_type,
              CASE WHEN length(btrim(COALESCE(b.currency, ''))) = 3 THEN upper(btrim(b.currency)) ELSE 'GBP' END AS currency,
              b.account_id::text AS gl_account_id,
              CASE WHEN c.id IS NULL THEN NULL ELSE c.code || ' - ' || c.name END AS gl_account_label,
              f.id::text AS feed_account_id
         FROM bank_accounts b
         LEFT JOIN chart_of_accounts c ON c.id = b.account_id AND c.company_id = b.company_id
         LEFT JOIN bank_feed_accounts f ON f.bank_account_id = b.id AND f.company_id = b.company_id
        WHERE b.company_id = $1
        ORDER BY 2`,
      [user.companyId],
    );
    return rows as BankAccountOption[];
  }
}
