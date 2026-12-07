-- scripts/sql/2026-12-07_party_notification_emails.sql
-- Up to 5 optional notification recipients per party, used for E-Invoice,
-- E-Reminder and E-Statement. Emails 1-2 already exist
-- (2026-12-03_party_e_statement_emails.sql). The app also adds these
-- columns automatically on first save (lib/services/parties/party-statement-emails.ts).

ALTER TABLE public.parties
  ADD COLUMN IF NOT EXISTS e_statement_email_1 varchar(255),
  ADD COLUMN IF NOT EXISTS e_statement_email_2 varchar(255),
  ADD COLUMN IF NOT EXISTS e_statement_email_3 varchar(255),
  ADD COLUMN IF NOT EXISTS e_statement_email_4 varchar(255),
  ADD COLUMN IF NOT EXISTS e_statement_email_5 varchar(255);
