-- db/migrations/018_expense_claims.sql
-- Expenses & Reimbursements: people claim back what they spent, HR approves it and records the payment.
-- 1. Three more permissions on the existing "Expenses" module:
--      employee_expenses.approve   approve or reject claims
--      employee_expenses.post      record claims as paid back
--      employee_expenses.export    download claims as a spreadsheet
--    No role gets them automatically (admins have every permission already).
--    Everyone's own claims in the Employee Portal need no permission.
-- 2. Categories (with their limits), one policy row per company, claims, their lines and receipts.
-- Claims are never deleted: one that isn't wanted any more is kept as cancelled.
-- Safe to run more than once.

BEGIN;

INSERT INTO ref_modules (name, display_name, parent_module, default_prefix, is_sequence_required)
VALUES ('employee_expenses', 'Expenses', 'hr', 'EXP', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO auth_permissions (module, action, code, display_name)
SELECT 'employee_expenses', a.action::auth_permission_action_enum, 'employee_expenses.' || a.action, 'Expenses ' || initcap(a.action)
FROM (VALUES ('view'), ('create'), ('edit'), ('approve'), ('post'), ('export')) AS a(action)
ON CONFLICT (module, action) DO NOTHING;

/* The starter categories are added by the app the first time a company opens Expenses. */
CREATE TABLE IF NOT EXISTS hr_expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name varchar(60) NOT NULL,
  color varchar(20) NOT NULL DEFAULT 'slate',
  -- mileage lines are worked out from miles x rate; every other line is an amount on a receipt
  kind varchar(20) NOT NULL DEFAULT 'standard',
  mileage_rate numeric(8, 4),
  -- null = no limit
  limit_amount numeric(12, 2),
  limit_period varchar(10) NOT NULL DEFAULT 'day',
  status varchar(20) NOT NULL DEFAULT 'active',
  sort_order smallint NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hr_expense_categories_kind_check CHECK (kind IN ('standard', 'mileage')),
  CONSTRAINT hr_expense_categories_rate_check CHECK (kind <> 'mileage' OR mileage_rate > 0),
  CONSTRAINT hr_expense_categories_limit_check CHECK (limit_amount IS NULL OR limit_amount > 0),
  CONSTRAINT hr_expense_categories_period_check CHECK (limit_period IN ('day', 'night', 'month')),
  CONSTRAINT hr_expense_categories_status_check CHECK (status IN ('active', 'inactive')),
  CONSTRAINT hr_expense_categories_color_check
    CHECK (color IN ('emerald', 'sky', 'amber', 'rose', 'violet', 'teal', 'orange', 'slate'))
);

CREATE UNIQUE INDEX IF NOT EXISTS hr_expense_categories_company_name_key
  ON hr_expense_categories (company_id, lower(name));

CREATE TABLE IF NOT EXISTS hr_expense_settings (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  -- a receipt is needed for every line over this amount (0 = always)
  receipt_over numeric(12, 2) NOT NULL DEFAULT 25,
  policy_notes text,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hr_expense_settings_receipt_check CHECK (receipt_over >= 0)
);

CREATE TABLE IF NOT EXISTS hr_expense_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  claim_no varchar(50) NOT NULL,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  title varchar(150) NOT NULL,
  purpose text,
  -- project or cost centre, as people write it
  reference varchar(100),
  currency varchar(3) NOT NULL,
  pay_by varchar(20) NOT NULL DEFAULT 'bank_transfer',
  status varchar(20) NOT NULL DEFAULT 'draft',

  -- kept in step with the lines on every save
  period_start date,
  period_end date,
  net numeric(12, 2) NOT NULL DEFAULT 0,
  vat numeric(12, 2) NOT NULL DEFAULT 0,
  total numeric(12, 2) NOT NULL DEFAULT 0,

  submitted_at timestamptz,
  submitted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note text,
  paid_on date,
  paid_by uuid REFERENCES users(id) ON DELETE SET NULL,
  payment_reference varchar(100),

  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hr_expense_claims_no_key UNIQUE (company_id, claim_no),
  CONSTRAINT hr_expense_claims_title_check CHECK (btrim(title) <> ''),
  CONSTRAINT hr_expense_claims_pay_by_check CHECK (pay_by IN ('bank_transfer', 'payroll')),
  CONSTRAINT hr_expense_claims_status_check
    CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'reimbursed', 'cancelled')),
  CONSTRAINT hr_expense_claims_paid_check CHECK ((status = 'reimbursed') = (paid_on IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS hr_expense_claims_company_status_idx ON hr_expense_claims (company_id, status);
CREATE INDEX IF NOT EXISTS hr_expense_claims_employee_idx ON hr_expense_claims (employee_id, period_end);

CREATE TABLE IF NOT EXISTS hr_expense_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id uuid NOT NULL REFERENCES hr_expense_claims(id) ON DELETE CASCADE,
  line_no smallint NOT NULL,
  expense_date date NOT NULL,
  category_id uuid NOT NULL REFERENCES hr_expense_categories(id) ON DELETE RESTRICT,
  merchant varchar(120) NOT NULL,
  details varchar(300),
  nights smallint,
  miles numeric(8, 1),
  mileage_rate numeric(8, 4),
  net numeric(12, 2) NOT NULL,
  vat numeric(12, 2) NOT NULL DEFAULT 0,
  total numeric(12, 2) NOT NULL,
  -- which limit the line goes over, as it was when the claim was saved
  over_limit varchar(100),

  CONSTRAINT hr_expense_lines_amount_check CHECK (net >= 0 AND vat >= 0 AND total > 0 AND total = net + vat),
  CONSTRAINT hr_expense_lines_nights_check CHECK (nights IS NULL OR nights BETWEEN 1 AND 365),
  CONSTRAINT hr_expense_lines_miles_check CHECK (miles IS NULL OR miles > 0)
);

CREATE INDEX IF NOT EXISTS hr_expense_lines_claim_idx ON hr_expense_lines (claim_id, line_no);
CREATE INDEX IF NOT EXISTS hr_expense_lines_category_date_idx ON hr_expense_lines (category_id, expense_date);

/* A receipt someone takes off is only marked as removed, so it can be put back. */
CREATE TABLE IF NOT EXISTS hr_expense_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  claim_id uuid NOT NULL REFERENCES hr_expense_claims(id) ON DELETE CASCADE,
  line_id uuid REFERENCES hr_expense_lines(id) ON DELETE SET NULL,
  file_name varchar(255) NOT NULL,
  file_key text,
  file_path text NOT NULL,
  file_size integer,
  mime_type varchar(150),
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);

CREATE INDEX IF NOT EXISTS hr_expense_receipts_claim_idx ON hr_expense_receipts (claim_id);

COMMIT;
