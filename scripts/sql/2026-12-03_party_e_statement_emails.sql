-- =============================================================================
-- Parties: e-statement recipients
--   Two optional email addresses used when "E-Statement" is switched on in the
--   Finance tab (E-Invoicing & Notifications).
-- Safe to re-run. The app also adds these columns automatically on first save.
-- =============================================================================

ALTER TABLE public.parties
    ADD COLUMN IF NOT EXISTS e_statement_email_1 varchar(255),
    ADD COLUMN IF NOT EXISTS e_statement_email_2 varchar(255);
