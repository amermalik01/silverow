-- scripts/sql/2026-12-22_rebate_settlement.sql
--
-- Rebates stage 4: settlement and G/L postings.
--  - rebate_setup: accrue at invoice posting + four rebate G/L accounts (Global Finance Setup › Rebates)
--  - rebate_settlements: one row per settlement credit note / debit note
--  - rebate_transactions: accrual link
-- Run after 2026-12-22_rebate_earned.sql. The app also applies this on first use. Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS public.rebate_setup (
  company_id uuid PRIMARY KEY,
  accrue_at_posting boolean NOT NULL DEFAULT false,
  sales_rebate_expense_account_id uuid,
  sales_rebate_payable_account_id uuid,
  purchase_rebate_receivable_account_id uuid,
  purchase_rebate_income_account_id uuid,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rebate_settlements (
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
);

CREATE INDEX IF NOT EXISTS rebate_settlements_party_idx ON public.rebate_settlements (company_id, party_id, created_at DESC);

ALTER TABLE public.rebate_transactions
  ADD COLUMN IF NOT EXISTS accrued boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS accrual_journal_id uuid;

COMMIT;
