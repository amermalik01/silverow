// lib/services/finance/bank-feed/line.service.ts
//
// Bank lines: the transactions of the imported statements, matched one-to-one or one-to-many
// to the G/L entries already posted on the account's G/L account (receipts, payments,
// journals…), ignored with a reason, or turned into a new entry (entry.service).

import { pool } from "@/lib/db";
import type { TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";
import type { Candidate, LineDetail, LinePage, StatementLine } from "@/types/finance/bank-feed";

import {
  BankFeedError,
  type BankFeedUser,
  type ColumnSql,
  GL_ENTRY_SELECT,
  columnWhere,
  ensureCompanyBankFeed,
  getSettings,
  limitOffset,
  mapGlEntry,
  num,
  numOrNull,
  round2,
} from "./bank-feed-common";
import { BankFeedEntryService } from "./entry.service";

export const LINE_COLUMNS = [
  "txn_date",
  "account_name",
  "description",
  "reference",
  "counterparty",
  "money_in",
  "money_out",
  "balance",
  "status",
  "import_no",
  "actions",
] as const;

const COLUMN_SQL: ColumnSql = {
  txn_date: { sql: "l.txn_date", kind: "date" },
  account_name: { sql: "a.name", kind: "text" },
  description: { sql: "l.description", kind: "text" },
  reference: { sql: "l.reference", kind: "text" },
  counterparty: { sql: "l.counterparty", kind: "text" },
  money_in: { sql: "CASE WHEN l.amount > 0 THEN l.amount END", kind: "number" },
  money_out: { sql: "CASE WHEN l.amount < 0 THEN -l.amount END", kind: "number" },
  balance: { sql: "l.balance", kind: "number" },
  status: { sql: "l.status", kind: "select" },
  import_no: { sql: "i.import_no", kind: "text" },
  actions: { sql: "l.txn_date", kind: "date" },
};

const LINE_FROM = `
    FROM bank_statement_lines l
    JOIN bank_feed_account_details a ON a.id = l.account_id AND a.company_id = l.company_id
    JOIN bank_statement_imports i ON i.id = l.import_id AND i.company_id = l.company_id`;

const LINE_SELECT = `
  SELECT l.*, to_char(l.txn_date, 'YYYY-MM-DD') AS txn_day, a.name AS account_name, a.currency, i.import_no,
         r.rec_no, COALESCE(mt.total, 0) AS matched_total, COALESCE(mt.n, 0) AS match_count
    ${LINE_FROM}
    LEFT JOIN bank_reconciliations r ON r.id = l.reconciliation_id AND r.company_id = l.company_id
    LEFT JOIN LATERAL (SELECT SUM(m.amount) AS total, COUNT(*)::int AS n FROM bank_feed_matches m WHERE m.line_id = l.id) mt ON true`;

export const toLine = (r: Record<string, unknown>): StatementLine => ({
  id: String(r.id),
  account_id: String(r.account_id),
  account_name: String(r.account_name ?? ""),
  currency: String(r.currency ?? "GBP"),
  import_id: String(r.import_id),
  import_no: String(r.import_no ?? ""),
  line_no: num(r.line_no),
  txn_date: String(r.txn_day ?? ""),
  amount: num(r.amount),
  description: String(r.description ?? ""),
  reference: (r.reference as string) ?? null,
  counterparty: (r.counterparty as string) ?? null,
  bank_txn_id: (r.bank_txn_id as string) ?? null,
  balance: numOrNull(r.balance),
  status: r.status as StatementLine["status"],
  ignore_reason: (r.ignore_reason as string) ?? null,
  matched_total: num(r.matched_total),
  match_count: num(r.match_count),
  reconciliation_id: (r.reconciliation_id as string) ?? null,
  rec_no: (r.rec_no as string) ?? null,
});

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3),
  );

/** Higher = better: amount, then the date gap, then a shared reference / name. */
function score(lineAmount: number, lineDate: string, text: string, e: ReturnType<typeof mapGlEntry>, tolerance: number) {
  const gap = Math.abs((Date.parse(e.posting_date) - Date.parse(lineDate)) / 86_400_000);
  const exact = Math.abs(e.amount - lineAmount) <= tolerance + 0.0001;
  let s = exact ? 60 : 0;
  s += Math.max(0, 25 - gap * 3);
  const lineWords = words(text);
  const entryText = [e.document_no, e.reference, e.description, e.party_name].filter(Boolean).join(" ");
  const shared = [...words(entryText)].filter((w) => lineWords.has(w)).length;
  s += Math.min(15, shared * 5);
  return { score: Math.round(s), date_gap: Math.round(gap), exact };
}

export class BankFeedLineService {
  static async list(user: BankFeedUser, q: TableQueryInput): Promise<LinePage> {
    await ensureCompanyBankFeed(user.companyId);
    const params: unknown[] = [user.companyId];
    const where = ["l.company_id = $1"];
    const add = (sql: (n: number) => string, v: unknown) => {
      params.push(v);
      where.push(sql(params.length));
    };
    if (q.account_id) add((n) => `l.account_id = $${n}`, q.account_id);
    if (q.import_id) add((n) => `l.import_id = $${n}`, q.import_id);
    if (q.status === "open") where.push(`l.status IN ('unmatched', 'proposed')`);
    else if (q.status) add((n) => `l.status = $${n}`, q.status);
    if (q.search) {
      add(
        (n) => `(l.description ILIKE $${n} OR l.reference ILIKE $${n} OR l.counterparty ILIKE $${n} OR l.amount::text = replace($${n}, '%', ''))`,
        `%${q.search}%`,
      );
    }
    columnWhere(COLUMN_SQL, q.columns, params, where);
    const filter = `WHERE ${where.join(" AND ")}`;
    const sort = COLUMN_SQL[q.sort]?.sql ?? "l.txn_date";
    const dir = q.dir === "asc" ? "ASC" : "DESC";
    const [rows, count] = await Promise.all([
      pool.query(`${LINE_SELECT} ${filter} ORDER BY ${sort} ${dir} NULLS LAST, l.txn_date ${dir}, l.line_no ${dir} ${limitOffset(q)}`, params),
      pool.query<{ total: number }>(`SELECT COUNT(*)::int AS total ${LINE_FROM} ${filter}`, params),
    ]);
    return { rows: rows.rows.map(toLine), total: count.rows[0]?.total ?? 0 };
  }

  static async getLine(user: BankFeedUser, id: string): Promise<StatementLine & { gl_account_id: string }> {
    const { rows } = await pool.query(`${LINE_SELECT.replace("SELECT l.*,", "SELECT l.*, a.gl_account_id,")} WHERE l.company_id = $1 AND l.id::text = $2`, [
      user.companyId,
      id,
    ]);
    if (!rows.length) throw new BankFeedError("Bank line not found.", 404);
    return { ...toLine(rows[0]), gl_account_id: String(rows[0].gl_account_id) };
  }

  /** The line with its matches, suggested G/L entries and proposed entries. */
  static async detail(user: BankFeedUser, id: string, opts: { search?: string; canPost: boolean }): Promise<LineDetail> {
    const line = await BankFeedLineService.getLine(user, id);
    const matches = await pool.query(
      `${GL_ENTRY_SELECT} AND m.line_id = $3 ORDER BY g.posting_date, g.id`,
      [user.companyId, line.gl_account_id, line.id],
    );
    const matchTypes = await pool.query<{ gl_entry_id: string; match_type: string }>(
      `SELECT gl_entry_id, match_type FROM bank_feed_matches WHERE company_id = $1 AND line_id = $2`,
      [user.companyId, line.id],
    );
    const typeOf = new Map(matchTypes.rows.map((r) => [r.gl_entry_id, r.match_type]));
    const candidates = line.status === "unmatched" ? await BankFeedLineService.candidates(user, line, opts.search) : [];
    const entries = await BankFeedEntryService.forLine(user, line.id);
    const settings = await getSettings(pool, user.companyId);
    const { gl_account_id, ...plain } = line;
    return {
      line: plain,
      matches: matches.rows.map((r) => ({ ...mapGlEntry(r), match_type: typeOf.get(String(r.id)) ?? "manual" })),
      candidates,
      entries,
      bank_gl_account_id: gl_account_id,
      can_post: opts.canPost,
      user_id: user.userId,
      is_admin: user.isAdmin,
      match_date_window: settings.match_date_window,
      amount_tolerance: settings.amount_tolerance,
      suspense_account: settings.suspense_account_id ? { id: settings.suspense_account_id, label: settings.suspense_account_label ?? "" } : null,
    };
  }

  /**
   * Open G/L entries of the account in the same direction: near the line's date (the match
   * window, doubled, so one-to-many picks have room), or found by text / amount.
   */
  static async candidates(user: BankFeedUser, line: StatementLine & { gl_account_id: string }, search?: string): Promise<Candidate[]> {
    const settings = await getSettings(pool, user.companyId);
    const params: unknown[] = [user.companyId, line.gl_account_id, line.amount > 0 ? 1 : -1];
    let extra: string;
    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      const n = params.length;
      extra = `AND (COALESCE(g.document_no, '') ILIKE $${n} OR COALESCE(g.reference, '') ILIKE $${n} OR COALESCE(g.description, '') ILIKE $${n}
                    OR COALESCE(p.name, '') ILIKE $${n} OR ABS(COALESCE(g.debit, 0) - COALESCE(g.credit, 0))::text LIKE replace($${n}, '%', '') || '%')`;
    } else {
      params.push(line.txn_date, Math.max(settings.match_date_window, 1) * 2);
      extra = `AND g.posting_date BETWEEN $${params.length - 1}::date - $${params.length}::int AND $${params.length - 1}::date + $${params.length}::int`;
    }
    const { rows } = await pool.query(
      `${GL_ENTRY_SELECT}
         AND m.line_id IS NULL AND ri.reconciliation_id IS NULL
         AND SIGN(COALESCE(g.debit, 0) - COALESCE(g.credit, 0)) = $3
         ${extra}
       ORDER BY g.posting_date DESC
       LIMIT 300`,
      params,
    );
    const text = [line.description, line.reference, line.counterparty].filter(Boolean).join(" ");
    return rows
      .map((r) => {
        const e = mapGlEntry(r);
        return { ...e, ...score(line.amount, line.txn_date, text, e, settings.amount_tolerance) };
      })
      .filter((c) => search || c.exact || c.date_gap <= Math.max(settings.match_date_window, 1) * 2)
      .sort((a, b) => b.score - a.score || a.date_gap - b.date_gap)
      .slice(0, 60);
  }

  /** Matches the line to one or more G/L entries whose total is the line's amount. */
  static async match(user: BankFeedUser, id: string, glEntryIds: string[]): Promise<void> {
    const settings = await getSettings(pool, user.companyId);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows: lr } = await client.query(
        `SELECT l.id, l.amount, l.status, a.gl_account_id FROM bank_statement_lines l
           JOIN bank_feed_account_details a ON a.id = l.account_id AND a.company_id = l.company_id
          WHERE l.company_id = $1 AND l.id::text = $2 FOR UPDATE OF l`,
        [user.companyId, id],
      );
      const line = lr[0];
      if (!line) throw new BankFeedError("Bank line not found.", 404);
      if (line.status !== "unmatched") throw new BankFeedError(`The line is ${line.status}: only unmatched lines can be matched.`, 409);
      if (!line.gl_account_id) throw new BankFeedError("The bank account has no G/L account: set it in Setup › Company › Bank Accounts.", 409);

      const ids = [...new Set(glEntryIds)];
      const { rows } = await client.query(
        `${GL_ENTRY_SELECT} AND g.id::text = ANY($3::text[])`,
        [user.companyId, line.gl_account_id, ids],
      );
      if (rows.length !== ids.length) throw new BankFeedError("A chosen ledger entry is not on this bank account's G/L account.");
      const entries = rows.map(mapGlEntry);
      if (entries.some((e) => e.matched_line_id)) throw new BankFeedError("A chosen ledger entry is already matched to another bank line.", 409);
      if (entries.some((e) => e.reconciliation_id)) throw new BankFeedError("A chosen ledger entry is already reconciled.", 409);
      const total = round2(entries.reduce((s, e) => s + e.amount, 0));
      if (Math.abs(total - num(line.amount)) > settings.amount_tolerance + 0.0001) {
        throw new BankFeedError(`The chosen entries total ${total.toFixed(2)}, the bank line is ${num(line.amount).toFixed(2)}.`);
      }
      for (const e of entries) {
        await client.query(
          `INSERT INTO bank_feed_matches (company_id, line_id, gl_entry_id, amount, match_type, created_by) VALUES ($1, $2, $3, $4, 'manual', $5)`,
          [user.companyId, line.id, e.id, e.amount, user.userId],
        );
      }
      await client.query(
        `UPDATE bank_statement_lines SET status = 'matched', matched_at = now(), matched_by = $3 WHERE id = $1 AND company_id = $2`,
        [line.id, user.companyId, user.userId],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      if ((err as { code?: string }).code === "23505") throw new BankFeedError("A chosen ledger entry was just matched to another bank line.", 409);
      throw err;
    } finally {
      client.release();
    }
  }

  /** Takes the match off (not once the line is reconciled). Ticks of a draft reconciliation go too. */
  static async unmatch(user: BankFeedUser, id: string): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(`SELECT id, status FROM bank_statement_lines WHERE company_id = $1 AND id::text = $2 FOR UPDATE`, [
        user.companyId,
        id,
      ]);
      if (!rows[0]) throw new BankFeedError("Bank line not found.", 404);
      if (rows[0].status === "reconciled") throw new BankFeedError("The line is reconciled: undo the reconciliation first.", 409);
      if (rows[0].status !== "matched") throw new BankFeedError("The line is not matched.", 409);
      await client.query(
        `DELETE FROM bank_reconciliation_items ri USING bank_feed_matches m, bank_reconciliations r
          WHERE ri.company_id = $1 AND m.company_id = $1 AND m.line_id = $2 AND ri.gl_entry_id = m.gl_entry_id
            AND r.id = ri.reconciliation_id AND r.status = 'draft'`,
        [user.companyId, rows[0].id],
      );
      await client.query(`DELETE FROM bank_feed_matches WHERE company_id = $1 AND line_id = $2`, [user.companyId, rows[0].id]);
      await client.query(
        `UPDATE bank_statement_lines SET status = 'unmatched', matched_at = NULL, matched_by = NULL WHERE id = $1 AND company_id = $2`,
        [rows[0].id, user.companyId],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  static async ignore(user: BankFeedUser, id: string, reason: string): Promise<void> {
    const res = await pool.query(
      `UPDATE bank_statement_lines SET status = 'ignored', ignore_reason = $3, matched_at = now(), matched_by = $4
        WHERE company_id = $1 AND id::text = $2 AND status = 'unmatched'`,
      [user.companyId, id, reason, user.userId],
    );
    if (!res.rowCount) throw new BankFeedError("Only unmatched lines can be ignored.", 409);
  }

  static async restore(user: BankFeedUser, id: string): Promise<void> {
    const res = await pool.query(
      `UPDATE bank_statement_lines SET status = 'unmatched', ignore_reason = NULL, matched_at = NULL, matched_by = NULL
        WHERE company_id = $1 AND id::text = $2 AND status = 'ignored'`,
      [user.companyId, id],
    );
    if (!res.rowCount) throw new BankFeedError("The line is not ignored.", 409);
  }
}
