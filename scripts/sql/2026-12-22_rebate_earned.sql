-- scripts/sql/2026-12-22_rebate_earned.sql
--
-- Rebates stage 2: "rebate earned" records saved at invoice / credit note / debit note posting.
--  - document number, base-currency amounts and settlement links (used by stage 4)
--  - one record per document line, so Recalculate can run again without duplicates
-- The app also applies this on first use. Safe to run more than once.

BEGIN;

ALTER TABLE public.rebate_transactions
  ADD COLUMN IF NOT EXISTS document_no varchar(50),
  ADD COLUMN IF NOT EXISTS base_amount_lcy numeric(18,6),
  ADD COLUMN IF NOT EXISTS rebate_amount_lcy numeric(18,6),
  ADD COLUMN IF NOT EXISTS settlement_id uuid,
  ADD COLUMN IF NOT EXISTS settled_at timestamptz,
  ADD COLUMN IF NOT EXISTS settled_document_no varchar(50);

CREATE UNIQUE INDEX IF NOT EXISTS rebate_transactions_line_uq
  ON public.rebate_transactions (company_id, source_document_type, source_document_line_id);

-- Active agreements past their end date are Expired (the app does this when agreements are read).
UPDATE public.rebate_agreements
   SET status = 'EXPIRED', updated_at = NOW()
 WHERE status = 'ACTIVE' AND end_date < CURRENT_DATE AND deleted_at IS NULL;

COMMIT;
