// lib/services/finance/opening-balances/gl/gl-account-opening-balance.service.ts
//
// G/L account opening balances: the trial balance at go-live for accounts that are
// not covered by the customer, supplier, bank or stock opening balances.
//
//  - Saved lines are "Open" drafts; only Open lines can be changed or deleted.
//  - Lines are posted together as one general journal, so the selected lines must
//    balance (total debit = total credit in the base currency) and share a posting date.
//  - Receivable / payable control accounts and the stock account are refused: those
//    balances come from the customer, supplier and stock opening balances, which also
//    fill the sub-ledgers.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import { GLPostingService } from "@/lib/services/gl/gl-posting.service";
import type { ObStatus } from "@/lib/finance/opening-balance-rules";

import {
  amount,
  baseCurrency,
  checkPostingDate,
  exchangeRate,
  fail,
  inTransaction,
  isUuid,
  linePrefix,
  postingAccount,
  readLines,
  requireDate,
  resolveCurrency,
  round2,
  text,
} from "../opening-balance-common";

export type GLAccountOpeningBalanceRow = {
  id: string;
  posting_date: string;
  document_no: string;
  external_ref_no: string;
  gl_account_id: string;
  gl_account_no: string;
  gl_account_name: string;
  currency_code: string;
  debit: number;
  credit: number;
  exchange_rate: number;
  /** Debit − credit in the base currency. */
  amount_lcy: number;
  status: ObStatus;
  posted: boolean;
  posted_at: string | null;
  journal_id: string | null;
  general_ledger_document_no: string | null;
  created_at: string;
};

const SELECT_COLUMNS = `
  id::text AS id,
  to_char(posting_date, 'YYYY-MM-DD') AS posting_date,
  document_no,
  external_ref_no,
  gl_account_id::text AS gl_account_id,
  gl_account_no,
  gl_account_name,
  currency_code,
  debit,
  credit,
  exchange_rate,
  COALESCE(status, 'Open') AS status,
  posted_at,
  journal_id::text AS journal_id,
  general_ledger_document_no,
  created_at`;

type DbRow = Record<string, unknown>;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function mapRow(row: DbRow): GLAccountOpeningBalanceRow {
  const debit = n(row.debit);
  const credit = n(row.credit);
  const rate = n(row.exchange_rate) || 1;
  const status = (String(row.status) === "Posted" ? "Posted" : "Open") as ObStatus;
  return {
    id: String(row.id),
    posting_date: String(row.posting_date ?? ""),
    document_no: String(row.document_no ?? ""),
    external_ref_no: String(row.external_ref_no ?? ""),
    gl_account_id: String(row.gl_account_id ?? ""),
    gl_account_no: String(row.gl_account_no ?? ""),
    gl_account_name: String(row.gl_account_name ?? ""),
    currency_code: String(row.currency_code ?? ""),
    debit,
    credit,
    exchange_rate: rate,
    amount_lcy: round2((debit - credit) * rate),
    status,
    posted: status === "Posted",
    posted_at: iso(row.posted_at),
    journal_id: (row.journal_id as string | null) ?? null,
    general_ledger_document_no: (row.general_ledger_document_no as string | null) ?? null,
    created_at: iso(row.created_at) ?? "",
  };
}

type CleanLine = {
  id: string | null;
  posting_date: string;
  document_no: string | null;
  external_ref_no: string | null;
  gl_account_id: string;
  gl_account_no: string;
  gl_account_name: string;
  currency_code: string;
  debit: number;
  credit: number;
  exchange_rate: number;
};

/** Accounts whose opening balance must come from another opening balance screen. */
async function reservedAccounts(db: Pick<PoolClient, "query">, companyId: string): Promise<Map<string, string>> {
  const { rows } = await db.query<{ id: string | null; area: string }>(
    `SELECT receivable_account_id::text AS id, 'Customer Opening Balance' AS area FROM sales_posting_groups WHERE company_id = $1
     UNION
     SELECT payable_account_id::text, 'Supplier Opening Balance' FROM purchase_posting_groups WHERE company_id = $1
     UNION
     SELECT opening_balance_stock_account_id::text, 'Stock Opening Balance' FROM company_finance_setup WHERE company_id = $1`,
    [companyId],
  );
  return new Map(rows.filter((r) => r.id).map((r) => [r.id as string, r.area]));
}

export class GLAccountOpeningBalanceService {
  /* ------------------------------------------------------------ reads */

  static async list(companyId: string, status?: ObStatus) {
    const values: unknown[] = [companyId];
    let where = "WHERE company_id = $1";
    if (status) {
      values.push(status);
      where += ` AND COALESCE(status, 'Open') = $2`;
    }
    const { rows } = await pool.query(
      `SELECT ${SELECT_COLUMNS} FROM gl_account_opening_balances ${where} ORDER BY posting_date DESC, gl_account_no, created_at`,
      values,
    );
    return rows.map(mapRow);
  }

  /* ------------------------------------------------------------ writes */

  /** Saves lines: new lines are added as Open, lines with an id change an Open line. */
  static async save(companyId: string, body: unknown): Promise<GLAccountOpeningBalanceRow[]> {
    const lines = readLines(body);
    return inTransaction(async (client) => {
      const reserved = await reservedAccounts(client, companyId);
      const base = await baseCurrency(client, companyId);
      const seenAccounts = new Map<string, number>();
      const clean: CleanLine[] = [];

      for (const [i, raw] of lines.entries()) {
        const prefix = linePrefix(i, lines.length);
        const id = raw.id ? String(raw.id) : null;
        if (id && !isUuid(id)) fail(`${prefix}Opening balance not found.`, 404);

        const account = await postingAccount(client, companyId, raw.gl_account_id, `${prefix}G/L account`);
        const area = reserved.get(account.id);
        if (area) fail(`${prefix}${account.code} ${account.name} is a control account. Enter its opening balance under ${area}.`);
        if (seenAccounts.has(account.id)) fail(`${prefix}${account.code} is entered twice. Combine the amounts on one line.`);
        seenAccounts.set(account.id, i);

        const debit = amount(raw.debit, `${prefix}Debit`);
        const credit = amount(raw.credit, `${prefix}Credit`);
        if (debit > 0 && credit > 0) fail(`${prefix}Enter a debit or a credit, not both.`);
        if (debit === 0 && credit === 0) fail(`${prefix}Enter the amount.`);

        // Lines keep the currency code; an empty / base currency has rate 1.
        let currencyId = raw.currency_id;
        if (currencyId === undefined && raw.currency_code && raw.currency_code !== base?.code) {
          const c = await client.query<{ id: string }>(
            `SELECT c.id::text AS id FROM company_currencies cc JOIN currencies c ON c.id = cc.currency_id
              WHERE cc.company_id = $1 AND c.code = $2 LIMIT 1`,
            [companyId, String(raw.currency_code)],
          );
          currencyId = c.rows[0]?.id ?? "not-a-company-currency";
        }
        const currency = await resolveCurrency(client, companyId, currencyId, raw.currency_code);

        clean.push({
          id,
          posting_date: requireDate(raw.posting_date, `${prefix}Posting date`),
          document_no: text(raw.document_no, 50),
          external_ref_no: text(raw.external_ref_no, 50),
          gl_account_id: account.id,
          gl_account_no: account.code,
          gl_account_name: account.name,
          currency_code: currency.code,
          debit,
          credit,
          exchange_rate: currency.isBase ? 1 : exchangeRate(raw.exchange_rate, `${prefix}Exchange rate`),
        });
      }

      // One open line per account (posted lines can be followed by more).
      const { rows: openRows } = await client.query<{ id: string; gl_account_id: string }>(
        `SELECT id::text AS id, gl_account_id::text AS gl_account_id
           FROM gl_account_opening_balances
          WHERE company_id = $1 AND COALESCE(status, 'Open') = 'Open' AND gl_account_id::text = ANY($2::text[])`,
        [companyId, clean.map((l) => l.gl_account_id)],
      );
      for (const line of clean) {
        const other = openRows.find((r) => r.gl_account_id === line.gl_account_id && r.id !== line.id);
        if (other) fail(`${line.gl_account_no} ${line.gl_account_name} already has an open opening balance line. Edit that line instead.`, 409);
      }

      const ids: string[] = [];
      for (const line of clean) {
        const values = [
          line.posting_date,
          line.document_no,
          line.external_ref_no,
          line.gl_account_id,
          line.gl_account_no,
          line.gl_account_name,
          line.currency_code,
          line.debit,
          line.credit,
          line.exchange_rate,
        ];
        if (line.id) {
          const existing = await client.query(
            `SELECT COALESCE(status, 'Open') AS status FROM gl_account_opening_balances WHERE id::text = $1 AND company_id = $2 FOR UPDATE`,
            [line.id, companyId],
          );
          if (!existing.rows.length) fail("Opening balance not found.", 404);
          if (existing.rows[0].status !== "Open") fail("A posted opening balance can't be changed.", 409);
          await client.query(
            `UPDATE gl_account_opening_balances SET
               posting_date = $1, document_no = $2, external_ref_no = $3, gl_account_id = $4, gl_account_no = $5,
               gl_account_name = $6, currency_code = $7, debit = $8, credit = $9, exchange_rate = $10, updated_at = NOW()
             WHERE id::text = $11 AND company_id = $12`,
            [...values, line.id, companyId],
          );
          ids.push(line.id);
        } else {
          const { rows } = await client.query(
            `INSERT INTO gl_account_opening_balances (
               posting_date, document_no, external_ref_no, gl_account_id, gl_account_no, gl_account_name,
               currency_code, debit, credit, exchange_rate, company_id, status
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Open')
             RETURNING id::text AS id`,
            [...values, companyId],
          );
          ids.push(rows[0].id);
        }
      }

      const { rows } = await client.query(
        `SELECT ${SELECT_COLUMNS} FROM gl_account_opening_balances WHERE company_id = $1 AND id::text = ANY($2::text[])`,
        [companyId, ids],
      );
      return rows.map(mapRow);
    });
  }

  static async delete(companyId: string, id: string): Promise<void> {
    if (!isUuid(id)) fail("Opening balance not found.", 404);
    const result = await pool.query(
      `DELETE FROM gl_account_opening_balances WHERE id::text = $1 AND company_id = $2 AND COALESCE(status, 'Open') = 'Open' RETURNING id`,
      [id, companyId],
    );
    if (result.rowCount) return;
    const exists = await pool.query(`SELECT 1 FROM gl_account_opening_balances WHERE id::text = $1 AND company_id = $2`, [id, companyId]);
    if (!exists.rowCount) fail("Opening balance not found.", 404);
    fail("A posted opening balance can't be deleted.", 409);
  }

  /* ------------------------------------------------------------ posting */

  /** Posts the lines together as one balanced general journal. */
  static async post(companyId: string, ids: string[], userId: string | null = null) {
    return inTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT ${SELECT_COLUMNS} FROM gl_account_opening_balances
          WHERE company_id = $1 AND id::text = ANY($2::text[])
          ORDER BY gl_account_no
          FOR UPDATE`,
        [companyId, ids],
      );
      if (rows.length !== ids.length) fail("One or more opening balances were not found.", 404);
      const lines = rows.map(mapRow);

      const posted = lines.find((l) => l.status !== "Open");
      if (posted) fail(`The opening balance of ${posted.gl_account_no} is already posted.`, 409);

      const dates = new Set(lines.map((l) => l.posting_date));
      if (dates.size > 1) fail("The lines posted together must have the same posting date.");
      const postingDate = lines[0].posting_date;
      await checkPostingDate(companyId, postingDate);

      const reserved = await reservedAccounts(client, companyId);
      for (const line of lines) {
        await postingAccount(client, companyId, line.gl_account_id, `G/L account ${line.gl_account_no}`);
        const area = reserved.get(line.gl_account_id);
        if (area) fail(`${line.gl_account_no} is a control account. Enter its opening balance under ${area}.`);
      }

      const debitLcy = round2(lines.reduce((s, l) => s + round2(l.debit * l.exchange_rate), 0));
      const creditLcy = round2(lines.reduce((s, l) => s + round2(l.credit * l.exchange_rate), 0));
      if (Math.abs(debitLcy - creditLcy) >= 0.005) {
        fail(
          `The lines don't balance: debit ${debitLcy.toFixed(2)}, credit ${creditLcy.toFixed(2)} (difference ${Math.abs(debitLcy - creditLcy).toFixed(2)}).`,
        );
      }

      // One currency and rate for all lines → post in that currency; otherwise in the base currency.
      const single = lines.every((l) => l.currency_code === lines[0].currency_code && l.exchange_rate === lines[0].exchange_rate);
      const base = await baseCurrency(client, companyId);
      let currencyId: string | null = null;
      if (single && lines[0].currency_code && lines[0].currency_code !== base?.code) {
        const c = await client.query<{ id: string }>(
          `SELECT c.id::text AS id FROM company_currencies cc JOIN currencies c ON c.id = cc.currency_id
            WHERE cc.company_id = $1 AND c.code = $2 LIMIT 1`,
          [companyId, lines[0].currency_code],
        );
        currencyId = c.rows[0]?.id ?? null;
      }
      const inLineCurrency = single && (currencyId !== null || lines[0].exchange_rate === 1);

      const journal = await GLPostingService.postJournal(client, {
        company_id: companyId,
        entry_date: postingDate,
        source: "GENERAL",
        journal_type: "Opening Balance",
        reference: lines.find((l) => l.document_no)?.document_no || "G/L Opening Balance",
        description: "G/L account opening balances",
        currency_id: inLineCurrency ? currencyId : null,
        exchange_rate: inLineCurrency ? lines[0].exchange_rate : 1,
        created_by: userId,
        lines: lines.map((l) => ({
          account_id: l.gl_account_id,
          description: `Opening balance - ${l.gl_account_name}`,
          debit: inLineCurrency ? l.debit : round2(l.debit * l.exchange_rate),
          credit: inLineCurrency ? l.credit : round2(l.credit * l.exchange_rate),
        })),
      });

      await client.query(
        `UPDATE gl_account_opening_balances SET
           status = 'Posted', posted_at = NOW(), posted_by = $1, journal_id = $2,
           general_ledger_document_no = $3, updated_at = NOW()
         WHERE company_id = $4 AND id::text = ANY($5::text[])`,
        [userId, journal.id, journal.entry_no, companyId, ids],
      );

      return { posted: lines.length, documents: [journal.entry_no], journalId: journal.id };
    });
  }
}
