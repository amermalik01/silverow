// lib/services/finance/opening-balances/customer-supplier-opening-balance.service.ts
//
// Customer / Supplier opening balances: open documents (invoices, credit notes,
// payments…) carried over from the old system.
//
//  - Saved lines are "Open" drafts; only Open lines can be changed or deleted.
//  - Posting writes the party's control account (receivable / payable) against the
//    Opening Balance Equity account, and an open customer / vendor ledger document
//    that later payments can be applied to.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import { GLValidationService } from "@/lib/services/gl/gl-validation.service";
import { PARTY_DOC_TYPES, partyDocSide, type ObPartyType, type ObStatus } from "@/lib/finance/opening-balance-rules";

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
  readLines,
  requireDate,
  resolveCurrency,
  round2,
  text,
} from "./opening-balance-common";
import type { OpeningBalancePartyType, OpeningBalanceRow } from "./customer-supplier-opening-balance.types";

const TABLE: Record<ObPartyType, string> = {
  customer: "customer_opening_balances",
  supplier: "supplier_opening_balances",
};

const SELECT_COLUMNS = `
  id::text AS id,
  company_id::text AS company_id,
  party_id::text AS party_id,
  party_code,
  party_name,
  to_char(posting_date, 'YYYY-MM-DD') AS posting_date,
  doc_type,
  doc_no,
  external_ref_no,
  description,
  currency_id::text AS currency_id,
  currency_code,
  debit,
  credit,
  exchange_rate,
  COALESCE(status, 'Open') AS status,
  posted_at,
  general_ledger_document_no,
  created_at,
  updated_at`;

type DbRow = Record<string, unknown>;

/**
 * Older databases created these tables without the posting columns.
 * Adds them once per server start (also scripts/sql/2026-12-22_party_opening_balance_status.sql).
 */
let columnsReady: Promise<void> | null = null;
function ensureColumns(): Promise<void> {
  if (!columnsReady) {
    columnsReady = (async () => {
      for (const table of Object.values(TABLE)) {
        await pool.query(
          `ALTER TABLE ${table}
             ADD COLUMN IF NOT EXISTS status varchar(20) NOT NULL DEFAULT 'Open',
             ADD COLUMN IF NOT EXISTS posted_at timestamptz,
             ADD COLUMN IF NOT EXISTS posted_by varchar(64),
             ADD COLUMN IF NOT EXISTS gl_ledger_entry_id varchar(64),
             ADD COLUMN IF NOT EXISTS general_ledger_document_no varchar(50)`,
        );
      }
    })().catch((error: unknown) => {
      columnsReady = null;
      console.error("[opening balances] could not add the status columns:", error);
      throw error;
    });
  }
  return columnsReady;
}

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function mapRow(row: DbRow): OpeningBalanceRow {
  const debit = n(row.debit);
  const credit = n(row.credit);
  const rate = n(row.exchange_rate) || 1;
  return {
    id: String(row.id),
    company_id: String(row.company_id),
    party_id: String(row.party_id),
    party_code: (row.party_code as string | null) ?? null,
    party_name: String(row.party_name ?? ""),
    posting_date: String(row.posting_date ?? ""),
    doc_type: String(row.doc_type) as OpeningBalanceRow["doc_type"],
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
  party_id: string;
  party_code: string | null;
  party_name: string;
  posting_date: string;
  doc_type: string;
  doc_no: string;
  external_ref_no: string;
  description: string;
  currency_id: string | null;
  currency_code: string;
  debit: number;
  credit: number;
  exchange_rate: number;
};

export class CustomerSupplierOpeningBalanceService {
  /* ------------------------------------------------------------ validation */

  private static async cleanLine(
    db: Pick<PoolClient, "query">,
    companyId: string,
    partyType: ObPartyType,
    raw: Record<string, unknown>,
    prefix: string,
  ): Promise<CleanLine> {
    const label = partyType === "customer" ? "Customer" : "Supplier";
    if (!isUuid(raw.party_id)) fail(`${prefix}${label} is required.`);

    const docType = String(raw.doc_type ?? "");
    if (!(PARTY_DOC_TYPES as readonly string[]).includes(docType)) fail(`${prefix}Choose a document type.`);

    const postingDate = requireDate(raw.posting_date, `${prefix}Posting date`);
    const debit = amount(raw.debit, `${prefix}Debit`);
    const credit = amount(raw.credit, `${prefix}Credit`);
    if (debit > 0 && credit > 0) fail(`${prefix}Enter a debit or a credit, not both.`);
    if (debit === 0 && credit === 0) fail(`${prefix}Enter the amount.`);

    const side = partyDocSide(partyType, docType);
    if ((side === "debit" && credit > 0) || (side === "credit" && debit > 0)) {
      fail(`${prefix}A ${partyType} ${docType.toLowerCase()} is entered as a ${side}.`);
    }

    const party = await partyInRole(db, companyId, partyType, raw.party_id);
    const currency = await resolveCurrency(db, companyId, raw.currency_id ?? party.currency_id, raw.currency_code);
    const rate = currency.isBase ? 1 : exchangeRate(raw.exchange_rate, `${prefix}Exchange rate`);

    return {
      party_id: party.id,
      party_code: party.code,
      party_name: party.name,
      posting_date: postingDate,
      doc_type: docType,
      doc_no: text(raw.doc_no, 50) ?? "",
      external_ref_no: text(raw.external_ref_no, 50) ?? "",
      description: text(raw.description, 250) ?? "",
      currency_id: currency.currencyId,
      currency_code: currency.code,
      debit,
      credit,
      exchange_rate: rate,
    };
  }

  /** The same document number can't be entered twice for a party. */
  private static async checkDuplicate(
    db: Pick<PoolClient, "query">,
    companyId: string,
    partyType: ObPartyType,
    line: CleanLine,
    exceptId: string | null,
    prefix: string,
  ) {
    if (!line.doc_no) return;
    const { rows } = await db.query(
      `SELECT 1 FROM ${TABLE[partyType]}
        WHERE company_id = $1 AND party_id::text = $2 AND doc_type = $3 AND lower(doc_no) = lower($4)
          AND ($5::text IS NULL OR id::text <> $5)
        LIMIT 1`,
      [companyId, line.party_id, line.doc_type, line.doc_no, exceptId],
    );
    if (rows.length) fail(`${prefix}${line.party_name} already has ${line.doc_type.toLowerCase()} ${line.doc_no}.`, 409);
  }

  /* ------------------------------------------------------------ reads */

  static async list(
    companyId: string,
    partyType: OpeningBalancePartyType,
    filter: { partyId?: string; status?: ObStatus } = {},
  ): Promise<OpeningBalanceRow[]> {
    await ensureColumns();
    const values: unknown[] = [companyId];
    let where = "WHERE company_id = $1";
    if (filter.partyId) {
      values.push(filter.partyId);
      where += ` AND party_id::text = $${values.length}`;
    }
    if (filter.status) {
      values.push(filter.status);
      where += ` AND COALESCE(status, 'Open') = $${values.length}`;
    }
    const { rows } = await pool.query(
      `SELECT ${SELECT_COLUMNS} FROM ${TABLE[partyType]} ${where} ORDER BY posting_date DESC, created_at DESC`,
      values,
    );
    return rows.map(mapRow);
  }

  static async get(companyId: string, partyType: OpeningBalancePartyType, id: string): Promise<OpeningBalanceRow | null> {
    if (!isUuid(id)) return null;
    await ensureColumns();
    const { rows } = await pool.query(
      `SELECT ${SELECT_COLUMNS} FROM ${TABLE[partyType]} WHERE id::text = $1 AND company_id = $2 LIMIT 1`,
      [id, companyId],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }

  /* ------------------------------------------------------------ writes */

  /** Saves new Open lines. Returns the saved rows. */
  static async create(companyId: string, partyType: OpeningBalancePartyType, body: unknown): Promise<OpeningBalanceRow[]> {
    const lines = readLines(body);
    await ensureColumns();
    return inTransaction(async (client) => {
      const saved: OpeningBalanceRow[] = [];
      for (const [i, raw] of lines.entries()) {
        const prefix = linePrefix(i, lines.length);
        const line = await this.cleanLine(client, companyId, partyType, raw, prefix);
        await this.checkDuplicate(client, companyId, partyType, line, null, prefix);
        const { rows } = await client.query(
          `INSERT INTO ${TABLE[partyType]} (
             company_id, party_id, party_code, party_name, posting_date,
             doc_type, doc_no, external_ref_no, description,
             currency_id, currency_code, debit, credit, exchange_rate,
             status, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'Open', NOW(), NOW())
           RETURNING ${SELECT_COLUMNS}`,
          [
            companyId,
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
          ],
        );
        saved.push(mapRow(rows[0]));
      }
      return saved;
    });
  }

  /** Changes one Open line. */
  static async update(companyId: string, partyType: OpeningBalancePartyType, id: string, body: unknown): Promise<OpeningBalanceRow> {
    if (!isUuid(id)) fail("Opening balance not found.", 404);
    const raw =
      body && typeof body === "object" && Array.isArray((body as { lines?: unknown }).lines)
        ? readLines(body)[0]
        : (body as Record<string, unknown> | null);
    if (!raw || typeof raw !== "object") fail("Invalid request body.");
    await ensureColumns();

    return inTransaction(async (client) => {
      const existing = await client.query(
        `SELECT COALESCE(status, 'Open') AS status FROM ${TABLE[partyType]} WHERE id::text = $1 AND company_id = $2 FOR UPDATE`,
        [id, companyId],
      );
      if (!existing.rows.length) fail("Opening balance not found.", 404);
      if (existing.rows[0].status !== "Open") fail("A posted opening balance can't be changed.", 409);

      const line = await this.cleanLine(client, companyId, partyType, raw, "");
      await this.checkDuplicate(client, companyId, partyType, line, id, "");

      const { rows } = await client.query(
        `UPDATE ${TABLE[partyType]} SET
           party_id = $1, party_code = $2, party_name = $3, posting_date = $4,
           doc_type = $5, doc_no = $6, external_ref_no = $7, description = $8,
           currency_id = $9, currency_code = $10, debit = $11, credit = $12, exchange_rate = $13,
           updated_at = NOW()
         WHERE id::text = $14 AND company_id = $15 AND COALESCE(status, 'Open') = 'Open'
         RETURNING ${SELECT_COLUMNS}`,
        [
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
          id,
          companyId,
        ],
      );
      return mapRow(rows[0]);
    });
  }

  /** Deletes one Open line. */
  static async delete(companyId: string, partyType: OpeningBalancePartyType, id: string): Promise<void> {
    if (!isUuid(id)) fail("Opening balance not found.", 404);
    await ensureColumns();
    const result = await pool.query(
      `DELETE FROM ${TABLE[partyType]} WHERE id::text = $1 AND company_id = $2 AND COALESCE(status, 'Open') = 'Open' RETURNING id`,
      [id, companyId],
    );
    if (result.rowCount) return;
    const exists = await pool.query(`SELECT 1 FROM ${TABLE[partyType]} WHERE id::text = $1 AND company_id = $2`, [id, companyId]);
    if (!exists.rowCount) fail("Opening balance not found.", 404);
    fail("A posted opening balance can't be deleted.", 409);
  }

  /* ------------------------------------------------------------ posting */

  /** Posts Open lines (all or nothing). */
  static async post(
    companyId: string,
    partyType: OpeningBalancePartyType,
    ids: string[],
    userId: string | null,
  ): Promise<{ posted: number; documents: string[] }> {
    await ensureColumns();
    return inTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT ${SELECT_COLUMNS} FROM ${TABLE[partyType]}
          WHERE company_id = $1 AND id::text = ANY($2::text[])
          ORDER BY posting_date, created_at
          FOR UPDATE`,
        [companyId, ids],
      );
      if (rows.length !== ids.length) fail("One or more opening balances were not found.", 404);

      const lines = rows.map(mapRow);
      const posted = lines.find((l) => l.status !== "Open");
      if (posted) fail(`${posted.party_name} ${posted.doc_no || posted.doc_type} is already posted.`, 409);

      for (const date of new Set(lines.map((l) => l.posting_date))) {
        await checkPostingDate(companyId, date);
      }
      const equityAccountId = await openingEquityAccount(client, companyId);

      const documents: string[] = [];
      for (const line of lines) {
        documents.push(await this.postLine(client, companyId, partyType, line, equityAccountId, userId));
      }
      return { posted: lines.length, documents };
    });
  }

  /** The party's control account: posting group → party → first posting group. */
  private static async controlAccount(client: PoolClient, companyId: string, partyType: ObPartyType, partyId: string) {
    const supplier = partyType === "supplier";
    const group = await client.query(
      supplier
        ? `SELECT ppg.payable_account_id::text AS account_id FROM parties p
             LEFT JOIN purchase_posting_groups ppg ON p.posting_group::text = ppg.posting_group_id::text
            WHERE p.id::text = $1 AND p.company_id = $2 LIMIT 1`
        : `SELECT spg.receivable_account_id::text AS account_id FROM parties p
             LEFT JOIN sales_posting_groups spg ON p.posting_group::text = spg.posting_group_id::text
            WHERE p.id::text = $1 AND p.company_id = $2 LIMIT 1`,
      [partyId, companyId],
    );
    let accountId: string | null = group.rows[0]?.account_id ?? null;

    if (!accountId) {
      const direct = await client.query(
        `SELECT ${supplier ? "gl_account_payable" : "gl_account_receivable"}::text AS account_id
           FROM parties WHERE id::text = $1 AND company_id = $2 LIMIT 1`,
        [partyId, companyId],
      );
      accountId = direct.rows[0]?.account_id ?? null;
    }
    if (!accountId) {
      const fallback = await client.query(
        supplier
          ? `SELECT payable_account_id::text AS account_id FROM purchase_posting_groups WHERE company_id = $1 AND payable_account_id IS NOT NULL ORDER BY created_at LIMIT 1`
          : `SELECT receivable_account_id::text AS account_id FROM sales_posting_groups WHERE company_id = $1 AND receivable_account_id IS NOT NULL ORDER BY created_at LIMIT 1`,
        [companyId],
      );
      accountId = fallback.rows[0]?.account_id ?? null;
    }
    return accountId;
  }

  private static async postLine(
    client: PoolClient,
    companyId: string,
    partyType: ObPartyType,
    line: OpeningBalanceRow,
    equityAccountId: string,
    userId: string | null,
  ): Promise<string> {
    const supplier = partyType === "supplier";
    const label = `${line.party_name} ${line.doc_no || line.doc_type}`;

    const debitFcy = round2(line.debit);
    const creditFcy = round2(line.credit);
    const rate = line.exchange_rate || 1;
    const debitLcy = round2(debitFcy * rate);
    const creditLcy = round2(creditFcy * rate);
    if (!debitLcy && !creditLcy) fail(`${label}: the amount is zero.`);

    await partyInRole(client, companyId, partyType, line.party_id);

    const controlAccountId = await this.controlAccount(client, companyId, partyType, line.party_id);
    if (!controlAccountId) {
      fail(`${line.party_name} has no ${supplier ? "payable" : "receivable"} account. Set the ${supplier ? "purchase" : "sales"} posting group first.`);
    }
    if (controlAccountId === equityAccountId) {
      fail("The Opening Balance Equity account can't be the same as the customer / supplier control account.");
    }
    await GLValidationService.validateAccount(client, controlAccountId);

    const documentNo = line.doc_no || `OB-${supplier ? "SUP" : "CUS"}-${line.id.slice(0, 8).toUpperCase()}`;
    const description = line.description || `${supplier ? "Supplier" : "Customer"} opening balance`;
    const sourceType = supplier ? "SUPPLIER_OPENING_BALANCE" : "CUSTOMER_OPENING_BALANCE";

    const legs = [
      { accountId: controlAccountId, debit: debitLcy, credit: creditLcy, debitFcy, creditFcy, partyType, partyId: line.party_id, description },
      {
        accountId: equityAccountId,
        debit: creditLcy,
        credit: debitLcy,
        debitFcy: creditFcy,
        creditFcy: debitFcy,
        partyType: null,
        partyId: null,
        description: `Opening balance offset - ${documentNo}`,
      },
    ];
    GLValidationService.validateBalanced(legs.map((l) => ({ debit: l.debit, credit: l.credit })));

    let partyGlEntryId: string | null = null;
    for (const leg of legs) {
      const tx = await client.query(`SELECT nextval('gl_transaction_id_seq') AS tx_id`);
      const gl = await client.query(
        `INSERT INTO gl_ledger_entries (
           company_id, account_id, transaction_id, vat_transaction_id, vat_settlement_transaction_id, source_journal_id,
           entry_no, posting_date, source_type, reference, description, debit, credit,
           currency_id, exchange_rate, debit_fcy, credit_fcy, source_document_id, source_document_no,
           party_type, party_id, document_no, posted_by, posted_at
         ) VALUES (
           $1, $2, $3, NULL, NULL, NULL,
           $4, $5, $6, $7, $8, $9, $10,
           $11, $12, $13, $14, $15, $16,
           $17::sub_ledger_type, $18, $19, $20, NOW()
         ) RETURNING id::text AS id`,
        [
          companyId,
          leg.accountId,
          Number(tx.rows[0].tx_id),
          documentNo,
          line.posting_date,
          sourceType,
          line.external_ref_no || null,
          leg.description,
          leg.debit,
          leg.credit,
          line.currency_id,
          rate,
          leg.debitFcy,
          leg.creditFcy,
          line.id,
          documentNo,
          leg.partyType,
          leg.partyId,
          documentNo,
          userId,
        ],
      );
      if (leg.partyId) partyGlEntryId = gl.rows[0].id;
    }

    // Open customer / vendor ledger document (payments can be applied to it later).
    const docKey = line.doc_type.toUpperCase().replace(/[\s-]+/g, "_");
    const subLedgerDocType =
      docKey === "REFUND"
        ? "REFUND"
        : docKey === "DEBIT_NOTE"
          ? "DEBIT_NOTE"
          : docKey === "CREDIT_NOTE"
            ? supplier
              ? "CREDIT_MEMO"
              : "CREDIT_NOTE"
            : docKey === "PAYMENT"
              ? supplier
                ? "VENDOR_PAYMENT"
                : "PAYMENT"
              : supplier
                ? "PURCHASE_INVOICE"
                : "SALES_INVOICE";

    // Customer: debit increases what they owe. Supplier: credit increases what we owe.
    const originalFcy = supplier ? creditFcy - debitFcy : debitFcy - creditFcy;
    const originalLcy = supplier ? creditLcy - debitLcy : debitLcy - creditLcy;

    await client.query(
      `INSERT INTO ${supplier ? "vendor_ledger_entries" : "customer_ledger_entries"} (
         company_id, ${supplier ? "vendor_id" : "customer_id"}, document_type, document_id, document_no, posting_date,
         description, currency_id, exchange_rate, original_amount_fcy, remaining_amount_fcy,
         original_amount_lcy, remaining_amount_lcy, is_open, journal_entry_id, journal_line_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $11, true, NULL, NULL, NOW(), NOW())`,
      [
        companyId,
        line.party_id,
        subLedgerDocType,
        line.id,
        documentNo,
        line.posting_date,
        description,
        line.currency_id,
        rate,
        round2(originalFcy),
        round2(originalLcy),
      ],
    );

    const done = await client.query(
      `UPDATE ${TABLE[partyType]} SET
         status = 'Posted', posted_at = NOW(), posted_by = $1,
         gl_ledger_entry_id = $2, general_ledger_document_no = $3, updated_at = NOW()
       WHERE id::text = $4 AND company_id = $5 AND COALESCE(status, 'Open') = 'Open'`,
      [userId, partyGlEntryId, documentNo, line.id, companyId],
    );
    if (!done.rowCount) fail(`${label} could not be marked as posted.`);
    return documentNo;
  }
}
