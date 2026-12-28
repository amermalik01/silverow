-- db/migrations/017_employee_documents.sql
-- Employee Portal → My Documents.
-- 1. An expiry date on files (passport, contract…).
-- 2. Whether the employee may see a file HR keeps on their record. Off for every file already there,
--    so nothing private shows up; HR switches it on per file.
-- 3. When each person last downloaded a file, for "Recent Downloads".
-- Safe to run more than once.

BEGIN;

ALTER TABLE attachments
  ADD COLUMN IF NOT EXISTS expiry_date date,
  ADD COLUMN IF NOT EXISTS visible_to_employee boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS attachments_company_module_record_idx
  ON attachments (company_id, module, record_id);

CREATE TABLE IF NOT EXISTS attachment_downloads (
  attachment_id uuid NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  company_id uuid NOT NULL,
  downloaded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (attachment_id, user_id)
);

CREATE INDEX IF NOT EXISTS attachment_downloads_user_idx
  ON attachment_downloads (user_id, downloaded_at DESC);

COMMIT;
