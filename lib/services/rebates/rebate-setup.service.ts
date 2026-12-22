// lib/services/rebates/rebate-setup.service.ts
//
// Rebate tables and setup (no posting imports, so the posting services can use it).
//   - rebate_transactions: earned records (+ document no, base-currency amounts, settlement and accrual links)
//   - rebate_setup: accrue at invoice posting + the four rebate G/L accounts
//   - rebate_settlements: one row per settlement document
// Also scripts/sql/2026-12-22_rebate_earned.sql and 2026-12-22_rebate_settlement.sql.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import { RebateError } from "./rebate.service";

export type RebateSetup = {
  accrue_at_posting: boolean;
  sales_rebate_expense_account_id: string | null;
  sales_rebate_payable_account_id: string | null;
  purchase_rebate_receivable_account_id: string | null;
  purchase_rebate_income_account_id: string | null;
};

const SETUP_ACCOUNTS = [
  "sales_rebate_expense_account_id",
  "sales_rebate_payable_account_id",
  "purchase_rebate_receivable_account_id",
  "purchase_rebate_income_account_id",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ------------------------------------------------------------------ schema */

let schemaReady: Promise<void> | null = null;

/** All rebate tables and columns used by stages 2–4 (once per server start). */
export function ensureRebateSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await pool.query(`
        ALTER TABLE rebate_transactions
          ADD COLUMN IF NOT EXISTS document_no varchar(50),
          ADD COLUMN IF NOT EXISTS base_amount_lcy numeric(18,6),
          ADD COLUMN IF NOT EXISTS rebate_amount_lcy numeric(18,6),
          ADD COLUMN IF NOT EXISTS settlement_id uuid,
          ADD COLUMN IF NOT EXISTS settled_at timestamptz,
          ADD COLUMN IF NOT EXISTS settled_document_no varchar(50)`);
      await pool.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS rebate_transactions_line_uq
           ON rebate_transactions (company_id, source_document_type, source_document_line_id)`,
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS rebate_setup (
          company_id uuid PRIMARY KEY,
          accrue_at_posting boolean NOT NULL DEFAULT false,
          sales_rebate_expense_account_id uuid,
          sales_rebate_payable_account_id uuid,
          purchase_rebate_receivable_account_id uuid,
          purchase_rebate_income_account_id uuid,
          updated_by uuid,
          updated_at timestamptz NOT NULL DEFAULT now()
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS rebate_settlements (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          company_id uuid NOT NULL,
          party_id uuid NOT NULL,
          rebate_type varchar(10) NOT NULL,
          document_type varchar(30) NOT NULL,
          document_id uuid,
          document_no varchar(50),
          currency_id uuid,
          exchange_rate numeric(18,8) NOT NULL DEFAULT 1,
          amount numeric(18,6) NOT NULL,
          lines integer NOT NULL DEFAULT 0,
          up_to_date date NOT NULL,
          posting_date date NOT NULL,
          rebate_ids uuid[] NOT NULL DEFAULT '{}',
          created_by uuid,
          created_at timestamptz NOT NULL DEFAULT now()
        )`);
      await pool.query(`CREATE INDEX IF NOT EXISTS rebate_settlements_party_idx ON rebate_settlements (company_id, party_id, created_at DESC)`);
      await pool.query(`
        ALTER TABLE rebate_transactions
          ADD COLUMN IF NOT EXISTS accrued boolean NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS accrual_journal_id uuid`);
    })().catch((error: unknown) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

/* ------------------------------------------------------------------ setup */

export async function getRebateSetup(db: Pick<PoolClient, "query">, companyId: string): Promise<RebateSetup> {
  const { rows } = await db.query(
    `SELECT accrue_at_posting,
            sales_rebate_expense_account_id::text AS sales_rebate_expense_account_id,
            sales_rebate_payable_account_id::text AS sales_rebate_payable_account_id,
            purchase_rebate_receivable_account_id::text AS purchase_rebate_receivable_account_id,
            purchase_rebate_income_account_id::text AS purchase_rebate_income_account_id
       FROM rebate_setup WHERE company_id = $1`,
    [companyId],
  );
  const r = rows[0] ?? {};
  return {
    accrue_at_posting: r.accrue_at_posting === true,
    sales_rebate_expense_account_id: r.sales_rebate_expense_account_id ?? null,
    sales_rebate_payable_account_id: r.sales_rebate_payable_account_id ?? null,
    purchase_rebate_receivable_account_id: r.purchase_rebate_receivable_account_id ?? null,
    purchase_rebate_income_account_id: r.purchase_rebate_income_account_id ?? null,
  };
}

/** Setup with the account codes / names, for the setup screen. */
export async function loadRebateSetup(companyId: string) {
  await ensureRebateSchema();
  const setup = await getRebateSetup(pool, companyId);
  const ids = SETUP_ACCOUNTS.map((k) => setup[k]).filter((x): x is string => Boolean(x));
  const accounts = ids.length
    ? (await pool.query(`SELECT id::text AS id, code, name FROM chart_of_accounts WHERE company_id = $1 AND id::text = ANY($2::text[])`, [companyId, ids])).rows
    : [];
  return { setup, accounts };
}

export async function saveRebateSetup(companyId: string, body: unknown, userId: string | null) {
  await ensureRebateSchema();
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const values: Record<string, string | null> = {};
  for (const key of SETUP_ACCOUNTS) {
    const v = b[key];
    if (v === null || v === undefined || v === "") {
      values[key] = null;
      continue;
    }
    if (typeof v !== "string" || !UUID.test(v)) throw new RebateError("Choose a valid G/L account.", 422);
    const acc = await pool.query(`SELECT is_active, is_posting, code FROM chart_of_accounts WHERE company_id = $1 AND id = $2`, [companyId, v]);
    if (!acc.rowCount) throw new RebateError("The G/L account was not found.", 404);
    if (acc.rows[0].is_active === false || acc.rows[0].is_posting === false) {
      throw new RebateError(`G/L account ${acc.rows[0].code} must be an active posting account.`, 422);
    }
    values[key] = v;
  }
  const accrue = b.accrue_at_posting === true;
  if (accrue) {
    const missing = SETUP_ACCOUNTS.filter((k) => !values[k]);
    if (missing.length) throw new RebateError("Accruing at invoice posting needs all four rebate accounts.", 422);
  }
  if (values.sales_rebate_expense_account_id && values.sales_rebate_expense_account_id === values.sales_rebate_payable_account_id) {
    throw new RebateError("The rebate expense and rebates payable accounts must be different.", 422);
  }
  if (values.purchase_rebate_receivable_account_id && values.purchase_rebate_receivable_account_id === values.purchase_rebate_income_account_id) {
    throw new RebateError("The rebates receivable and purchase rebate income accounts must be different.", 422);
  }
  await pool.query(
    `INSERT INTO rebate_setup (company_id, accrue_at_posting, sales_rebate_expense_account_id, sales_rebate_payable_account_id,
                               purchase_rebate_receivable_account_id, purchase_rebate_income_account_id, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now())
     ON CONFLICT (company_id) DO UPDATE SET
       accrue_at_posting = EXCLUDED.accrue_at_posting,
       sales_rebate_expense_account_id = EXCLUDED.sales_rebate_expense_account_id,
       sales_rebate_payable_account_id = EXCLUDED.sales_rebate_payable_account_id,
       purchase_rebate_receivable_account_id = EXCLUDED.purchase_rebate_receivable_account_id,
       purchase_rebate_income_account_id = EXCLUDED.purchase_rebate_income_account_id,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [
      companyId,
      accrue,
      values.sales_rebate_expense_account_id,
      values.sales_rebate_payable_account_id,
      values.purchase_rebate_receivable_account_id,
      values.purchase_rebate_income_account_id,
      UUID.test(userId ?? "") ? userId : null,
    ],
  );
  return loadRebateSetup(companyId);
}

