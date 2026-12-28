// types/hr/payroll.ts
// HR › Payroll: shapes shared by the API and the pages.

import type {
  NiCategory,
  PayFrequency,
  PensionBasis,
  PensionScheme,
  StudentLoanPlan,
  TaxBand,
} from "@/lib/hr/payroll/paye";

export type { NiCategory, PayFrequency, PensionBasis, PensionScheme, StudentLoanPlan, TaxBand };

export const PAY_RUN_STATUSES = ["draft", "approved", "paid"] as const;
export type PayRunStatus = (typeof PAY_RUN_STATUSES)[number];

export const PAY_FREQUENCIES: PayFrequency[] = ["monthly", "weekly"];

export type PayElementKind = "earning" | "deduction";
export type PayElementCalculation = "fixed" | "percent_of_basic" | "hours";

export type PayrollSettings = {
  default_pay_frequency: PayFrequency;
  pay_day: number;
  paye_reference: string | null;
  accounts_office_reference: string | null;
  employment_allowance: boolean;
  wages_account_id: string | null;
  employer_ni_account_id: string | null;
  employer_pension_account_id: string | null;
  net_pay_account_id: string | null;
  paye_liability_account_id: string | null;
  pension_liability_account_id: string | null;
  deductions_account_id: string | null;
};

export const PAYROLL_ACCOUNT_KEYS = [
  "wages_account_id",
  "employer_ni_account_id",
  "employer_pension_account_id",
  "net_pay_account_id",
  "paye_liability_account_id",
  "pension_liability_account_id",
  "deductions_account_id",
] as const;
export type PayrollAccountKey = (typeof PAYROLL_ACCOUNT_KEYS)[number];

export type PayrollAccountRef = { id: string; code: string; name: string };

export type PayrollTaxYear = {
  id: string;
  tax_year: string;
  personal_allowance: number;
  basic_rate_limit: number;
  higher_rate_limit: number;
  basic_rate: number;
  higher_rate: number;
  additional_rate: number;
  scottish_bands: TaxBand[];
  ni_lower_earnings_limit: number;
  ni_primary_threshold: number;
  ni_secondary_threshold: number;
  ni_upper_earnings_limit: number;
  ni_upper_secondary_threshold: number;
  ni_freeport_upper_threshold: number;
  ni_employee_main_rate: number;
  ni_employee_reduced_rate: number;
  ni_employee_deferred_rate: number;
  ni_employee_upper_rate: number;
  ni_employer_rate: number;
  employment_allowance: number;
  student_loan_thresholds: Partial<Record<Exclude<StudentLoanPlan, "none">, number>>;
  student_loan_rate: number;
  postgrad_loan_threshold: number;
  postgrad_loan_rate: number;
  pension_lower_limit: number;
  pension_upper_limit: number;
};

export type PayrollOptions = {
  settings: PayrollSettings;
  accounts: Partial<Record<PayrollAccountKey, PayrollAccountRef>>;
  taxYears: PayrollTaxYear[];
  elements: PayElement[];
  currency: string;
  /** Accounts still to set before a run can be approved. */
  missingAccounts: PayrollAccountKey[];
};

export type PayElement = {
  id: string;
  code: string;
  name: string;
  kind: PayElementKind;
  calculation: PayElementCalculation;
  default_amount: number;
  taxable: boolean;
  niable: boolean;
  pensionable: boolean;
  gl_account_id: string | null;
  gl_account_code: string | null;
  gl_account_name: string | null;
  is_active: boolean;
  sort_order: number;
  description: string | null;
  employee_count: number;
};

export type PayElementInput = Omit<PayElement, "id" | "gl_account_code" | "gl_account_name" | "employee_count">;

export type EmployeePayElement = {
  id: string;
  pay_element_id: string;
  code: string;
  name: string;
  kind: PayElementKind;
  calculation: PayElementCalculation;
  amount: number;
  quantity: number | null;
  start_date: string | null;
  end_date: string | null;
  notes: string | null;
};

export type EmployeePayElementInput = {
  id?: string;
  pay_element_id: string;
  amount: number;
  quantity: number | null;
  start_date: string | null;
  end_date: string | null;
  notes: string | null;
};

export type PayrollProfile = {
  pay_frequency: PayFrequency;
  tax_code: string;
  week1_month1: boolean;
  ni_category: NiCategory;
  is_director: boolean;
  student_loan_plan: StudentLoanPlan;
  postgrad_loan: boolean;
  pension_scheme: PensionScheme;
  pension_basis: PensionBasis;
  employee_pension_rate: number | null;
  employer_pension_rate: number | null;
  payment_method: "bank" | "cash" | "cheque";
  starter_declaration: "A" | "B" | "C" | null;
  previous_pay_ytd: number;
  previous_tax_ytd: number;
  previous_tax_year: string | null;
  notes: string | null;
};

export type PayrollEmployeeRow = {
  id: string;
  employee_code: string | null;
  name: string;
  department_name: string | null;
  job_title: string | null;
  status: string;
  payroll_enabled: boolean;
  has_profile: boolean;
  pay_frequency: PayFrequency;
  tax_code: string;
  ni_category: string;
  pension_scheme: PensionScheme;
  annual_salary: number | null;
  salary_frequency: string | null;
  last_net_pay: number | null;
  last_pay_date: string | null;
  ytd_gross: number;
};

export type PayrollEmployeePage = { rows: PayrollEmployeeRow[]; total: number };

export type PayrollEmployeeDetail = {
  employee: {
    id: string;
    employee_code: string | null;
    name: string;
    department_name: string | null;
    job_title: string | null;
    status: string;
    payroll_enabled: boolean;
    national_insurance_no: string | null;
    basic_salary: number | null;
    salary_frequency: string | null;
    salary_currency: string | null;
    employee_pension_percentage: number | null;
    employer_pension_percentage: number | null;
    hire_date: string | null;
    termination_date: string | null;
    bank_account_name: string | null;
    bank_sort_code: string | null;
    bank_account_no: string | null;
  };
  profile: PayrollProfile;
  has_profile: boolean;
  elements: EmployeePayElement[];
  payslips: PayslipSummary[];
  ytd: { tax_year: string; gross: number; tax: number; employee_ni: number; net: number };
};

export type PayRun = {
  id: string;
  run_no: string;
  pay_frequency: PayFrequency;
  period_start: string;
  period_end: string;
  pay_date: string;
  tax_year: string;
  tax_period: number;
  status: PayRunStatus;
  currency: string;
  employee_count: number;
  total_gross: number;
  total_tax: number;
  total_employee_ni: number;
  total_employer_ni: number;
  total_employee_pension: number;
  total_employer_pension: number;
  total_student_loan: number;
  total_other_deductions: number;
  total_net: number;
  total_employer_cost: number;
  notes: string | null;
  journal_id: string | null;
  journal_no: string | null;
  reversal_journal_id: string | null;
  calculated_at: string | null;
  approved_at: string | null;
  approved_by_name: string | null;
  paid_at: string | null;
  paid_by_name: string | null;
  payment_reference: string | null;
  created_at: string;
  created_by_name: string | null;
  warning_count: number;
};

export type PayRunPage = { rows: PayRun[]; total: number };

export type PayslipSummary = {
  id: string;
  pay_run_id: string;
  run_no: string;
  run_status: PayRunStatus;
  pay_date: string;
  period_start: string;
  period_end: string;
  tax_period: number;
  pay_frequency: PayFrequency;
  employee_id: string;
  employee_code: string | null;
  employee_name: string;
  department_name: string | null;
  tax_code: string;
  ni_category: string;
  gross_pay: number;
  income_tax: number;
  employee_ni: number;
  employee_pension: number;
  student_loan: number;
  other_deductions: number;
  net_pay: number;
  employer_ni: number;
  employer_pension: number;
  warnings: string[];
};

export type PayslipItem = {
  id: string;
  pay_element_id: string | null;
  source: "basic" | "element" | "adhoc" | "statutory";
  kind: "earning" | "deduction" | "employer";
  code: string;
  name: string;
  quantity: number | null;
  rate: number | null;
  amount: number;
  taxable: boolean;
  niable: boolean;
  pensionable: boolean;
};

export type Payslip = PayslipSummary & {
  job_title: string | null;
  ni_number: string | null;
  week1_month1: boolean;
  student_loan_plan: StudentLoanPlan;
  postgrad_loan: boolean;
  pension_scheme: PensionScheme;
  payment_method: string;
  bank_account_name: string | null;
  bank_sort_code: string | null;
  bank_account_no: string | null;
  annual_salary: number | null;
  basic_pay: number;
  basic_pay_override: boolean;
  days_worked: number | null;
  days_in_period: number | null;
  taxable_pay: number;
  niable_pay: number;
  pensionable_pay: number;
  postgrad_loan_deduction: number;
  ytd_gross: number;
  ytd_taxable: number;
  ytd_tax: number;
  ytd_employee_ni: number;
  ytd_employer_ni: number;
  ytd_employee_pension: number;
  ytd_student_loan: number;
  ytd_net: number;
  notes: string | null;
  items: PayslipItem[];
  company: { name: string; paye_reference: string | null; currency: string };
};

export type PayRunDetail = { run: PayRun; payslips: PayslipSummary[] };

export type PayslipEditInput = {
  basic_pay: number | null;
  notes: string | null;
  /** Ad-hoc lines of this payslip only (bonus, overtime, a one-off deduction…). */
  adhoc: {
    pay_element_id: string | null;
    kind: "earning" | "deduction";
    name: string;
    quantity: number | null;
    rate: number | null;
    amount: number;
    taxable: boolean;
    niable: boolean;
    pensionable: boolean;
  }[];
};

export type PayrollSummary = {
  taxYear: string;
  currency: string;
  employeesOnPayroll: number;
  employeesWithoutProfile: number;
  lastRun: PayRun | null;
  nextPayDate: string | null;
  draftRuns: number;
  approvedRuns: number;
  ytd: { gross: number; net: number; tax: number; employee_ni: number; employer_ni: number; pension: number; employer_cost: number };
  /** Per tax month 1–12: gross, net and employer cost of approved and paid runs. */
  trend: { gross: number[]; net: number[]; employer_cost: number[]; lastYearGross: number[] };
  breakdown: { name: string; amount: number }[];
  departments: { name: string; gross: number; employees: number }[];
  missingAccounts: string[];
};
