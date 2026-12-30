// types/hr/payroll.ts
// HR › Payroll (UK, manual entry): shapes shared by the API and the page.
//
// Figures come from the company's payroll provider: nothing here works out PAYE or NI.
// A payroll period is stored as a pay run (hr_pay_runs) and each employee's figures as a
// payslip (hr_payslips).

export const PAY_RUN_STATUSES = ["draft", "approved", "paid"] as const;
/** draft: figures can be changed · approved: posted to the G/L (shown as "Posted") · paid: older runs only */
export type PayRunStatus = (typeof PAY_RUN_STATUSES)[number];

export type PayFrequency = "monthly" | "weekly";
export const PAY_FREQUENCIES: PayFrequency[] = ["monthly", "weekly"];

export type PayrollAccountRef = { id: string; code: string; name: string };

/* ---------------------------------------------------------------- setup */

export const PAYROLL_ACCOUNT_KEYS = [
  "wages_account_id",
  "employer_ni_account_id",
  "employer_pension_account_id",
  "paye_liability_account_id",
  "ni_liability_account_id",
  "pension_liability_account_id",
  "deductions_account_id",
  "net_pay_account_id",
] as const;
export type PayrollAccountKey = (typeof PAYROLL_ACCOUNT_KEYS)[number];

export type PayrollSettings = {
  default_pay_frequency: PayFrequency;
  /** Usual pay day of the month (1–31; the last day when the month is shorter). */
  pay_day: number;
  paye_reference: string | null;
  accounts_office_reference: string | null;
} & Record<PayrollAccountKey, string | null>;

export type PayrollSettingsPage = {
  settings: PayrollSettings;
  accounts: Partial<Record<PayrollAccountKey, PayrollAccountRef>>;
};

/* ---------------------------------------------------------------- entries */

/** The figures typed (or imported) for one employee. Net pay is worked out from them. */
export const PAYROLL_FIGURES = ["gross_pay", "employee_ni", "income_tax", "other_deductions", "employer_ni", "employer_pension"] as const;
export type PayrollFigure = (typeof PAYROLL_FIGURES)[number];

export const PAYROLL_FIGURE_LABELS: Record<PayrollFigure, string> = {
  gross_pay: "Gross Salary",
  employee_ni: "Employee NI",
  income_tax: "PAYE Tax",
  other_deductions: "Other Deductions",
  employer_ni: "Employer NI",
  employer_pension: "Employer Pension",
};

export type PayrollEntry = {
  id: string;
  employee_id: string;
  employee_code: string | null;
  employee_name: string;
  department_name: string | null;
  job_title: string | null;
  email: string | null;
  net_pay: number;
  /** Older runs only (the earlier calculator): employee pension and student loans, shown and posted as they are. */
  legacy_deductions: number;
  notes: string | null;
  emailed_at: string | null;
} & Record<PayrollFigure, number>;

export type PayrollTotals = {
  employees: number;
  deductions: number;
  net_pay: number;
  employer_cost: number;
  /** Gross pay plus employer NI and pension. */
  total_cost: number;
} & Record<PayrollFigure, number>;

export type PayrollJournalLine = {
  key: PayrollAccountKey;
  label: string;
  account: PayrollAccountRef | null;
  /** Debit positive, credit negative. */
  amount: number;
};

export type PayrollJournalPreview = {
  lines: PayrollJournalLine[];
  /** Accounts needed for these figures but not set in Payroll Setup. */
  missing: string[];
  balanced: boolean;
};

export type PayrollPeriod = {
  id: string;
  run_no: string;
  pay_frequency: PayFrequency;
  period_start: string;
  period_end: string;
  pay_date: string;
  tax_year: string;
  tax_period: number;
  status: PayRunStatus;
  notes: string | null;
  journal_id: string | null;
  journal_no: string | null;
  posted_at: string | null;
  posted_by_name: string | null;
  payslips_generated_at: string | null;
  payslips_emailed_at: string | null;
  currency: string;
};

export type PayrollPeriodDetail = PayrollPeriod & {
  entries: PayrollEntry[];
  totals: PayrollTotals;
  journal: PayrollJournalPreview;
};

export type PayrollPeriodSummary = Pick<PayrollPeriod, "id" | "run_no" | "pay_frequency" | "period_start" | "period_end" | "pay_date" | "status"> & {
  employees: number;
  net_pay: number;
};

/** GET /api/hr/payroll/periods: the period for a frequency and start date, or what a new one would be. */
export type PayrollPeriodLookup = {
  period: PayrollPeriodDetail | null;
  defaults: { pay_frequency: PayFrequency; period_start: string; period_end: string; pay_date: string };
  recent: PayrollPeriodSummary[];
  currency: string;
  /** The latest period of the same frequency before this one, to copy figures from. */
  previous: PayrollPeriodSummary | null;
};

export type PayrollEmployeeOption = {
  id: string;
  employee_code: string | null;
  name: string;
  department_name: string | null;
  email: string | null;
};

/** A row of an imported provider file, matched to an employee by employee number. */
export type PayrollImportRow = { employee_code: string } & Partial<Record<PayrollFigure, number>>;

export type PayrollImportResult = { updated: number; added: number; unmatched: string[] };

/* ---------------------------------------------------------------- payslips */

export type PayslipSummary = {
  id: string;
  pay_run_id: string;
  run_no: string;
  period_start: string;
  period_end: string;
  pay_date: string;
  pay_frequency: PayFrequency;
  employee_id: string;
  employee_code: string | null;
  employee_name: string;
  gross_pay: number;
  income_tax: number;
  employee_ni: number;
  other_deductions: number;
  net_pay: number;
  employer_ni: number;
  employer_pension: number;
};
