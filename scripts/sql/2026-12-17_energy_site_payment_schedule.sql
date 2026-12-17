-- scripts/sql/2026-12-17_energy_site_payment_schedule.sql
--
-- Energy site payments:
--   - the schedule is with one customer (we receive, sales invoices) or one supplier
--     (we pay, purchase invoices): energy_sites.payment_party_type / payment_party_id
--   - rows are kept per year (schedule_year, period_no) and can be linked to a posted
--     sales or purchase invoice (invoice_type, invoice_id, invoice_source, invoice_no)
-- Safe to run more than once.

BEGIN;

ALTER TABLE public.energy_sites
  ADD COLUMN IF NOT EXISTS payment_party_type text,
  ADD COLUMN IF NOT EXISTS payment_party_id uuid;

ALTER TABLE public.energy_site_payments
  ADD COLUMN IF NOT EXISTS schedule_year integer,
  ADD COLUMN IF NOT EXISTS period_no integer,
  ADD COLUMN IF NOT EXISTS invoice_type text,
  ADD COLUMN IF NOT EXISTS invoice_id uuid,
  ADD COLUMN IF NOT EXISTS invoice_source text,
  ADD COLUMN IF NOT EXISTS invoice_no text;

-- Existing rows belong to the year of their due date
UPDATE public.energy_site_payments
   SET schedule_year = EXTRACT(YEAR FROM due_date)::int
 WHERE schedule_year IS NULL AND due_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS energy_site_payments_site_year_idx
  ON public.energy_site_payments (company_id, site_id, schedule_year);

COMMIT;
