// lib/services/finance/bank-feed/reconciliation.service.ts
//
// Statement reconciliation of a feed account:
//   opening balance   the previous finalised reconciliation's closing balance (the account's
//                     opening balance for the first one)
//   + cleared         the G/L entries of the bank account ticked as on the statement
//   = closing balance the statement's balance on the statement date
// It can be finalised only when the difference is nil. Finalising locks the ticked entries and
// marks their bank lines as reconciled. Only the latest finalised reconciliation can be undone.

import { pool } from "@/lib/db";
import type { TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";
import type { Reconciliation, ReconciliationDetail, ReconciliationPage } from "@/types/finance/bank-feed";

import {
  BankFeedError,
  type BankFeedUser,
  type ColumnSql,
  type Db,
  GL_ENTRY_SELECT,
  columnWhere,
  ensureCompanyBankFeed,
  limitOffset,
  loadAccount,
  mapGlEntry,
  nextNumber,
  num,
  numOrNull,
  round2,
} from "./bank-feed-common";

export const RECONCILIATION_COLUMNS = [
  "rec_no",
  "account_name",
  "statement_date",
  "opening_balance",
  "cleared_total",
  "closing_balance",
  "difference",
  "item_count",
  "status",
  "finalised_at",
  "actions",
] as const;

const COLUMN_SQL: ColumnSql = {
  rec_no: { sql: "r.rec_no", kind: "text" },
  account_name: { sql: "a.name", kind: "text" },
  statement_date: { sql: "r.statement_date", kind: "date" },
  opening_balance: { sql: "r.opening_balance", kind: "number" },
  cleared_total: { sql: "r.cleared_total", kind: "number" },
  closing_balance: { sql: "r.closing_balance", kind: "number" },
  difference: { sql: "(r.closing_balance - r.opening_balance - r.cleared_total)", kind: "number" },
  item_count: { sql: "COALESCE(ic.n, 0)", kind: "number" },
  status: { sql: "r.status", kind: "select" },
  finalised_at: { sql: "r.finalised_at::date", kind: "date" },
  actions: { sql: "r.statement_date", kind: "date" },
};

const REC_FROM = `
    FROM bank_reconciliations r
    JOIN bank_feed_account_details a ON a.id = r.account_id AND a.company_id = r.company_id
    LEFT JOIN LATERAL (SELECT COUNT(*)::int AS n FROM bank_reconciliation_items i WHERE i.reconciliation_id = r.id) ic ON true`;

const REC_SELECT = `
  SELECT r.*, to_char(r.statement_date, 'YYYY-MM-DD') AS statement_day, a.name AS account_name, a.currency,
         COALESCE(ic.n, 0) AS item_count, uc.name AS created_by_name, uf.name AS finalised_by_name
    ${REC_FROM}
    LEFT JOIN users uc ON uc.id = r.created_by
    LEFT JOIN users uf ON uf.id = r.finalised_by`;

const toRec = (r: Record<string, unknown>): Reconciliation => {
  const opening = num(r.opening_balance);
  const closing = num(r.closing_balance);
  const cleared = num(r.cleared_total);
  return {
    id: String(r.id),
    rec_no: String(r.rec_no),
    account_id: String(r.account_id),
    account_name: String(r.account_name ?? ""),
    currency: String(r.currency ?? "GBP"),
    statement_date: String(r.statement_day ?? ""),
    opening_balance: opening,
    closing_balance: closing,
    cleared_total: cleared,
    difference: round2(closing - opening - cleared),
    item_count: num(r.item_count),
    status: r.status as Reconciliation["status"],
    notes: (r.notes as string) ?? null,
    created_at: r.created_at ? new Date(r.created_at as string).toISOString() : "",
    created_by_name: (r.created_by_name as string) ?? null,
    finalised_at: r.finalised_at ? new Date(r.finalised_at as string).toISOString() : null,
    finalised_by_name: (r.finalised_by_name as string) ?? null,
  };
};

async function lockRec(db: Db, companyId: string, id: string) {
  const { rows } = await db.query(
    `SELECT r.*, to_char(r.statement_date, 'YYYY-MM-DD') AS statement_day, a.gl_account_id,
            to_char(a.opening_balance_date, 'YYYY-MM-DD') AS opening_day
       FROM bank_reconciliations r JOIN bank_feed_account_details a ON a.id = r.account_id AND a.company_id = r.company_id
      WHERE r.company_id = $1 AND r.id::text = $2 FOR UPDATE OF r`,
    [companyId, id],
  );
  if (!rows[0]) throw new BankFeedError("Reconciliation not found.", 404);
  return rows[0];
}

async function refreshTotal(db: Db, companyId: string, id: string) {
  await db.query(
    `UPDATE bank_reconciliations r
        SET cleared_total = COALESCE((SELECT SUM(i.amount) FROM bank_reconciliation_items i WHERE i.reconciliation_id = r.id), 0), updated_at = now()
      WHERE r.id = $1 AND r.company_id = $2`,
    [id, companyId],
  );
}

/** Ticks the matched G/L entries up to the statement date that no reconciliation holds yet. */
async function clearMatched(db: Db, companyId: string, rec: { id: string; gl_account_id: string; statement_day: string; opening_day: string | null }) {
  await db.query(
    `INSERT INTO bank_reconciliation_items (company_id, reconciliation_id, gl_entry_id, amount)
     SELECT $1, $2, g.id::text, ROUND((COALESCE(g.debit, 0) - COALESCE(g.credit, 0))::numeric, 2)
       FROM gl_ledger_entries g
       JOIN bank_feed_matches m ON m.company_id = g.company_id AND m.gl_entry_id = g.id::text
      WHERE g.company_id = $1 AND g.account_id = $3 AND g.posting_date <= $4::date
        AND ($5::date IS NULL OR g.posting_date > $5::date)
        AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_items i WHERE i.company_id = $1 AND i.gl_entry_id = g.id::text)
     ON CONFLICT (company_id, gl_entry_id) DO NOTHING`,
    [companyId, rec.id, rec.gl_account_id, rec.statement_day, rec.opening_day],
  );
}

export class BankFeedReconciliationService {
  static async list(user: BankFeedUser, q: TableQueryInput): Promise<ReconciliationPage> {
    await ensureCompanyBankFeed(user.companyId);
    const params: unknown[] = [user.companyId];
    const where = ["r.company_id = $1"];
    if (q.account_id) {
      params.push(q.account_id);
      where.push(`r.account_id = $${params.length}`);
    }
    if (q.status) {
      params.push(q.status);
      where.push(`r.status = $${params.length}`);
    }
    if (q.search) {
      params.push(`%${q.search}%`);
      where.push(`(r.rec_no ILIKE $${params.length} OR a.name ILIKE $${params.length} OR r.notes ILIKE $${params.length})`);
    }
    columnWhere(COLUMN_SQL, q.columns, params, where);
    const filter = `WHERE ${where.join(" AND ")}`;
    const sort = COLUMN_SQL[q.sort]?.sql ?? "r.statement_date";
    const [rows, count] = await Promise.all([
      pool.query(`${REC_SELECT} ${filter} ORDER BY ${sort} ${q.dir === "asc" ? "ASC" : "DESC"} NULLS LAST, r.created_at DESC ${limitOffset(q)}`, params),
      pool.query<{ total: number }>(`SELECT COUNT(*)::int AS total ${REC_FROM} ${filter}`, params),
    ]);
    return { rows: rows.rows.map(toRec), total: count.rows[0]?.total ?? 0 };
  }

  /** What a new reconciliation of the account starts from. */
  static async startInfo(user: BankFeedUser, accountId: string) {
    const account = await loadAccount(pool, user.companyId, accountId);
    const last = await pool.query(
      `SELECT rec_no, closing_balance, to_char(statement_date, 'YYYY-MM-DD') AS statement_day FROM bank_reconciliations
        WHERE company_id = $1 AND account_id = $2 AND status = 'finalised' ORDER BY statement_date DESC, finalised_at DESC LIMIT 1`,
      [user.companyId, accountId],
    );
    const draft = await pool.query(`SELECT id, rec_no FROM bank_reconciliations WHERE company_id = $1 AND account_id = $2 AND status = 'draft'`, [
      user.companyId,
      accountId,
    ]);
    const stmt = await pool.query(
      `SELECT to_char(statement_date, 'YYYY-MM-DD') AS d, statement_balance FROM bank_feed_accounts WHERE id = $1 AND company_id = $2`,
      [accountId, user.companyId],
    );
    return {
      opening_balance: last.rows[0] ? num(last.rows[0].closing_balance) : num(account.opening_balance),
      last_rec_no: last.rows[0]?.rec_no ?? null,
      last_statement_date: last.rows[0]?.statement_day ?? null,
      draft: draft.rows[0] ? { id: String(draft.rows[0].id), rec_no: String(draft.rows[0].rec_no) } : null,
      statement_date: stmt.rows[0]?.d ?? null,
      statement_balance: numOrNull(stmt.rows[0]?.statement_balance),
    };
  }

  static async create(user: BankFeedUser, input: { account_id: string; statement_date: string; closing_balance: number; notes: string | null }): Promise<string> {
    await ensureCompanyBankFeed(user.companyId);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const account = await loadAccount(client, user.companyId, input.account_id, true);
      const draft = await client.query(`SELECT rec_no FROM bank_reconciliations WHERE company_id = $1 AND account_id = $2 AND status = 'draft'`, [
        user.companyId,
        account.id,
      ]);
      if (draft.rows.length) throw new BankFeedError(`${draft.rows[0].rec_no} is still a draft for this account: finish or delete it first.`, 409);
      const last = await client.query(
        `SELECT closing_balance, to_char(statement_date, 'YYYY-MM-DD') AS d FROM bank_reconciliations
          WHERE company_id = $1 AND account_id = $2 AND status = 'finalised' ORDER BY statement_date DESC, finalised_at DESC LIMIT 1`,
        [user.companyId, account.id],
      );
      if (last.rows[0] && input.statement_date <= last.rows[0].d) {
        throw new BankFeedError(`The statement date must be after the last reconciliation (${last.rows[0].d}).`);
      }
      const opening = last.rows[0] ? num(last.rows[0].closing_balance) : num(account.opening_balance);
      const recNo = await nextNumber(client, user.companyId, "bank_reconciliation");
      const ins = await client.query<{ id: string }>(
        `INSERT INTO bank_reconciliations (company_id, account_id, rec_no, statement_date, opening_balance, closing_balance, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [user.companyId, account.id, recNo, input.statement_date, opening, input.closing_balance, input.notes, user.userId],
      );
      const id = ins.rows[0].id;
      const rec = await lockRec(client, user.companyId, id);
      await clearMatched(client, user.companyId, rec);
      await refreshTotal(client, user.companyId, id);
      await client.query("COMMIT");
      return id;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  static async get(user: BankFeedUser, id: string): Promise<ReconciliationDetail> {
    const { rows } = await pool.query(`${REC_SELECT} WHERE r.company_id = $1 AND r.id::text = $2`, [user.companyId, id]);
    if (!rows.length) throw new BankFeedError("Reconciliation not found.", 404);
    const rec = toRec(rows[0]);
    const account = await pool.query(
      `SELECT gl_account_id, to_char(opening_balance_date, 'YYYY-MM-DD') AS opening_day FROM bank_feed_account_details WHERE id = $1 AND company_id = $2`,
      [rec.account_id, user.companyId],
    );
    const gl = String(account.rows[0]?.gl_account_id);
    const openingDay = account.rows[0]?.opening_day ?? null;
    // Draft: this one's ticks plus every entry no reconciliation holds, up to the statement date.
    // Finalised: only its own entries.
    const entries = await pool.query(
      `SELECT x.*, to_char(l.txn_date, 'YYYY-MM-DD') AS bank_line_date, l.description AS bank_line_description FROM (
         ${GL_ENTRY_SELECT}
           AND (ri.reconciliation_id = $3::uuid
                OR ($4 = 'draft' AND ri.reconciliation_id IS NULL AND g.posting_date <= $5::date AND ($6::date IS NULL OR g.posting_date > $6::date)))
       ) x
       LEFT JOIN bank_statement_lines l ON l.id::text = x.matched_line_id AND l.company_id = $1
       ORDER BY x.posting_date, x.id
       LIMIT 3000`,
      [user.companyId, gl, rec.id, rec.status, rec.statement_date, openingDay],
    );
    const openLines = await pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM bank_statement_lines
        WHERE company_id = $1 AND account_id = $2 AND txn_date <= $3::date AND status IN ('unmatched', 'proposed')`,
      [user.companyId, rec.account_id, rec.statement_date],
    );
    const latest = await pool.query(
      `SELECT id FROM bank_reconciliations WHERE company_id = $1 AND account_id = $2 AND status = 'finalised'
        ORDER BY statement_date DESC, finalised_at DESC LIMIT 1`,
      [user.companyId, rec.account_id],
    );
    const hint = await pool.query(
      `SELECT balance FROM bank_statement_lines WHERE company_id = $1 AND account_id = $2 AND txn_date <= $3::date AND balance IS NOT NULL
        ORDER BY txn_date DESC, created_at DESC, line_no DESC LIMIT 1`,
      [user.companyId, rec.account_id, rec.statement_date],
    );
    return {
      reconciliation: rec,
      entries: entries.rows.map((r) => ({
        ...mapGlEntry(r),
        cleared: String(r.reconciliation_id ?? "") === rec.id,
        bank_line_date: (r.bank_line_date as string) ?? null,
        bank_line_description: (r.bank_line_description as string) ?? null,
      })),
      open_lines: openLines.rows[0]?.n ?? 0,
      is_latest: String(latest.rows[0]?.id ?? "") === rec.id,
      statement_balance_hint: numOrNull(hint.rows[0]?.balance),
    };
  }

  static async update(
    user: BankFeedUser,
    id: string,
    input: {
      statement_date?: string;
      closing_balance?: number;
      notes?: string | null;
      toggle?: { gl_entry_id: string; cleared: boolean }[];
      clear_matched?: boolean;
    },
  ): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const rec = await lockRec(client, user.companyId, id);
      if (rec.status !== "draft") throw new BankFeedError("A finalised reconciliation can't change: undo it first.", 409);
      if (input.statement_date && input.statement_date !== rec.statement_day) {
        const last = await client.query(
          `SELECT to_char(MAX(statement_date), 'YYYY-MM-DD') AS d FROM bank_reconciliations WHERE company_id = $1 AND account_id = $2 AND status = 'finalised'`,
          [user.companyId, rec.account_id],
        );
        if (last.rows[0]?.d && input.statement_date <= last.rows[0].d) {
          throw new BankFeedError(`The statement date must be after the last reconciliation (${last.rows[0].d}).`);
        }
        // Ticks after the new date go
        await client.query(
          `DELETE FROM bank_reconciliation_items i USING gl_ledger_entries g
            WHERE i.reconciliation_id = $1 AND i.company_id = $2 AND g.id::text = i.gl_entry_id AND g.posting_date > $3::date`,
          [id, user.companyId, input.statement_date],
        );
        rec.statement_day = input.statement_date;
      }
      await client.query(
        `UPDATE bank_reconciliations
            SET statement_date = COALESCE($3::date, statement_date), closing_balance = COALESCE($4::numeric, closing_balance),
                notes = CASE WHEN $5 THEN $6 ELSE notes END, updated_at = now()
          WHERE id = $1 AND company_id = $2`,
        [id, user.companyId, input.statement_date ?? null, input.closing_balance ?? null, input.notes !== undefined, input.notes ?? null],
      );
      if (input.toggle?.length) {
        const on = input.toggle.filter((t) => t.cleared).map((t) => t.gl_entry_id);
        const off = input.toggle.filter((t) => !t.cleared).map((t) => t.gl_entry_id);
        if (off.length) {
          await client.query(`DELETE FROM bank_reconciliation_items WHERE company_id = $1 AND reconciliation_id = $2 AND gl_entry_id = ANY($3::text[])`, [
            user.companyId,
            id,
            off,
          ]);
        }
        if (on.length) {
          const res = await client.query(
            `INSERT INTO bank_reconciliation_items (company_id, reconciliation_id, gl_entry_id, amount)
             SELECT $1, $2, g.id::text, ROUND((COALESCE(g.debit, 0) - COALESCE(g.credit, 0))::numeric, 2)
               FROM gl_ledger_entries g
              WHERE g.company_id = $1 AND g.account_id = $3 AND g.id::text = ANY($4::text[]) AND g.posting_date <= $5::date
                AND ($6::date IS NULL OR g.posting_date > $6::date)
             ON CONFLICT (company_id, gl_entry_id) DO NOTHING`,
            [user.companyId, id, rec.gl_account_id, on, rec.statement_day, rec.opening_day],
          );
          if ((res.rowCount ?? 0) < on.length) {
            const held = await client.query(
              `SELECT COUNT(*)::int AS n FROM bank_reconciliation_items WHERE company_id = $1 AND reconciliation_id = $2 AND gl_entry_id = ANY($3::text[])`,
              [user.companyId, id, on],
            );
            if ((held.rows[0]?.n ?? 0) < on.length) {
              throw new BankFeedError("A ticked entry is after the statement date, on another account or in another reconciliation.", 409);
            }
          }
        }
      }
      if (input.clear_matched) await clearMatched(client, user.companyId, rec);
      await refreshTotal(client, user.companyId, id);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  static async finalise(user: BankFeedUser, id: string): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await refreshTotal(client, user.companyId, id);
      const rec = await lockRec(client, user.companyId, id);
      if (rec.status !== "draft") throw new BankFeedError("This reconciliation is already finalised.", 409);
      const difference = round2(num(rec.closing_balance) - num(rec.opening_balance) - num(rec.cleared_total));
      if (Math.abs(difference) >= 0.005) {
        throw new BankFeedError(`The difference is ${difference.toFixed(2)}: it must be nil to finalise.`);
      }
      await client.query(
        `UPDATE bank_reconciliations SET status = 'finalised', finalised_at = now(), finalised_by = $3, updated_at = now() WHERE id = $1 AND company_id = $2`,
        [id, user.companyId, user.userId],
      );
      // Bank lines whose every matched entry is cleared here
      await client.query(
        `UPDATE bank_statement_lines l SET status = 'reconciled', reconciliation_id = $2
          WHERE l.company_id = $1 AND l.account_id = $3 AND l.status = 'matched'
            AND EXISTS (SELECT 1 FROM bank_feed_matches m WHERE m.line_id = l.id)
            AND NOT EXISTS (
              SELECT 1 FROM bank_feed_matches m
               WHERE m.line_id = l.id
                 AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_items i WHERE i.reconciliation_id = $2 AND i.gl_entry_id = m.gl_entry_id))`,
        [user.companyId, id, rec.account_id],
      );
      await client.query(
        `UPDATE bank_feed_accounts SET reconciled_balance = $3, reconciled_date = $4::date, updated_at = now() WHERE id = $1 AND company_id = $2`,
        [rec.account_id, user.companyId, rec.closing_balance, rec.statement_day],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /** Back to draft: only the account's latest finalised reconciliation, while no other draft exists. */
  static async undo(user: BankFeedUser, id: string): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const rec = await lockRec(client, user.companyId, id);
      if (rec.status !== "finalised") throw new BankFeedError("This reconciliation is not finalised.", 409);
      const latest = await client.query(
        `SELECT id FROM bank_reconciliations WHERE company_id = $1 AND account_id = $2 AND status = 'finalised'
          ORDER BY statement_date DESC, finalised_at DESC LIMIT 1`,
        [user.companyId, rec.account_id],
      );
      if (String(latest.rows[0]?.id) !== String(rec.id)) throw new BankFeedError("Only the latest reconciliation of the account can be undone.", 409);
      const draft = await client.query(`SELECT rec_no FROM bank_reconciliations WHERE company_id = $1 AND account_id = $2 AND status = 'draft'`, [
        user.companyId,
        rec.account_id,
      ]);
      if (draft.rows.length) throw new BankFeedError(`Delete the draft ${draft.rows[0].rec_no} first.`, 409);
      await client.query(
        `UPDATE bank_reconciliations SET status = 'draft', finalised_at = NULL, finalised_by = NULL, updated_at = now() WHERE id = $1 AND company_id = $2`,
        [id, user.companyId],
      );
      await client.query(
        `UPDATE bank_statement_lines SET status = 'matched', reconciliation_id = NULL WHERE company_id = $1 AND reconciliation_id = $2`,
        [user.companyId, id],
      );
      const prev = await client.query(
        `SELECT closing_balance, statement_date FROM bank_reconciliations WHERE company_id = $1 AND account_id = $2 AND status = 'finalised'
          ORDER BY statement_date DESC, finalised_at DESC LIMIT 1`,
        [user.companyId, rec.account_id],
      );
      await client.query(
        `UPDATE bank_feed_accounts SET reconciled_balance = $3, reconciled_date = $4, updated_at = now() WHERE id = $1 AND company_id = $2`,
        [rec.account_id, user.companyId, prev.rows[0]?.closing_balance ?? null, prev.rows[0]?.statement_date ?? null],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  static async remove(user: BankFeedUser, id: string): Promise<void> {
    const res = await pool.query(`DELETE FROM bank_reconciliations WHERE company_id = $1 AND id::text = $2 AND status = 'draft'`, [user.companyId, id]);
    if (!res.rowCount) throw new BankFeedError("Only a draft reconciliation can be deleted.", 409);
  }
}
