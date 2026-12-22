-- scripts/sql/2026-12-22_party_opening_balance_status.sql
--
-- Customer / supplier opening balances: status and posting columns
-- (Open lines can be changed; posting sets Posted, who / when, and the G/L document no.).
-- The app also adds them on first use. Safe to run more than once.

BEGIN;

ALTER TABLE public.customer_opening_balances
  ADD COLUMN IF NOT EXISTS status varchar(20) NOT NULL DEFAULT 'Open',
  ADD COLUMN IF NOT EXISTS posted_at timestamptz,
  ADD COLUMN IF NOT EXISTS posted_by varchar(64),
  ADD COLUMN IF NOT EXISTS gl_ledger_entry_id varchar(64),
  ADD COLUMN IF NOT EXISTS general_ledger_document_no varchar(50);

ALTER TABLE public.supplier_opening_balances
  ADD COLUMN IF NOT EXISTS status varchar(20) NOT NULL DEFAULT 'Open',
  ADD COLUMN IF NOT EXISTS posted_at timestamptz,
  ADD COLUMN IF NOT EXISTS posted_by varchar(64),
  ADD COLUMN IF NOT EXISTS gl_ledger_entry_id varchar(64),
  ADD COLUMN IF NOT EXISTS general_ledger_document_no varchar(50);

COMMIT;
