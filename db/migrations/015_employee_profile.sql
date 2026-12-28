-- db/migrations/015_employee_profile.sql
-- Employee profile: the fields on the new General tab, and the Benefits tab.
--
--   employees                 photo, nationality, contract, probation, the three
--                             "System Access" switches (Attendance, Leave, Payroll), and
--                             national_insurance_no (Personal tab; the employee save writes it)
--   employee_benefits         benefits assigned to an employee (mobile, car, insurance…)
--   employee_benefit_notes    notes on the Benefits tab
--
-- A removed benefit is kept (removed_at set) so it can be brought back.
-- Nothing is deleted. Safe to run more than once.

BEGIN;

ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS photo_url text,
  ADD COLUMN IF NOT EXISTS nationality varchar(60),
  ADD COLUMN IF NOT EXISTS contract_type varchar(30),
  ADD COLUMN IF NOT EXISTS probation_months integer,
  ADD COLUMN IF NOT EXISTS attendance_tracking boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS leave_eligible boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS payroll_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS national_insurance_no varchar(20);

CREATE TABLE IF NOT EXISTS employee_benefits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  employee_id uuid NOT NULL REFERENCES employees(id),
  benefit_type varchar(30) NOT NULL,
  name varchar(120),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  company_contribution numeric(12,2) NOT NULL DEFAULT 0,
  company_period varchar(10) NOT NULL DEFAULT 'month',
  employee_contribution numeric(12,2) NOT NULL DEFAULT 0,
  employee_period varchar(10) NOT NULL DEFAULT 'month',
  currency varchar(3) NOT NULL DEFAULT 'GBP',
  start_date date NOT NULL,
  end_date date,
  status varchar(10) NOT NULL DEFAULT 'active',
  created_by uuid,
  updated_by uuid,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  removed_at timestamp
);

CREATE INDEX IF NOT EXISTS employee_benefits_employee_idx
  ON employee_benefits (company_id, employee_id) WHERE removed_at IS NULL;

CREATE TABLE IF NOT EXISTS employee_benefit_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  employee_id uuid NOT NULL REFERENCES employees(id),
  body text NOT NULL,
  created_by uuid,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS employee_benefit_notes_employee_idx
  ON employee_benefit_notes (company_id, employee_id, created_at DESC);

COMMIT;
