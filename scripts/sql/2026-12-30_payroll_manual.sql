-- scripts/sql/2026-12-30_payroll_manual.sql
--
-- HR › Payroll becomes one page of manual entry (UK). Figures come from the company's payroll
-- provider; the system no longer works out PAYE or NI.
--
--   * A payroll period is still a pay run (hr_pay_runs, numbered from each company's own
--     "payroll" series) and each employee's figures a payslip (hr_payslips).
--   * Payroll Setup gets its own National Insurance payable account (empty: NI is posted to
--     the PAYE account, as before).
--   * Payslips are released to the Employee Portal when they are generated, and can be emailed.
--   * The old tax-year rates, payroll profiles and pay elements are no longer used; their
--     tables are left in place (nothing is deleted).
--
-- Run after 2026-12-28_payroll.sql. Safe to run more than once.

BEGIN;

ALTER TABLE public.hr_payroll_settings
  ADD COLUMN IF NOT EXISTS ni_liability_account_id uuid REFERENCES public.chart_of_accounts(id);

ALTER TABLE public.hr_pay_runs
  ADD COLUMN IF NOT EXISTS payslips_generated_at timestamptz,
  ADD COLUMN IF NOT EXISTS payslips_generated_by uuid,
  ADD COLUMN IF NOT EXISTS payslips_emailed_at timestamptz;

-- Manual figures: tax code and NI category are optional
ALTER TABLE public.hr_payslips ALTER COLUMN tax_code SET DEFAULT '';
ALTER TABLE public.hr_payslips ALTER COLUMN ni_category DROP NOT NULL;
ALTER TABLE public.hr_payslips
  ADD COLUMN IF NOT EXISTS employee_email text,
  ADD COLUMN IF NOT EXISTS emailed_at timestamptz;

-- Runs posted before this change keep their payslips in the Employee Portal
UPDATE public.hr_pay_runs SET payslips_generated_at = COALESCE(paid_at, approved_at, now())
 WHERE status = 'paid' AND payslips_generated_at IS NULL;

-- What each permission now allows
UPDATE public.auth_permissions SET display_name = v.label
  FROM (VALUES
    ('hr_payroll.view',    'View payroll periods, entries and payslips'),
    ('hr_payroll.create',  'Start payroll periods and add employees to them'),
    ('hr_payroll.edit',    'Enter and import payroll figures, and change Payroll Setup'),
    ('hr_payroll.delete',  'Remove employees from a period and delete unposted periods'),
    ('hr_payroll.approve', 'Post the payroll journal to the G/L and reverse it'),
    ('hr_payroll.post',    'Generate and email payslips')
  ) AS v(code, label)
 WHERE auth_permissions.code = v.code;

COMMIT;
