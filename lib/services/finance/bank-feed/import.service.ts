// lib/services/finance/bank-feed/import.service.ts
//
// Statement imports: a CSV or Excel file is read with the account's import template (or the
// columns guessed from its header row), shown as a preview, then saved as bank lines.
// The same file can't be imported twice for an account, and a transaction that is already
// in an earlier (overlapping) file is skipped.

import { pool } from "@/lib/db";
import { StatementParseError, hashFile, parseStatement, readRows } from "@/lib/finance/bank-feed/statement-parser";
import type { TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";
import type { ImportPage, ImportPreview, ImportTemplate, StatementImport } from "@/types/finance/bank-feed";

import {
  BankFeedError,
  type BankFeedUser,
  type ColumnSql,
  columnWhere,
  ensureCompanyBankFeed,
  limitOffset,
  loadAccount,
  nextNumber,
  num,
  numOrNull,
} from "./bank-feed-common";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const IMPORT_COLUMNS = [
  "import_no",
  "account_name",
  "file_name",
  "statement_from",
  "statement_to",
  "line_count",
  "duplicate_count",
  "matched_count",
  "total_in",
  "total_out",
  "closing_balance",
  "created_at",
  "created_by_name",
  "actions",
] as const;

const COLUMN_SQL: ColumnSql = {
  import_no: { sql: "i.import_no", kind: "text" },
  account_name: { sql: "a.name", kind: "text" },
  file_name: { sql: "i.file_name", kind: "text" },
  statement_from: { sql: "i.statement_from", kind: "date" },
  statement_to: { sql: "i.statement_to", kind: "date" },
  line_count: { sql: "i.line_count", kind: "number" },
  duplicate_count: { sql: "i.duplicate_count", kind: "number" },
  matched_count: { sql: "COALESCE(mc.matched, 0)", kind: "number" },
  total_in: { sql: "i.total_in", kind: "number" },
  total_out: { sql: "i.total_out", kind: "number" },
  closing_balance: { sql: "i.closing_balance", kind: "number" },
  created_at: { sql: "i.created_at::date", kind: "date" },
  created_by_name: { sql: "u.name", kind: "text" },
  actions: { sql: "i.created_at", kind: "date" },
};

const IMPORT_SELECT = `
  SELECT i.*, a.name AS account_name, a.currency,
         to_char(i.statement_from, 'YYYY-MM-DD') AS from_day, to_char(i.statement_to, 'YYYY-MM-DD') AS to_day,
         u.name AS created_by_name, COALESCE(mc.matched, 0) AS matched_count
    FROM bank_statement_imports i
    JOIN bank_feed_account_details a ON a.id = i.account_id AND a.company_id = i.company_id
    LEFT JOIN users u ON u.id = i.created_by
    LEFT JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE l.status IN ('matched', 'reconciled'))::int AS matched
        FROM bank_statement_lines l WHERE l.import_id = i.id AND l.company_id = i.company_id
    ) mc ON true`;

const toImport = (r: Record<string, unknown>): StatementImport => ({
  id: String(r.id),
  import_no: String(r.import_no),
  account_id: String(r.account_id),
  account_name: String(r.account_name ?? ""),
  currency: String(r.currency ?? "GBP"),
  source: String(r.source ?? "upload"),
  file_name: String(r.file_name ?? ""),
  file_size: numOrNull(r.file_size),
  statement_from: (r.from_day as string) ?? null,
  statement_to: (r.to_day as string) ?? null,
  opening_balance: numOrNull(r.opening_balance),
  closing_balance: numOrNull(r.closing_balance),
  line_count: num(r.line_count),
  duplicate_count: num(r.duplicate_count),
  skipped_count: num(r.skipped_count),
  total_in: num(r.total_in),
  total_out: num(r.total_out),
  matched_count: num(r.matched_count),
  warnings: (r.warnings as string[]) ?? [],
  notes: (r.notes as string) ?? null,
  created_at: r.created_at ? new Date(r.created_at as string).toISOString() : "",
  created_by_name: (r.created_by_name as string) ?? null,
});

type Upload = { buffer: Buffer; fileName: string };

function parse(upload: Upload, template: ImportTemplate | null) {
  if (upload.buffer.length > MAX_FILE_BYTES) throw new BankFeedError("The file is larger than 10 MB.");
  if (!upload.buffer.length) throw new BankFeedError("The file is empty.");
  try {
    return parseStatement(upload.buffer, upload.fileName, template);
  } catch (err) {
    if (err instanceof StatementParseError) throw new BankFeedError(err.message);
    throw err;
  }
}

async function existingKeys(companyId: string, accountId: string, keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const { rows } = await pool.query<{ dedupe_key: string }>(
    `SELECT dedupe_key FROM bank_statement_lines WHERE company_id = $1 AND account_id = $2 AND dedupe_key = ANY($3::text[])`,
    [companyId, accountId, keys],
  );
  return new Set(rows.map((r) => r.dedupe_key));
}

export class BankFeedImportService {
  static async list(user: BankFeedUser, q: TableQueryInput): Promise<ImportPage> {
    await ensureCompanyBankFeed(user.companyId);
    const params: unknown[] = [user.companyId];
    const where = ["i.company_id = $1"];
    if (q.account_id) {
      params.push(q.account_id);
      where.push(`i.account_id = $${params.length}`);
    }
    if (q.search) {
      params.push(`%${q.search}%`);
      where.push(`(i.import_no ILIKE $${params.length} OR i.file_name ILIKE $${params.length} OR a.name ILIKE $${params.length})`);
    }
    columnWhere(COLUMN_SQL, q.columns, params, where);
    const filter = `WHERE ${where.join(" AND ")}`;
    const sort = COLUMN_SQL[q.sort]?.sql ?? "i.created_at";
    const [rows, count] = await Promise.all([
      pool.query(`${IMPORT_SELECT} ${filter} ORDER BY ${sort} ${q.dir === "asc" ? "ASC" : "DESC"} NULLS LAST, i.created_at DESC ${limitOffset(q)}`, params),
      pool.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM bank_statement_imports i JOIN bank_feed_account_details a ON a.id = i.account_id
           LEFT JOIN users u ON u.id = i.created_by
           LEFT JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE l.status IN ('matched', 'reconciled'))::int AS matched
                                FROM bank_statement_lines l WHERE l.import_id = i.id) mc ON true
          ${filter}`,
        params,
      ),
    ]);
    return { rows: rows.rows.map(toImport), total: count.rows[0]?.total ?? 0 };
  }

  static async recent(user: BankFeedUser, limit = 6): Promise<StatementImport[]> {
    const { rows } = await pool.query(`${IMPORT_SELECT} WHERE i.company_id = $1 ORDER BY i.created_at DESC LIMIT ${limit}`, [user.companyId]);
    return rows.map(toImport);
  }

  static async get(user: BankFeedUser, id: string): Promise<StatementImport> {
    const { rows } = await pool.query(`${IMPORT_SELECT} WHERE i.company_id = $1 AND i.id::text = $2`, [user.companyId, id]);
    if (!rows.length) throw new BankFeedError("Statement import not found.", 404);
    return toImport(rows[0]);
  }

  /** Reads the file (nothing is saved) and marks the lines that are already imported. */
  static async preview(user: BankFeedUser, accountId: string, upload: Upload, template: ImportTemplate | null): Promise<ImportPreview> {
    await ensureCompanyBankFeed(user.companyId);
    const account = await loadAccount(pool, user.companyId, accountId);
    const useTemplate = template ?? (account.import_template as ImportTemplate | null) ?? null;
    const fileHash = hashFile(upload.buffer);
    const prior = await pool.query(
      `SELECT import_no, created_at FROM bank_statement_imports WHERE company_id = $1 AND account_id = $2 AND file_hash = $3`,
      [user.companyId, accountId, fileHash],
    );
    let raw: unknown[][] = [];
    try {
      raw = readRows(upload.buffer, upload.fileName, useTemplate?.sheet ?? null).slice(0, 15);
    } catch (err) {
      if (err instanceof StatementParseError) throw new BankFeedError(err.message);
      throw err;
    }
    const sample_rows = raw.map((r) => (r ?? []).map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c === null ? "" : String(c))));
    const result = parse(upload, useTemplate);
    const dup = await existingKeys(user.companyId, accountId, result.lines.map((l) => l.dedupe_key));
    const lines = result.lines.map((l) => ({
      row: l.row,
      txn_date: l.txn_date,
      amount: l.amount,
      description: l.description,
      reference: l.reference,
      counterparty: l.counterparty,
      balance: l.balance,
      duplicate: dup.has(l.dedupe_key),
    }));
    const duplicates = lines.filter((l) => l.duplicate).length;
    return {
      file_name: upload.fileName,
      file_hash: fileHash,
      already_imported: prior.rows[0] ? { import_no: prior.rows[0].import_no, created_at: new Date(prior.rows[0].created_at).toISOString() } : null,
      template: result.template,
      guessed: result.guessed,
      headers: result.headers,
      sample_rows,
      lines: lines.slice(0, 500),
      line_count: lines.length,
      new_count: lines.length - duplicates,
      duplicate_count: duplicates,
      skipped: result.skipped,
      skipped_count: result.skippedCount,
      from: result.from,
      to: result.to,
      opening_balance: result.opening_balance,
      closing_balance: result.closing_balance,
      total_in: result.total_in,
      total_out: result.total_out,
      warnings: result.warnings,
    };
  }

  /** Saves the new lines of the file. The template used can be kept as the account's template. */
  static async commit(
    user: BankFeedUser,
    accountId: string,
    upload: Upload,
    template: ImportTemplate | null,
    options: { saveTemplate: boolean; notes: string | null },
  ): Promise<string> {
    await ensureCompanyBankFeed(user.companyId);
    const account = await loadAccount(pool, user.companyId, accountId);
    if (!account.is_active) throw new BankFeedError("The account is inactive: make it active to import statements.");
    const useTemplate = template ?? (account.import_template as ImportTemplate | null) ?? null;
    const result = parse(upload, useTemplate);
    const fileHash = hashFile(upload.buffer);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // One import at a time per account (lines and the account's statement balance)
      await client.query(`SELECT id FROM bank_feed_accounts WHERE id = $1 AND company_id = $2 FOR UPDATE`, [accountId, user.companyId]);
      const prior = await client.query(
        `SELECT import_no FROM bank_statement_imports WHERE company_id = $1 AND account_id = $2 AND file_hash = $3`,
        [user.companyId, accountId, fileHash],
      );
      if (prior.rows.length) throw new BankFeedError(`This file was already imported as ${prior.rows[0].import_no}.`, 409);

      const importNo = await nextNumber(client, user.companyId, "bank_feed");
      const ins = await client.query<{ id: string }>(
        `INSERT INTO bank_statement_imports (company_id, account_id, import_no, source, file_name, file_hash, file_size, statement_from, statement_to,
                                             opening_balance, closing_balance, skipped_count, warnings, notes, created_by)
         VALUES ($1, $2, $3, 'upload', $4, $5, $6, $7, $8, $9, $10, $11, $12::text[], $13, $14)
         RETURNING id`,
        [
          user.companyId,
          accountId,
          importNo,
          upload.fileName.slice(0, 250),
          fileHash,
          upload.buffer.length,
          result.from,
          result.to,
          result.opening_balance,
          result.closing_balance,
          result.skippedCount,
          result.warnings.filter((w) => !w.startsWith("The columns were recognised")),
          options.notes,
          user.userId,
        ],
      );
      const importId = ins.rows[0].id;

      let inserted = 0;
      let totalIn = 0;
      let totalOut = 0;
      const chunk = 200;
      for (let s = 0; s < result.lines.length; s += chunk) {
        const part = result.lines.slice(s, s + chunk);
        const params: unknown[] = [user.companyId, accountId, importId];
        const values = part.map((l, i) => {
          params.push(s + i + 1, l.txn_date, l.amount, l.description, l.reference, l.counterparty, l.bank_txn_id, l.balance, l.dedupe_key);
          const b = params.length - 9;
          return `($1, $2, $3, $${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9})`;
        });
        const res = await client.query<{ amount: string }>(
          `INSERT INTO bank_statement_lines (company_id, account_id, import_id, line_no, txn_date, amount, description, reference, counterparty,
                                             bank_txn_id, balance, dedupe_key)
           VALUES ${values.join(", ")}
           ON CONFLICT (company_id, account_id, dedupe_key) DO NOTHING
           RETURNING amount`,
          params,
        );
        inserted += res.rowCount ?? 0;
        for (const r of res.rows) {
          const a = num(r.amount);
          if (a > 0) totalIn += a;
          else totalOut -= a;
        }
      }
      if (!inserted) throw new BankFeedError("Every transaction in this file is already imported: nothing to add.", 409);

      await client.query(
        `UPDATE bank_statement_imports SET line_count = $3, duplicate_count = $4, total_in = $5, total_out = $6 WHERE id = $1 AND company_id = $2`,
        [importId, user.companyId, inserted, result.lines.length - inserted, Math.round(totalIn * 100) / 100, Math.round(totalOut * 100) / 100],
      );
      // The account's latest statement balance (only from a statement that is not older than the current one)
      await client.query(
        `UPDATE bank_feed_accounts
            SET last_import_at = now(), updated_at = now(),
                statement_balance = CASE WHEN $3::numeric IS NOT NULL AND (statement_date IS NULL OR $4::date >= statement_date) THEN $3 ELSE statement_balance END,
                statement_date = CASE WHEN $3::numeric IS NOT NULL AND (statement_date IS NULL OR $4::date >= statement_date) THEN $4::date ELSE statement_date END,
                import_template = CASE WHEN $5 THEN $6::jsonb ELSE import_template END
          WHERE id = $1 AND company_id = $2`,
        [accountId, user.companyId, result.closing_balance, result.to, options.saveTemplate || !account.import_template, JSON.stringify(result.template)],
      );
      await client.query("COMMIT");
      return importId;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /** Only while none of its lines are matched, waiting for approval or reconciled. */
  static async remove(user: BankFeedUser, id: string): Promise<void> {
    const imp = await BankFeedImportService.get(user, id);
    const busy = await pool.query(
      `SELECT COUNT(*)::int AS n FROM bank_statement_lines WHERE company_id = $1 AND import_id = $2 AND status IN ('matched', 'proposed', 'reconciled')`,
      [user.companyId, id],
    );
    if (busy.rows[0]?.n > 0) {
      throw new BankFeedError(`${busy.rows[0].n} line(s) of ${imp.import_no} are matched, waiting for approval or reconciled: undo those first.`, 409);
    }
    await pool.query(`DELETE FROM bank_statement_imports WHERE id = $1 AND company_id = $2`, [id, user.companyId]);
  }
}
