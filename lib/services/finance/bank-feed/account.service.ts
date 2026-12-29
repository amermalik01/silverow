// lib/services/finance/bank-feed/account.service.ts
//
// Feed accounts: a bank or credit card account, the G/L account its money is posted to, and
// the column layout (import template) of its statement exports.

import { pool } from "@/lib/db";
import type { AccountInput, TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";
import type { FeedAccount, FeedAccountPage, ImportTemplate } from "@/types/finance/bank-feed";

import {
  BankFeedError,
  type BankFeedUser,
  type ColumnSql,
  columnWhere,
  ensureCompanyBankFeed,
  limitOffset,
  loadAccount,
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
    FROM bank_feed_accounts a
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
  gl_account_id: String(r.gl_account_id),
  gl_account_label: String(r.gl_account_label ?? ""),
  bank_account_id: (r.bank_account_id as string) ?? null,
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

async function assertGlAccount(companyId: string, glAccountId: string, exceptId?: string) {
  const { rows } = await pool.query(`SELECT id FROM chart_of_accounts WHERE id = $1 AND company_id = $2`, [glAccountId, companyId]);
  if (!rows.length) throw new BankFeedError("Choose a G/L account of this company.");
  const used = await pool.query(
    `SELECT name FROM bank_feed_accounts WHERE company_id = $1 AND gl_account_id = $2 AND ($3::uuid IS NULL OR id <> $3::uuid)`,
    [companyId, glAccountId, exceptId ?? null],
  );
  if (used.rows.length) throw new BankFeedError(`That G/L account is already used by the feed account "${used.rows[0].name}".`, 409);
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
    await assertGlAccount(user.companyId, input.gl_account_id);
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO bank_feed_accounts (company_id, name, account_type, gl_account_id, bank_account_id, bank_name, account_mask, currency,
                                       opening_balance, opening_balance_date, is_active, notes, import_template, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14)
       RETURNING id`,
      [
        user.companyId,
        input.name,
        input.account_type,
        input.gl_account_id,
        input.bank_account_id,
        input.bank_name,
        input.account_mask,
        input.currency,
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

  static async update(user: BankFeedUser, id: string, input: AccountInput): Promise<void> {
    const current = await loadAccount(pool, user.companyId, id);
    if (current.gl_account_id !== input.gl_account_id) {
      const used = await pool.query(
        `SELECT 1 FROM bank_feed_matches m JOIN bank_statement_lines l ON l.id = m.line_id
          WHERE l.company_id = $1 AND l.account_id = $2
         UNION ALL
         SELECT 1 FROM bank_reconciliations r WHERE r.company_id = $1 AND r.account_id = $2
         LIMIT 1`,
        [user.companyId, id],
      );
      if (used.rows.length) {
        throw new BankFeedError("The G/L account can't change once bank lines are matched or reconciled against it.", 409);
      }
      await assertGlAccount(user.companyId, input.gl_account_id, id);
    }
    const finalised = await pool.query(`SELECT 1 FROM bank_reconciliations WHERE company_id = $1 AND account_id = $2 AND status = 'finalised' LIMIT 1`, [
      user.companyId,
      id,
    ]);
    const openingChanged =
      Math.round(num(current.opening_balance) * 100) !== Math.round(input.opening_balance * 100) ||
      String(current.opening_balance_date ?? "").slice(0, 10) !== String(input.opening_balance_date ?? "");
    if (finalised.rows.length && openingChanged) {
      // Kept as it is: the first reconciliation started from it
      input.opening_balance = num(current.opening_balance);
    }
    await pool.query(
      `UPDATE bank_feed_accounts
          SET name = $3, account_type = $4, gl_account_id = $5, bank_account_id = $6, bank_name = $7, account_mask = $8, currency = $9,
              opening_balance = $10, opening_balance_date = CASE WHEN $14 THEN opening_balance_date ELSE $11::date END,
              is_active = $12, notes = $13,
              import_template = CASE WHEN $15 THEN $16::jsonb ELSE import_template END,
              updated_at = now()
        WHERE id = $1 AND company_id = $2`,
      [
        id,
        user.companyId,
        input.name,
        input.account_type,
        input.gl_account_id,
        input.bank_account_id,
        input.bank_name,
        input.account_mask,
        input.currency,
        input.opening_balance,
        input.opening_balance_date,
        input.is_active,
        input.notes,
        finalised.rows.length > 0,
        input.import_template !== undefined,
        input.import_template ? JSON.stringify(input.import_template) : null,
      ],
    );
  }

  static async saveTemplate(user: BankFeedUser, id: string, template: ImportTemplate): Promise<void> {
    await loadAccount(pool, user.companyId, id);
    await pool.query(`UPDATE bank_feed_accounts SET import_template = $3::jsonb, updated_at = now() WHERE id = $1 AND company_id = $2`, [
      id,
      user.companyId,
      JSON.stringify(template),
    ]);
  }

  static async remove(user: BankFeedUser, id: string): Promise<void> {
    await loadAccount(pool, user.companyId, id);
    const used = await pool.query(`SELECT 1 FROM bank_statement_imports WHERE company_id = $1 AND account_id = $2 LIMIT 1`, [user.companyId, id]);
    if (used.rows.length) throw new BankFeedError("The account has statement imports: make it inactive instead.", 409);
    await pool.query(`DELETE FROM bank_feed_accounts WHERE id = $1 AND company_id = $2`, [id, user.companyId]);
  }

  /** Setup › Company › Bank Accounts records, to link (optional). */
  static async bankAccounts(user: BankFeedUser): Promise<{ id: string; label: string; currency: string | null }[]> {
    try {
      const { rows } = await pool.query(
        `SELECT id::text AS id,
                concat_ws(' · ', COALESCE(NULLIF(preferred_name, ''), account_name), NULLIF(bank_name, ''),
                          CASE WHEN COALESCE(account_no, '') <> '' THEN '****' || right(account_no, 4) END) AS label,
                currency::text AS currency
           FROM bank_accounts WHERE company_id = $1 ORDER BY 2`,
        [user.companyId],
      );
      return rows;
    } catch {
      return [];
    }
  }
}
