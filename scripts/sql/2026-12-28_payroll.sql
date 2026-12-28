-- scripts/sql/2026-12-28_payroll.sql
--
-- HR › Payroll (UK PAYE): settings, tax year rates, employee payroll profiles, pay elements,
-- pay runs (Draft → Approved → Paid), payslips and payslip lines.
--
--   * Every table carries company_id, and every look-up in the app filters by it.
--   * Pay run numbers come from each company's own "payroll" number series (PR-0001),
--     added to every company from ref_modules like the other series.
--   * Approving a run posts one journal (journal_entries, journal_type PAYROLL); the run keeps
--     its id. Reopening an approved run posts a reversing journal.
--   * Rates are stored per company and tax year, seeded with HMRC figures for 2025-26 and
--     2026-27, and can be changed in Payroll › Settings.
--
-- Safe to run more than once. Run it before deploying the Payroll code.

BEGIN;

-- ===================================================================================== --
-- 1. Number series and permissions
-- ===================================================================================== --

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT 'payroll', 'Payroll', 'PR-', 1, 4, true
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'payroll');

-- Each company gets its own series (never shared between companies)
INSERT INTO public.sequences (company_id, module, display_name, prefix, current_value, padding)
SELECT c.id, m.name, m.display_name, m.default_prefix,
       GREATEST(COALESCE(m.default_start, 1) - 1, 0), COALESCE(m.default_padding, 4)
  FROM public.companies c
 CROSS JOIN public.ref_modules m
 WHERE m.name = 'payroll'
ON CONFLICT (company_id, module) DO NOTHING;

DO $$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT * FROM (VALUES
      ('view',    'View payroll: dashboard, pay runs, payslips and payroll employees'),
      ('create',  'Create pay runs and pay elements'),
      ('edit',    'Edit draft pay runs, payslips, payroll profiles, pay elements and settings'),
      ('delete',  'Delete draft pay runs and unused pay elements'),
      ('approve', 'Approve pay runs (posts the payroll journal) and reopen approved runs'),
      ('post',    'Mark approved pay runs as paid')
    ) AS t(action, label)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'hr_payroll.' || p.action) THEN
      BEGIN
        INSERT INTO public.auth_permissions (module, action, code, display_name)
        VALUES ('hr_payroll', p.action, 'hr_payroll.' || p.action, p.label);
      EXCEPTION WHEN not_null_violation THEN
        INSERT INTO public.auth_permissions (id, module, action, code, display_name)
        VALUES (gen_random_uuid(), 'hr_payroll', p.action, 'hr_payroll.' || p.action, p.label);
      END;
    END IF;
  END LOOP;
END $$;

-- ===================================================================================== --
-- 2. Settings (one row per company)
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.hr_payroll_settings (
  company_id                      uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  default_pay_frequency           text NOT NULL DEFAULT 'monthly' CHECK (default_pay_frequency IN ('monthly', 'weekly')),
  pay_day                         smallint NOT NULL DEFAULT 28 CHECK (pay_day BETWEEN 1 AND 31),
  paye_reference                  text,                     -- employer PAYE reference (e.g. 123/AB45678)
  accounts_office_reference       text,
  employment_allowance            boolean NOT NULL DEFAULT false,
  -- G/L accounts of the payroll journal
  wages_account_id                uuid REFERENCES public.chart_of_accounts(id),  -- DR gross pay
  employer_ni_account_id          uuid REFERENCES public.chart_of_accounts(id),  -- DR employer NI
  employer_pension_account_id     uuid REFERENCES public.chart_of_accounts(id),  -- DR employer pension
  net_pay_account_id              uuid REFERENCES public.chart_of_accounts(id),  -- CR net wages payable
  paye_liability_account_id       uuid REFERENCES public.chart_of_accounts(id),  -- CR HMRC: tax, NI, student loans
  pension_liability_account_id    uuid REFERENCES public.chart_of_accounts(id),  -- CR pension provider
  deductions_account_id           uuid REFERENCES public.chart_of_accounts(id),  -- CR other deductions
  created_at                      timestamptz NOT NULL DEFAULT now(),
  updated_at                      timestamptz NOT NULL DEFAULT now(),
  updated_by                      uuid
);

-- ===================================================================================== --
-- 3. Tax year rates (per company, editable)
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.hr_payroll_tax_years (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id                uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  tax_year                  text NOT NULL CHECK (tax_year ~ '^\d{4}-\d{2}$'),   -- '2026-27' (6 Apr 2026 – 5 Apr 2027)
  personal_allowance        numeric(12,2) NOT NULL DEFAULT 12570,
  allowance_taper_threshold numeric(12,2) NOT NULL DEFAULT 100000,
  -- England, Wales and NI: taxable income band limits (above the allowance) and rates
  basic_rate_limit          numeric(12,2) NOT NULL DEFAULT 37700,
  higher_rate_limit         numeric(12,2) NOT NULL DEFAULT 125140,
  basic_rate                numeric(6,3)  NOT NULL DEFAULT 20,
  higher_rate               numeric(6,3)  NOT NULL DEFAULT 40,
  additional_rate           numeric(6,3)  NOT NULL DEFAULT 45,
  -- Scotland (S codes): [{ "upTo": 3967, "rate": 19 }, …, { "upTo": null, "rate": 48 }]
  scottish_bands            jsonb NOT NULL,
  -- Class 1 NI (annual thresholds, rates in %)
  ni_lower_earnings_limit   numeric(12,2) NOT NULL DEFAULT 6708,
  ni_primary_threshold      numeric(12,2) NOT NULL DEFAULT 12570,
  ni_secondary_threshold    numeric(12,2) NOT NULL DEFAULT 5000,
  ni_upper_earnings_limit   numeric(12,2) NOT NULL DEFAULT 50270,
  ni_upper_secondary_threshold numeric(12,2) NOT NULL DEFAULT 50270,   -- under 21, apprentices, veterans
  ni_freeport_upper_threshold  numeric(12,2) NOT NULL DEFAULT 25000,   -- freeport / investment zone
  ni_employee_main_rate     numeric(6,3) NOT NULL DEFAULT 8,
  ni_employee_reduced_rate  numeric(6,3) NOT NULL DEFAULT 1.85,      -- B, E, I
  ni_employee_deferred_rate numeric(6,3) NOT NULL DEFAULT 2,         -- D, J, L, Z
  ni_employee_upper_rate    numeric(6,3) NOT NULL DEFAULT 2,
  ni_employer_rate          numeric(6,3) NOT NULL DEFAULT 15,
  employment_allowance      numeric(12,2) NOT NULL DEFAULT 10500,
  -- Student loans: { "plan1": 26900, "plan2": 29385, "plan4": 33795, "plan5": 25000 } at 9%; postgraduate at 6%
  student_loan_thresholds   jsonb NOT NULL,
  student_loan_rate         numeric(6,3) NOT NULL DEFAULT 9,
  postgrad_loan_threshold   numeric(12,2) NOT NULL DEFAULT 21000,
  postgrad_loan_rate        numeric(6,3) NOT NULL DEFAULT 6,
  -- Auto-enrolment qualifying earnings
  pension_lower_limit       numeric(12,2) NOT NULL DEFAULT 6240,
  pension_upper_limit       numeric(12,2) NOT NULL DEFAULT 50270,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, tax_year)
);

-- Seed both years for every company that has none yet (HMRC figures)
INSERT INTO public.hr_payroll_tax_years (company_id, tax_year, scottish_bands, student_loan_thresholds, ni_lower_earnings_limit)
SELECT c.id, '2025-26',
       '[{"upTo":2827,"rate":19},{"upTo":14921,"rate":20},{"upTo":31092,"rate":21},{"upTo":62430,"rate":42},{"upTo":125140,"rate":45},{"upTo":null,"rate":48}]'::jsonb,
       '{"plan1":26065,"plan2":28470,"plan4":32745,"plan5":25000}'::jsonb,
       6500
  FROM public.companies c
ON CONFLICT (company_id, tax_year) DO NOTHING;

INSERT INTO public.hr_payroll_tax_years (company_id, tax_year, scottish_bands, student_loan_thresholds)
SELECT c.id, '2026-27',
       '[{"upTo":3967,"rate":19},{"upTo":16956,"rate":20},{"upTo":31092,"rate":21},{"upTo":62430,"rate":42},{"upTo":125140,"rate":45},{"upTo":null,"rate":48}]'::jsonb,
       '{"plan1":26900,"plan2":29385,"plan4":33795,"plan5":25000}'::jsonb
  FROM public.companies c
ON CONFLICT (company_id, tax_year) DO NOTHING;

-- ===================================================================================== --
-- 4. Employee payroll profile (tax code, NI, loans, pension)
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.hr_payroll_employees (
  company_id              uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id             uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  pay_frequency           text NOT NULL DEFAULT 'monthly' CHECK (pay_frequency IN ('monthly', 'weekly')),
  tax_code                text NOT NULL DEFAULT '1257L',
  week1_month1            boolean NOT NULL DEFAULT false,     -- non-cumulative basis
  ni_category             char(1) NOT NULL DEFAULT 'A' CHECK (ni_category IN ('A','B','C','D','E','F','H','I','J','K','L','M','N','S','V','X','Z')),
  is_director             boolean NOT NULL DEFAULT false,
  student_loan_plan       text NOT NULL DEFAULT 'none' CHECK (student_loan_plan IN ('none','plan1','plan2','plan4','plan5')),
  postgrad_loan           boolean NOT NULL DEFAULT false,
  pension_scheme          text NOT NULL DEFAULT 'none' CHECK (pension_scheme IN ('none','relief_at_source','net_pay','salary_sacrifice')),
  pension_basis           text NOT NULL DEFAULT 'qualifying' CHECK (pension_basis IN ('qualifying','total')),
  employee_pension_rate   numeric(6,3),   -- NULL: the employee record's employee_pension_percentage
  employer_pension_rate   numeric(6,3),   -- NULL: the employee record's employer_pension_percentage
  payment_method          text NOT NULL DEFAULT 'bank' CHECK (payment_method IN ('bank','cash','cheque')),
  starter_declaration     char(1) CHECK (starter_declaration IN ('A','B','C')),
  -- Pay and tax from a previous job this tax year (P45)
  previous_pay_ytd        numeric(14,2) NOT NULL DEFAULT 0,
  previous_tax_ytd        numeric(14,2) NOT NULL DEFAULT 0,
  previous_tax_year       text,
  notes                   text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  updated_by              uuid,
  PRIMARY KEY (company_id, employee_id)
);

CREATE INDEX IF NOT EXISTS ix_hr_payroll_employees_employee ON public.hr_payroll_employees (employee_id);

-- ===================================================================================== --
-- 5. Pay elements (allowances, bonuses, overtime, deductions)
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.hr_pay_elements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  code            text NOT NULL,
  name            text NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('earning', 'deduction')),
  calculation     text NOT NULL DEFAULT 'fixed' CHECK (calculation IN ('fixed', 'percent_of_basic', 'hours')),
  default_amount  numeric(14,2) NOT NULL DEFAULT 0,   -- amount, % of basic pay, or hourly rate
  taxable         boolean NOT NULL DEFAULT true,      -- earnings: subject to PAYE; deductions: taken before tax
  niable          boolean NOT NULL DEFAULT true,      -- earnings: subject to NI; deductions: taken before NI
  pensionable     boolean NOT NULL DEFAULT false,
  gl_account_id   uuid REFERENCES public.chart_of_accounts(id),   -- NULL: wages / deductions account of the settings
  is_active       boolean NOT NULL DEFAULT true,
  sort_order      integer NOT NULL DEFAULT 0,
  description     text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  UNIQUE (company_id, code)
);

CREATE INDEX IF NOT EXISTS ix_hr_pay_elements_company ON public.hr_pay_elements (company_id, is_active, sort_order);

-- Elements given to an employee, applied to every pay run in their dates
CREATE TABLE IF NOT EXISTS public.hr_employee_pay_elements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id     uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  pay_element_id  uuid NOT NULL REFERENCES public.hr_pay_elements(id) ON DELETE RESTRICT,
  amount          numeric(14,2) NOT NULL DEFAULT 0,   -- amount, % of basic, or hourly rate (by the element)
  quantity        numeric(10,2),                      -- hours, for 'hours' elements
  start_date      date,
  end_date        date,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS ix_hr_employee_pay_elements ON public.hr_employee_pay_elements (company_id, employee_id);

-- ===================================================================================== --
-- 6. Pay runs
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.hr_pay_runs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  run_no              text NOT NULL,
  pay_frequency       text NOT NULL CHECK (pay_frequency IN ('monthly', 'weekly')),
  period_start        date NOT NULL,
  period_end          date NOT NULL,
  pay_date            date NOT NULL,
  tax_year            text NOT NULL,
  tax_period          smallint NOT NULL CHECK (tax_period BETWEEN 1 AND 56),
  status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  currency            text NOT NULL DEFAULT 'GBP',
  employee_count      integer NOT NULL DEFAULT 0,
  total_gross         numeric(14,2) NOT NULL DEFAULT 0,
  total_tax           numeric(14,2) NOT NULL DEFAULT 0,
  total_employee_ni   numeric(14,2) NOT NULL DEFAULT 0,
  total_employer_ni   numeric(14,2) NOT NULL DEFAULT 0,
  total_employee_pension numeric(14,2) NOT NULL DEFAULT 0,
  total_employer_pension numeric(14,2) NOT NULL DEFAULT 0,
  total_student_loan  numeric(14,2) NOT NULL DEFAULT 0,
  total_other_deductions numeric(14,2) NOT NULL DEFAULT 0,
  total_net           numeric(14,2) NOT NULL DEFAULT 0,
  total_employer_cost numeric(14,2) NOT NULL DEFAULT 0,
  notes               text,
  journal_id          uuid REFERENCES public.journal_entries(id),
  reversal_journal_id uuid REFERENCES public.journal_entries(id),
  calculated_at       timestamptz,
  approved_at         timestamptz,
  approved_by         uuid,
  paid_at             timestamptz,
  paid_by             uuid,
  payment_reference   text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start),
  UNIQUE (company_id, run_no)
);

-- One run per frequency and period
CREATE UNIQUE INDEX IF NOT EXISTS ux_hr_pay_runs_period
  ON public.hr_pay_runs (company_id, pay_frequency, period_start);
CREATE INDEX IF NOT EXISTS ix_hr_pay_runs_list ON public.hr_pay_runs (company_id, pay_date DESC);
CREATE INDEX IF NOT EXISTS ix_hr_pay_runs_tax_year ON public.hr_pay_runs (company_id, tax_year, status);

-- ===================================================================================== --
-- 7. Payslips (one per employee per run; figures and details kept as at the run)
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.hr_payslips (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  pay_run_id          uuid NOT NULL REFERENCES public.hr_pay_runs(id) ON DELETE CASCADE,
  employee_id         uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  employee_code       text,
  employee_name       text NOT NULL,
  department_name     text,
  job_title           text,
  ni_number           text,
  tax_code            text NOT NULL,
  week1_month1        boolean NOT NULL DEFAULT false,
  ni_category         char(1) NOT NULL,
  student_loan_plan   text NOT NULL DEFAULT 'none',
  postgrad_loan       boolean NOT NULL DEFAULT false,
  pension_scheme      text NOT NULL DEFAULT 'none',
  payment_method      text NOT NULL DEFAULT 'bank',
  bank_account_name   text,
  bank_sort_code      text,
  bank_account_no     text,
  annual_salary       numeric(14,2),
  basic_pay           numeric(14,2) NOT NULL DEFAULT 0,
  basic_pay_override  boolean NOT NULL DEFAULT false,   -- typed on the draft (e.g. hourly staff)
  days_worked         numeric(6,2),                      -- part period (starter / leaver)
  days_in_period      numeric(6,2),
  gross_pay           numeric(14,2) NOT NULL DEFAULT 0,
  taxable_pay         numeric(14,2) NOT NULL DEFAULT 0,
  niable_pay          numeric(14,2) NOT NULL DEFAULT 0,
  pensionable_pay     numeric(14,2) NOT NULL DEFAULT 0,
  income_tax          numeric(14,2) NOT NULL DEFAULT 0,
  employee_ni         numeric(14,2) NOT NULL DEFAULT 0,
  employer_ni         numeric(14,2) NOT NULL DEFAULT 0,
  employee_pension    numeric(14,2) NOT NULL DEFAULT 0,
  employer_pension    numeric(14,2) NOT NULL DEFAULT 0,
  student_loan        numeric(14,2) NOT NULL DEFAULT 0,
  postgrad_loan_deduction numeric(14,2) NOT NULL DEFAULT 0,
  other_deductions    numeric(14,2) NOT NULL DEFAULT 0,
  net_pay             numeric(14,2) NOT NULL DEFAULT 0,
  -- Year to date, including this payslip
  ytd_gross           numeric(14,2) NOT NULL DEFAULT 0,
  ytd_taxable         numeric(14,2) NOT NULL DEFAULT 0,
  ytd_tax             numeric(14,2) NOT NULL DEFAULT 0,
  ytd_employee_ni     numeric(14,2) NOT NULL DEFAULT 0,
  ytd_employer_ni     numeric(14,2) NOT NULL DEFAULT 0,
  ytd_employee_pension numeric(14,2) NOT NULL DEFAULT 0,
  ytd_student_loan    numeric(14,2) NOT NULL DEFAULT 0,
  ytd_net             numeric(14,2) NOT NULL DEFAULT 0,
  warnings            text[] NOT NULL DEFAULT '{}',
  notes               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pay_run_id, employee_id)
);

CREATE INDEX IF NOT EXISTS ix_hr_payslips_employee ON public.hr_payslips (company_id, employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_hr_payslips_run ON public.hr_payslips (pay_run_id);

-- Payslip lines: earnings, deductions and the statutory amounts
CREATE TABLE IF NOT EXISTS public.hr_payslip_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  payslip_id      uuid NOT NULL REFERENCES public.hr_payslips(id) ON DELETE CASCADE,
  pay_element_id  uuid REFERENCES public.hr_pay_elements(id) ON DELETE SET NULL,
  source          text NOT NULL DEFAULT 'element' CHECK (source IN ('basic', 'element', 'adhoc', 'statutory')),
  kind            text NOT NULL CHECK (kind IN ('earning', 'deduction', 'employer')),
  code            text NOT NULL,
  name            text NOT NULL,
  quantity        numeric(10,2),
  rate            numeric(14,4),
  amount          numeric(14,2) NOT NULL DEFAULT 0,
  taxable         boolean NOT NULL DEFAULT true,
  niable          boolean NOT NULL DEFAULT true,
  pensionable     boolean NOT NULL DEFAULT false,
  gl_account_id   uuid REFERENCES public.chart_of_accounts(id),
  sort_order      integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_hr_payslip_items_payslip ON public.hr_payslip_items (payslip_id, sort_order);

COMMIT;

-- New companies: the app adds their settings and tax years on first use of Payroll, and
-- their "payroll" number series from ref_modules like every other series.
