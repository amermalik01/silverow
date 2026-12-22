// lib/services/finance/opening-balances/bank/bank-opening-balance.service.ts
//
// Bank opening balances: the balance of a bank G/L account at go-live, recorded per
// customer / supplier payment or refund still sitting in the bank.
//
//  - Saved lines are "Open" drafts; only Open lines can be changed or deleted.
//  - Posting debits (money in) or credits (money out / overdraft) the bank G/L account
//    against the Opening Balance Equity account, as a posted general journal.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import { GLPostingService } from "@/lib/services/gl/gl-posting.service";
import { BANK_DOC_TYPES, type ObStatus } from "@/lib/finance/opening-balance-rules";

import {
  amount,
  checkPostingDate,
  exchangeRate,
  fail,
  inTransaction,
  isUuid,
  linePrefix,
  openingEquityAccount,
  partyInRole,
  postingAccount,
  readLines,
  requireDate,
  resolveCurrency,
  round2,
  text,
} from "../opening-balance-common";
import type { BankOpeningBalanceQuery, BankOpeningBalanceRow } from "./bank-opening-balance.types";

const SELECT_COLUMNS = `
  b.id::text AS id,
  b.company_id::text AS company_id,
  b.bank_account_id::text AS bank_account_id,
  b.bank_gl_account_id::text AS bank_gl_account_id,
  coa.code AS bank_gl_code,
  coa.name AS bank_gl_name,
  b.party_type,
  b.party_id::text AS party_id,
  b.party_code,
  b.party_name,
  to_char(b.posting_date, 'YYYY-MM-DD') AS posting_date,
  b.doc_type,
  b.doc_no,
  b.external_ref_no,
  b.description,
  b.currency_id::text AS currency_id,
  b.currency_code,
  b.debit,
  b.credit,
  b.exchange_rate,
  COALESCE(b.status, 'Open') AS status,
  b.posted_at,
  b.general_ledger_document_no,
  b.created_at,
  b.updated_at`;

const FROM = `FROM bank_opening_balances b LEFT JOIN chart_of_accounts coa ON coa.id = b.bank_gl_account_id`;

type DbRow = Record<string, unknown>;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function mapRow(row: DbRow): BankOpeningBalanceRow {
  const debit = n(row.debit);
  const credit = n(row.credit);
  const rate = n(row.exchange_rate) || 1;
  return {
    id: String(row.id),
    company_id: String(row.company_id),
    bank_account_id: String(row.bank_account_id ?? row.bank_gl_account_id ?? ""),
    bank_gl_account_id: String(row.bank_gl_account_id ?? ""),
    bank_gl_code: (row.bank_gl_code as string | null) ?? "",
    bank_gl_name: (row.bank_gl_name as string | null) ?? "",
    party_type: row.party_type === "supplier" ? "supplier" : "customer",
    party_id: String(row.party_id ?? ""),
    party_code: (row.party_code as string | null) ?? null,
    party_name: String(row.party_name ?? ""),
    posting_date: String(row.posting_date ?? ""),
    doc_type: String(row.doc_type) as BankOpeningBalanceRow["doc_type"],
    doc_no: String(row.doc_no ?? ""),
    external_ref_no: String(row.external_ref_no ?? ""),
    description: String(row.description ?? ""),
    currency_id: (row.currency_id as string | null) ?? null,
    currency_code: String(row.currency_code ?? ""),
    debit,
    credit,
    exchange_rate: rate,
    amount_lcy: round2((debit - credit) * rate),
    status: (String(row.status) === "Posted" ? "Posted" : "Open") as ObStatus,
    posted_at: iso(row.posted_at),
    general_ledger_document_no: (row.general_ledger_document_no as string | null) ?? null,
    created_at: iso(row.created_at) ?? "",
    updated_at: iso(row.updated_at) ?? "",
  };
}

type CleanLine = {
  bank_gl_account_id: string;
  party_type: "customer" | "supplier";
  party_id: string;
  party_code: string | null;
  party_name: string;
  posting_date: string;
  doc_type: string;
  doc_no: string;
  external_ref_no: string | null;
  description: string | null;
  currency_id: string | null;
  currency_code: string;
  debit: number;
  credit: number;
  exchange_rate: number;
};

export class BankOpeningBalanceService {
  private static async cleanLine(
    db: Pick<PoolClient, "query">,
    companyId: string,
    raw: Record<string, unknown>,
    prefix: string,
  ): Promise<CleanLine> {
    const bankAccountId = raw.bank_gl_account_id ?? raw.bank_account_id;
    const bank = await postingAccount(db, companyId, bankAccountId, `${prefix}Bank account`);

    const partyType = raw.party_type === "supplier" ? "supplier" : raw.party_type === "customer" ? "customer" : null;
    if (!partyType) fail(`${prefix}Choose a customer or supplier.`);
    const party = await partyInRole(db, companyId, partyType, raw.party_id);

    const docType = String(raw.doc_type ?? "");
    if (!(BANK_DOC_TYPES as readonly string[]).includes(docType)) fail(`${prefix}Document type must be Payment or Refund.`);

    const postingDate = requireDate(raw.posting_date, `${prefix}Posting date`);
    const debit = amount(raw.debit, `${prefix}Debit`);
    const credit = amount(raw.credit, `${prefix}Credit`);
    if (debit > 0 && credit > 0) fail(`${prefix}Enter a debit or a credit, not both.`);
    if (debit === 0 && credit === 0) fail(`${prefix}Enter the amount.`);

    const currency = await resolveCurrency(db, companyId, raw.currency_id, raw.currency_code);
    const rate = currency.isBase ? 1 : exchangeRate(raw.exchange_rate, `${prefix}Exchange rate`);

    return {
      bank_gl_account_id: bank.id,
      party_type: partyType,
      party_id: party.id,
      party_code: party.code,
      party_name: party.name,
      posting_date: postingDate,
      doc_type: docType,
      doc_no: text(raw.doc_no, 50) ?? "",
      external_ref_no: text(raw.external_ref_no, 50),
      description: text(raw.description, 250),
      currency_id: currency.currencyId,
      currency_code: currency.code,
      debit,
      credit,
      exchange_rate: rate,
    };
  }

  private static params(line: CleanLine) {
    return [
      line.bank_gl_account_id,
      line.bank_gl_account_id,
      line.party_type,
      line.party_id,
      line.party_code,
      line.party_name,
      line.posting_date,
      line.doc_type,
      line.doc_no,
      line.external_ref_no,
      line.description,
      line.currency_id,
      line.currency_code,
      line.debit,
      line.credit,
      line.exchange_rate,
    ];
  }

  /* ------------------------------------------------------------ reads */

  static async list(companyId: string, query: BankOpeningBalanceQuery = {}): Promise<BankOpeningBalanceRow[]> {
    const values: unknown[] = [companyId];
    let where = "WHERE b.company_id = $1";
    const add = (sql: string, value: unknown) => {
      values.push(value);
      where += ` AND ${sql} = $${values.length}`;
    };
    if (query.bankAccountId) add("b.bank_gl_account_id::text", query.bankAccountId);
    if (query.partyId) add("b.party_id::text", query.partyId);
    if (query.partyType) add("b.party_type", query.partyType);
    if (query.status) add("COALESCE(b.status, 'Open')", query.status);

    const { rows } = await pool.query(`SELECT ${SELECT_COLUMNS} ${FROM} ${where} ORDER BY b.posting_date DESC, b.created_at DESC`, values);
    return rows.map(mapRow);
  }

  static async get(companyId: string, id: string): Promise<BankOpeningBalanceRow | null> {
    if (!isUuid(id)) return null;
    const { rows } = await pool.query(`SELECT ${SELECT_COLUMNS} ${FROM} WHERE b.company_id = $1 AND b.id::text = $2`, [companyId, id]);
    return rows[0] ? mapRow(rows[0]) : null;
  }

  /* ------------------------------------------------------------ writes */

  static async create(companyId: string, body: unknown): Promise<BankOpeningBalanceRow[]> {
    const lines = readLines(body);
    return inTransaction(async (client) => {
      const ids: string[] = [];
      for (const [i, raw] of lines.entries()) {
        const line = await this.cleanLine(client, companyId, raw, linePrefix(i, lines.length));
        const { rows } = await client.query(
          `INSERT INTO bank_opening_balances (
             bank_account_id, bank_gl_account_id, party_type, party_id, party_code, party_name,
             posting_date, doc_type, doc_no, external_ref_no, description,
             currency_id, currency_code, debit, credit, exchange_rate, company_id, status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 'Open')
           RETURNING id::text AS id`,
          [...this.params(line), companyId],
        );
        ids.push(rows[0].id);
      }
      const { rows } = await client.query(`SELECT ${SELECT_COLUMNS} ${FROM} WHERE b.company_id = $1 AND b.id::text = ANY($2::text[])`, [
        companyId,
        ids,
      ]);
      return rows.map(mapRow);
    });
  }

  static async update(companyId: string, id: string, body: unknown): Promise<BankOpeningBalanceRow> {
    if (!isUuid(id)) fail("Opening balance not found.", 404);
    const raw =
      body && typeof body === "object" && Array.isArray((body as { lines?: unknown }).lines)
        ? readLines(body)[0]
        : (body as Record<string, unknown> | null);
    if (!raw || typeof raw !== "object") fail("Invalid request body.");

    return inTransaction(async (client) => {
      const existing = await client.query(
        `SELECT COALESCE(status, 'Open') AS status FROM bank_opening_balances WHERE id::text = $1 AND company_id = $2 FOR UPDATE`,
        [id, companyId],
      );
      if (!existing.rows.length) fail("Opening balance not found.", 404);
      if (existing.rows[0].status !== "Open") fail("A posted opening balance can't be changed.", 409);

      const line = await this.cleanLine(client, companyId, raw, "");
      await client.query(
        `UPDATE bank_opening_balances SET
           bank_account_id = $1, bank_gl_account_id = $2, party_type = $3, party_id = $4, party_code = $5, party_name = $6,
           posting_date = $7, doc_type = $8, doc_no = $9, external_ref_no = $10, description = $11,
           currency_id = $12, currency_code = $13, debit = $14, credit = $15, exchange_rate = $16, updated_at = NOW()
         WHERE id::text = $17 AND company_id = $18 AND COALESCE(status, 'Open') = 'Open'`,
        [...this.params(line), id, companyId],
      );
      const { rows } = await client.query(`SELECT ${SELECT_COLUMNS} ${FROM} WHERE b.company_id = $1 AND b.id::text = $2`, [companyId, id]);
      return mapRow(rows[0]);
    });
  }

  static async delete(companyId: string, id: string): Promise<void> {
    if (!isUuid(id)) fail("Opening balance not found.", 404);
    const result = await pool.query(
      `DELETE FROM bank_opening_balances WHERE id::text = $1 AND company_id = $2 AND COALESCE(status, 'Open') = 'Open' RETURNING id`,
      [id, companyId],
    );
    if (result.rowCount) return;
    const exists = await pool.query(`SELECT 1 FROM bank_opening_balances WHERE id::text = $1 AND company_id = $2`, [id, companyId]);
    if (!exists.rowCount) fail("Opening balance not found.", 404);
    fail("A posted opening balance can't be deleted.", 409);
  }

  /* ------------------------------------------------------------ posting */

  /** Posts Open lines (all or nothing); each line becomes one posted journal. */
  static async post(companyId: string, ids: string[], userId: string | null): Promise<{ posted: number; documents: string[] }> {
    return inTransaction(async (client) => {
      const locked = await client.query(
        `SELECT id FROM bank_opening_balances WHERE company_id = $1 AND id::text = ANY($2::text[]) FOR UPDATE`,
        [companyId, ids],
      );
      if (locked.rows.length !== ids.length) fail("One or more opening balances were not found.", 404);

      const { rows } = await client.query(
        `SELECT ${SELECT_COLUMNS} ${FROM} WHERE b.company_id = $1 AND b.id::text = ANY($2::text[]) ORDER BY b.posting_date, b.created_at`,
        [companyId, ids],
      );
      const lines = rows.map(mapRow);
      const posted = lines.find((l) => l.status !== "Open");
      if (posted) fail(`Bank opening balance ${posted.doc_no || posted.party_name} is already posted.`, 409);

      for (const date of new Set(lines.map((l) => l.posting_date))) {
        await checkPostingDate(companyId, date);
      }
      const equityAccountId = await openingEquityAccount(client, companyId);

      const documents: string[] = [];
      for (const line of lines) {
        await postingAccount(client, companyId, line.bank_gl_account_id, "Bank account");
        if (line.bank_gl_account_id === equityAccountId) {
          fail("The bank account can't be the Opening Balance Equity account.");
        }

        // Amounts in the line currency; the posting engine converts with the exchange rate.
        const net = round2(line.debit - line.credit);
        const abs = Math.abs(net);
        if (!abs) fail(`Bank opening balance ${line.doc_no || line.party_name}: the amount is zero.`);

        const journal = await GLPostingService.postJournal(client, {
          company_id: companyId,
          entry_date: line.posting_date,
          source: "GENERAL",
          journal_type: "BANK_OPENING_BALANCE",
          reference: line.doc_no || line.external_ref_no || `BANK-OB-${line.id.slice(0, 8).toUpperCase()}`,
          source_id: line.id,
          description: line.description || `Bank opening balance - ${line.party_name}`,
          currency_id: line.currency_id,
          exchange_rate: line.exchange_rate,
          created_by: userId,
          lines: [
            {
              account_id: line.bank_gl_account_id,
              description: `Bank opening balance - ${line.party_name}`,
              debit: net > 0 ? abs : 0,
              credit: net < 0 ? abs : 0,
            },
            {
              account_id: equityAccountId,
              description: `Opening balance offset - ${line.party_name}`,
              debit: net < 0 ? abs : 0,
              credit: net > 0 ? abs : 0,
            },
          ],
        });

        const done = await client.query(
          `UPDATE bank_opening_balances SET
             status = 'Posted', posted_at = NOW(), posted_by = $1,
             gl_ledger_entry_id = $2, general_ledger_document_no = $3, updated_at = NOW()
           WHERE id::text = $4 AND company_id = $5 AND COALESCE(status, 'Open') = 'Open'`,
          [userId, journal.id, journal.entry_no, line.id, companyId],
        );
        if (!done.rowCount) fail("The bank opening balance could not be marked as posted.");
        documents.push(journal.entry_no);
      }
      return { posted: lines.length, documents };
    });
  }
}
