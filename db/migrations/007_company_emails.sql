-- db/migrations/007_company_emails.sql
-- Company emails: who emails go out as (sales, purchases, accounts, support, HR, general),
-- editable wording for document emails (quotes, orders, invoices) and a log of every email sent.
-- Default rows are filled in by the app the first time a company opens its email settings,
-- so the wording lives in one place (lib/email/defaults.ts).
-- Nothing is deleted: the log is history; templates can be put back to the default wording.
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS company_email_senders (
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  purpose varchar(20) NOT NULL,
  from_name varchar(120) NOT NULL DEFAULT '',
  email varchar(254) NOT NULL DEFAULT '',
  cc text NOT NULL DEFAULT '',
  bcc text NOT NULL DEFAULT '',
  signature text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, purpose),
  CONSTRAINT company_email_senders_purpose_check
    CHECK (purpose IN ('general', 'sales', 'purchases', 'accounts', 'support', 'hr'))
);

CREATE TABLE IF NOT EXISTS company_email_templates (
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  template_key varchar(40) NOT NULL,
  sender_purpose varchar(20) NOT NULL,
  subject varchar(250) NOT NULL,
  heading varchar(200) NOT NULL,
  intro text NOT NULL DEFAULT '',
  closing text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, template_key),
  CONSTRAINT company_email_templates_sender_check
    CHECK (sender_purpose IN ('general', 'sales', 'purchases', 'accounts', 'support', 'hr')),
  CONSTRAINT company_email_templates_subject_check CHECK (btrim(subject) <> ''),
  CONSTRAINT company_email_templates_heading_check CHECK (btrim(heading) <> '')
);

CREATE TABLE IF NOT EXISTS email_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  template_key varchar(40) NOT NULL,
  record_id uuid,
  record_no varchar(60),
  recipients text[] NOT NULL,
  cc text[] NOT NULL DEFAULT '{}',
  subject varchar(250) NOT NULL,
  -- File names sent with the email (the document PDF first).
  attachments text[] NOT NULL DEFAULT '{}',
  status varchar(10) NOT NULL,
  is_test boolean NOT NULL DEFAULT false,
  provider_message_id varchar(100),
  error text,
  sent_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT email_logs_status_check CHECK (status IN ('sent', 'failed'))
);

CREATE INDEX IF NOT EXISTS email_logs_company_created_idx ON email_logs (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS email_logs_record_idx ON email_logs (company_id, record_id);

COMMIT;
