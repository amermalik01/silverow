// lib/services/hr/payroll/pay-run.service.ts
//
// Pay runs: Draft → Approved → Paid.
//   * Creating a run adds a payslip for everyone on payroll in the period (payroll switched on,
//     their pay frequency, started before the period ends, not left before it starts).
//   * While a draft, payslips are recalculated from the employee's salary, pay elements,
//     payroll profile and year-to-date figures; HR can type the basic pay and add one-off lines.
//   * Approving recalculates, locks the figures and posts the payroll journal. Nobody but an
//     admin approves a run with their own payslip in it.
//   * Reopening an approved run posts the reversing journal; "paid" can be undone back to approved.

import type { PoolClient } from "pg";

import { pool, runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import {
  basicPayForPeriod,
  calculatePayslip,
  parseTaxCode,
  round2,
  taxPeriodOf,
  taxYearOf,
  type NiCategory,
  type PayFrequency,
  type PayslipLineInput,
  type PensionBasis,
  type PensionScheme,
  type StudentLoanPlan,
  type TaxYearRates,
} from "@/lib/hr/payroll/paye";
import type { PayRun, PayRunDetail, PayRunPage, PayslipEditInput } from "@/types/hr/payroll";

import { EMPLOYEE_NAME, withTransaction } from "../hr-scope";
import { PayrollError, assertCompanyWide, companyCurrency, ensureCompanyPayroll, num, numOrNull } from "./payroll-common";
import { postPayRunJournal, reversePayRunJournal } from "./payroll-gl";
import { PayrollSettingsService } from "./payroll-settings.service";
import { PAYSLIP_SUMMARY_SELECT, toPayslipSummary } from "./payslip.service";

/* ------------------------------------------------------------------ */
/* Reading                                                              */
/* ------------------------------------------------------------------ */

const RUN_SELECT = `
  SELECT r.id::text AS id, r.run_no, r.pay_frequency, to_char(r.period_start, 'YYYY-MM-DD') AS period_start,
         to_char(r.period_end, 'YYYY-MM-DD') AS period_end, to_char(r.pay_date, 'YYYY-MM-DD') AS pay_date,
         r.tax_year, r.tax_period, r.status, r.currency, r.employee_count, r.total_gross, r.total_tax, r.total_employee_ni,
         r.total_employer_ni, r.total_employee_pension, r.total_employer_pension, r.total_student_loan,
         r.total_other_deductions, r.total_net, r.total_employer_cost, r.notes, r.journal_id::text AS journal_id,
         je.entry_no AS journal_no, r.reversal_journal_id::text AS reversal_journal_id, r.calculated_at, r.approved_at,
         ua.name AS approved_by_name, r.paid_at, up.name AS paid_by_name, r.payment_reference, r.created_at,
         uc.name AS created_by_name,
         (SELECT COUNT(*)::int FROM hr_payslips p WHERE p.pay_run_id = r.id AND cardinality(p.warnings) > 0) AS warning_count
    FROM hr_pay_runs r
    LEFT JOIN journal_entries je ON je.id = r.journal_id AND je.company_id = r.company_id
    LEFT JOIN users ua ON ua.id = r.approved_by
    LEFT JOIN users up ON up.id = r.paid_by
    LEFT JOIN users uc ON uc.id = r.created_by`;

const RUN_MONEY = [
  "employee_count",
  "tax_period",
  "total_gross",
  "total_tax",
  "total_employee_ni",
  "total_employer_ni",
  "total_employee_pension",
  "total_employer_pension",
  "total_student_loan",
  "total_other_deductions",
  "total_net",
  "total_employer_cost",
  "warning_count",
] as const;

export const toRun = (r: Record<string, unknown>): PayRun => {
  const out: Record<string, unknown> = { ...r };
  for (const k of RUN_MONEY) out[k] = num(r[k]);
  return out as PayRun;
};

export const PAY_RUN_COLUMNS = [
  "run_no",
  "pay_frequency",
  "period",
  "pay_date",
  "tax_period",
  "employee_count",
  "total_gross",
  "total_net",
  "total_employer_cost",
  "status",
] as const;
export type PayRunColumn = (typeof PAY_RUN_COLUMNS)[number];

const RUN_COLUMN_SQL: Record<PayRunColumn, string> = {
  run_no: "r.run_no",
  pay_frequency: "r.pay_frequency",
  period: "r.period_start",
  pay_date: "r.pay_date",
  tax_period: "r.tax_period",
  employee_count: "r.employee_count",
  total_gross: "r.total_gross",
  total_net: "r.total_net",
  total_employer_cost: "r.total_employer_cost",
  status: "r.status",
};

export type PayRunQuery = {
  search: string;
  tax_year?: string;
  columns: Partial<Record<PayRunColumn, { value?: string; from?: string; to?: string }>>;
  sort: PayRunColumn;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
};

const periodLabel = (start: string, end: string) => `${start} to ${end}`;

/* ------------------------------------------------------------------ */
/* Calculation                                                          */
/* ------------------------------------------------------------------ */

type RunRow = {
  id: string;
  company_id: string;
  run_no: string;
  status: string;
  pay_frequency: PayFrequency;
  period_start: string;
  period_end: string;
  pay_date: string;
  tax_year: string;
  tax_period: number;
  journal_id: string | null;
};

async function lockRun(client: PoolClient, companyId: string, runId: string): Promise<RunRow> {
  const { rows } = await client.query<RunRow>(
    `SELECT id::text AS id, company_id::text AS company_id, run_no, status, pay_frequency,
            to_char(period_start, 'YYYY-MM-DD') AS period_start, to_char(period_end, 'YYYY-MM-DD') AS period_end,
            to_char(pay_date, 'YYYY-MM-DD') AS pay_date, tax_year, tax_period, journal_id::text AS journal_id
       FROM hr_pay_runs WHERE company_id = $1 AND id = $2 FOR UPDATE`,
    [companyId, runId],
  );
  if (!rows.length) throw new PayrollError("This pay run was not found.", 404);
  return rows[0];
}

const draftOnly = (run: RunRow) => {
  if (run.status !== "draft") throw new PayrollError(`${run.run_no} is ${run.status}: reopen it to change it.`, 409);
};

/** Employee, payroll profile and salary as they are now. */
const EMPLOYEE_SQL = `
  SELECT e.id::text AS id, e.employee_code, ${EMPLOYEE_NAME} AS name, d.name AS department_name,
         COALESCE(NULLIF(e.job_title, ''), des.name) AS job_title, e.national_insurance_no, e.basic_salary,
         e.salary_frequency, to_char(e.hire_date, 'YYYY-MM-DD') AS hire_date,
         to_char(e.termination_date, 'YYYY-MM-DD') AS termination_date, e.employee_pension_percentage,
         e.employer_pension_percentage, e.bank_account_name, e.bank_sort_code, e.bank_account_no,
         COALESCE(pe.pay_frequency, ps.default_pay_frequency, 'monthly') AS pay_frequency,
         COALESCE(pe.tax_code, '1257L') AS tax_code, COALESCE(pe.week1_month1, false) AS week1_month1,
         COALESCE(pe.ni_category, 'A') AS ni_category, COALESCE(pe.is_director, false) AS is_director,
         COALESCE(pe.student_loan_plan, 'none') AS student_loan_plan, COALESCE(pe.postgrad_loan, false) AS postgrad_loan,
         COALESCE(pe.pension_scheme, 'none') AS pension_scheme, COALESCE(pe.pension_basis, 'qualifying') AS pension_basis,
         pe.employee_pension_rate, pe.employer_pension_rate, COALESCE(pe.payment_method, 'bank') AS payment_method,
         COALESCE(pe.previous_pay_ytd, 0) AS previous_pay_ytd, COALESCE(pe.previous_tax_ytd, 0) AS previous_tax_ytd,
         pe.previous_tax_year, (pe.employee_id IS NOT NULL) AS has_profile
    FROM employees e
    LEFT JOIN hr_departments d ON d.id = e.department_id
    LEFT JOIN hr_designations des ON des.id = e.designation_id
    LEFT JOIN hr_payroll_employees pe ON pe.company_id = e.company_id AND pe.employee_id = e.id
    LEFT JOIN hr_payroll_settings ps ON ps.company_id = e.company_id`;

type EmployeeRow = Record<string, unknown> & { id: string; name: string };

/** Everyone to pay in a run: payroll on, this frequency, employed during the period. */
async function eligibleEmployees(client: PoolClient, run: RunRow): Promise<EmployeeRow[]> {
  const { rows } = await client.query<EmployeeRow>(
    `${EMPLOYEE_SQL}
     WHERE e.company_id = $1 AND COALESCE(e.payroll_enabled, false)
       AND COALESCE(e.status, 'active') <> 'inactive'
       AND (e.hire_date IS NULL OR e.hire_date <= $3::date)
       AND (e.termination_date IS NULL OR e.termination_date >= $2::date)
       AND COALESCE(pe.pay_frequency, ps.default_pay_frequency, 'monthly') = $4
     ORDER BY e.employee_code`,
    [run.company_id, run.period_start, run.period_end, run.pay_frequency],
  );
  return rows;
}

type ItemRow = {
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
  pay_element_id: string | null;
  gl_account_id: string | null;
};

/** Recalculates one draft payslip from the current employee, elements and year to date. */
async function calculatePayslipRow(
  client: PoolClient,
  run: RunRow,
  rates: { rates: TaxYearRates; exact: boolean },
  payslipId: string,
): Promise<void> {
  const { rows: ps } = await client.query(
    `SELECT id, employee_id::text AS employee_id, basic_pay, basic_pay_override FROM hr_payslips WHERE id = $1 AND company_id = $2`,
    [payslipId, run.company_id],
  );
  const slip = ps[0];
  if (!slip) return;
  const { rows: er } = await client.query<EmployeeRow>(`${EMPLOYEE_SQL} WHERE e.company_id = $1 AND e.id = $2`, [
    run.company_id,
    slip.employee_id,
  ]);
  const e = er[0];
  if (!e) throw new PayrollError("An employee on this pay run no longer exists.", 409);

  const warnings: string[] = [];
  if (!rates.exact) warnings.push(`Rates for ${run.tax_year} aren't set up: the latest earlier tax year was used.`);
  if (!e.has_profile) warnings.push("No payroll profile yet: tax code 1257L and NI letter A were used.");
  if (!e.national_insurance_no) warnings.push("No National Insurance number on the employee record.");
  if (e.is_director) warnings.push("Director: NI is worked out per period here, not on the annual director's method.");
  if (!parseTaxCode(String(e.tax_code))) warnings.push(`Tax code "${e.tax_code}" isn't valid.`);

  // Basic pay
  const basic = basicPayForPeriod({
    salary: num(e.basic_salary),
    salaryFrequency: e.salary_frequency as string,
    frequency: run.pay_frequency,
    periodStart: run.period_start,
    periodEnd: run.period_end,
    hireDate: e.hire_date as string | null,
    leaveDate: e.termination_date as string | null,
  });
  const override = Boolean(slip.basic_pay_override);
  const basicAmount = override ? num(slip.basic_pay) : basic.amount;
  if (!override && basic.warning) warnings.push(basic.warning);
  const part = !override && basic.daysWorked < basic.daysInPeriod;

  const items: ItemRow[] = [
    {
      source: "basic",
      kind: "earning",
      code: "BASIC",
      name: part ? `Basic pay (${basic.daysWorked} of ${basic.daysInPeriod} days)` : "Basic pay",
      quantity: null,
      rate: null,
      amount: round2(basicAmount),
      taxable: true,
      niable: true,
      pensionable: true,
      pay_element_id: null,
      gl_account_id: null,
    },
  ];

  // The employee's pay elements in the period
  const { rows: els } = await client.query(
    `SELECT pe.id::text AS pay_element_id, pe.code, pe.name, pe.kind, pe.calculation, pe.default_amount, pe.taxable, pe.niable,
            pe.pensionable, pe.gl_account_id::text AS gl_account_id, epe.amount, epe.quantity
       FROM hr_employee_pay_elements epe
       JOIN hr_pay_elements pe ON pe.id = epe.pay_element_id AND pe.company_id = epe.company_id
      WHERE epe.company_id = $1 AND epe.employee_id = $2 AND pe.is_active
        AND (epe.start_date IS NULL OR epe.start_date <= $4::date)
        AND (epe.end_date IS NULL OR epe.end_date >= $3::date)
      ORDER BY pe.kind, pe.sort_order, pe.name`,
    [run.company_id, e.id, run.period_start, run.period_end],
  );
  for (const el of els) {
    const value = num(el.amount) || num(el.default_amount);
    let amount = value;
    let quantity: number | null = null;
    let rate: number | null = null;
    if (el.calculation === "percent_of_basic") {
      amount = (basicAmount * value) / 100;
      rate = value;
    } else if (el.calculation === "hours") {
      quantity = num(el.quantity);
      rate = value;
      amount = quantity * value;
    }
    if (!amount) continue;
    items.push({
      source: "element",
      kind: el.kind,
      code: el.code,
      name: el.name,
      quantity,
      rate,
      amount: round2(amount),
      taxable: el.taxable,
      niable: el.niable,
      pensionable: el.pensionable,
      pay_element_id: el.pay_element_id,
      gl_account_id: el.gl_account_id,
    });
  }

  // One-off lines typed on this payslip are kept
  const { rows: adhoc } = await client.query(
    `SELECT source, kind, code, name, quantity, rate, amount, taxable, niable, pensionable, pay_element_id::text AS pay_element_id,
            gl_account_id::text AS gl_account_id
       FROM hr_payslip_items WHERE payslip_id = $1 AND company_id = $2 AND source = 'adhoc' ORDER BY sort_order`,
    [payslipId, run.company_id],
  );
  for (const a of adhoc) items.push({ ...a, amount: num(a.amount), quantity: numOrNull(a.quantity), rate: numOrNull(a.rate) });

  // Year to date before this run (approved and paid runs of the tax year, plus a previous job)
  const { rows: ytdRows } = await client.query(
    `SELECT COALESCE(SUM(p.gross_pay), 0) AS gross, COALESCE(SUM(p.taxable_pay), 0) AS taxable,
            COALESCE(SUM(p.income_tax), 0) AS tax, COALESCE(SUM(p.employee_ni), 0) AS ee_ni,
            COALESCE(SUM(p.employer_ni), 0) AS er_ni, COALESCE(SUM(p.employee_pension), 0) AS ee_pension,
            COALESCE(SUM(p.student_loan + p.postgrad_loan_deduction), 0) AS loans, COALESCE(SUM(p.net_pay), 0) AS net
       FROM hr_payslips p JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
      WHERE p.company_id = $1 AND p.employee_id = $2 AND r.tax_year = $3 AND r.id <> $4
        AND r.status IN ('approved', 'paid') AND r.pay_date <= $5::date`,
    [run.company_id, e.id, run.tax_year, run.id, run.pay_date],
  );
  const ytd = ytdRows[0];
  const prevJob = e.previous_tax_year === run.tax_year;
  const taxablePayToDate = num(ytd.taxable) + (prevJob ? num(e.previous_pay_ytd) : 0);
  const taxPaidToDate = num(ytd.tax) + (prevJob ? num(e.previous_tax_ytd) : 0);

  const scheme = e.pension_scheme as PensionScheme;
  const eeRate = numOrNull(e.employee_pension_rate) ?? num(e.employee_pension_percentage);
  const erRate = numOrNull(e.employer_pension_rate) ?? num(e.employer_pension_percentage);
  if (scheme !== "none" && !eeRate && !erRate) warnings.push("In a pension scheme but no contribution rates are set.");

  const lines: PayslipLineInput[] = items.map((i) => ({
    kind: i.kind === "deduction" ? "deduction" : "earning",
    amount: i.amount,
    taxable: i.taxable,
    niable: i.niable,
    pensionable: i.pensionable,
  }));

  const result = calculatePayslip(
    {
      frequency: run.pay_frequency,
      period: run.tax_period,
      taxCode: String(e.tax_code),
      week1Month1: Boolean(e.week1_month1),
      niCategory: String(e.ni_category).trim() as NiCategory,
      studentLoanPlan: e.student_loan_plan as StudentLoanPlan,
      postgradLoan: Boolean(e.postgrad_loan),
      pensionScheme: scheme,
      pensionBasis: e.pension_basis as PensionBasis,
      employeePensionRate: eeRate,
      employerPensionRate: erRate,
      lines,
      taxablePayToDate,
      taxPaidToDate,
    },
    rates.rates,
  );
  warnings.push(...result.warnings);

  // Statutory lines, for the payslip
  const stat = (kind: ItemRow["kind"], code: string, name: string, amount: number): ItemRow | null =>
    amount
      ? { source: "statutory", kind, code, name, quantity: null, rate: null, amount, taxable: false, niable: false, pensionable: false, pay_element_id: null, gl_account_id: null }
      : null;
  const statutory = [
    result.salarySacrifice ? stat("earning", "PEN_SS", "Pension (salary sacrifice)", -result.salarySacrifice) : null,
    stat("deduction", "PAYE", "Income tax (PAYE)", result.incomeTax),
    stat("deduction", "NI", `National Insurance (${String(e.ni_category).trim()})`, result.employeeNi),
    stat("deduction", "PENSION", scheme === "relief_at_source" ? "Pension (relief at source)" : "Pension", result.employeePension),
    stat("deduction", "SL", `Student loan (${String(e.student_loan_plan).replace("plan", "Plan ")})`, result.studentLoan),
    stat("deduction", "PGL", "Postgraduate loan", result.postgradLoan),
    stat("employer", "ER_NI", "Employer NI", result.employerNi),
    stat("employer", "ER_PENSION", "Employer pension", result.employerPension),
  ].filter((i): i is ItemRow => Boolean(i));

  await client.query(`DELETE FROM hr_payslip_items WHERE payslip_id = $1 AND company_id = $2`, [payslipId, run.company_id]);
  const all = [...items, ...statutory];
  if (all.length) {
    const values: unknown[] = [];
    const tuples = all.map((i, n) => {
      values.push(run.company_id, payslipId, i.pay_element_id, i.source, i.kind, i.code, i.name, i.quantity, i.rate, i.amount, i.taxable, i.niable, i.pensionable, i.gl_account_id, n);
      const b = n * 15;
      return `(${Array.from({ length: 15 }, (_, k) => `$${b + k + 1}`).join(", ")})`;
    });
    await client.query(
      `INSERT INTO hr_payslip_items (company_id, payslip_id, pay_element_id, source, kind, code, name, quantity, rate, amount,
                                     taxable, niable, pensionable, gl_account_id, sort_order)
       VALUES ${tuples.join(", ")}`,
      values,
    );
  }

  const annual = (() => {
    const per = String(e.salary_frequency || "Yearly").toLowerCase();
    const s = num(e.basic_salary);
    if (per === "monthly") return s * 12;
    if (per === "weekly") return s * 52;
    if (per === "hourly") return null;
    return s;
  })();

  await client.query(
    `UPDATE hr_payslips SET
        employee_code = $3, employee_name = $4, department_name = $5, job_title = $6, ni_number = $7, tax_code = $8,
        week1_month1 = $9, ni_category = $10, student_loan_plan = $11, postgrad_loan = $12, pension_scheme = $13,
        payment_method = $14, bank_account_name = $15, bank_sort_code = $16, bank_account_no = $17, annual_salary = $18,
        basic_pay = $19, days_worked = $20, days_in_period = $21, gross_pay = $22, taxable_pay = $23, niable_pay = $24,
        pensionable_pay = $25, income_tax = $26, employee_ni = $27, employer_ni = $28, employee_pension = $29,
        employer_pension = $30, student_loan = $31, postgrad_loan_deduction = $32, other_deductions = $33, net_pay = $34,
        ytd_gross = $35, ytd_taxable = $36, ytd_tax = $37, ytd_employee_ni = $38, ytd_employer_ni = $39,
        ytd_employee_pension = $40, ytd_student_loan = $41, ytd_net = $42, warnings = $43, updated_at = now()
      WHERE id = $1 AND company_id = $2`,
    [
      payslipId,
      run.company_id,
      e.employee_code ?? null,
      e.name,
      e.department_name ?? null,
      e.job_title ?? null,
      e.national_insurance_no ?? null,
      String(e.tax_code),
      Boolean(e.week1_month1),
      String(e.ni_category).trim(),
      e.student_loan_plan,
      Boolean(e.postgrad_loan),
      scheme,
      e.payment_method,
      e.bank_account_name ?? null,
      e.bank_sort_code ?? null,
      e.bank_account_no ?? null,
      annual,
      round2(basicAmount),
      override ? null : basic.daysWorked,
      override ? null : basic.daysInPeriod,
      result.grossPay,
      result.taxablePay,
      result.niablePay,
      result.pensionablePay,
      result.incomeTax,
      result.employeeNi,
      result.employerNi,
      result.employeePension,
      result.employerPension,
      result.studentLoan,
      result.postgradLoan,
      result.otherDeductions,
      result.netPay,
      round2(num(ytd.gross) + (prevJob ? num(e.previous_pay_ytd) : 0) + result.grossPay),
      round2(taxablePayToDate + result.taxablePay),
      round2(taxPaidToDate + result.incomeTax),
      round2(num(ytd.ee_ni) + result.employeeNi),
      round2(num(ytd.er_ni) + result.employerNi),
      round2(num(ytd.ee_pension) + result.employeePension),
      round2(num(ytd.loans) + result.studentLoan + result.postgradLoan),
      round2(num(ytd.net) + result.netPay),
      warnings,
    ],
  );
}

async function refreshTotals(client: PoolClient, run: RunRow): Promise<void> {
  await client.query(
    `UPDATE hr_pay_runs r SET
        employee_count = t.n, total_gross = t.gross, total_tax = t.tax, total_employee_ni = t.ee_ni,
        total_employer_ni = t.er_ni, total_employee_pension = t.ee_pen, total_employer_pension = t.er_pen,
        total_student_loan = t.loans, total_other_deductions = t.other, total_net = t.net,
        total_employer_cost = t.gross + t.er_ni + t.er_pen, calculated_at = now(), updated_at = now()
       FROM (SELECT COUNT(*)::int AS n, COALESCE(SUM(gross_pay), 0) AS gross, COALESCE(SUM(income_tax), 0) AS tax,
                    COALESCE(SUM(employee_ni), 0) AS ee_ni, COALESCE(SUM(employer_ni), 0) AS er_ni,
                    COALESCE(SUM(employee_pension), 0) AS ee_pen, COALESCE(SUM(employer_pension), 0) AS er_pen,
                    COALESCE(SUM(student_loan + postgrad_loan_deduction), 0) AS loans,
                    COALESCE(SUM(other_deductions), 0) AS other, COALESCE(SUM(net_pay), 0) AS net
               FROM hr_payslips WHERE pay_run_id = $1 AND company_id = $2) t
      WHERE r.id = $1 AND r.company_id = $2`,
    [run.id, run.company_id],
  );
}

async function recalculate(client: PoolClient, run: RunRow, payslipIds?: string[]): Promise<void> {
  const rates = await PayrollSettingsService.rates(client, run.company_id, run.tax_year);
  const { rows } = await client.query<{ id: string }>(
    `SELECT id::text AS id FROM hr_payslips WHERE pay_run_id = $1 AND company_id = $2 ${payslipIds ? "AND id = ANY($3::uuid[])" : ""}`,
    payslipIds ? [run.id, run.company_id, payslipIds] : [run.id, run.company_id],
  );
  for (const r of rows) await calculatePayslipRow(client, run, rates, r.id);
  await refreshTotals(client, run);
}

async function insertPayslips(client: PoolClient, run: RunRow, employees: EmployeeRow[]): Promise<string[]> {
  const ids: string[] = [];
  for (const e of employees) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO hr_payslips (company_id, pay_run_id, employee_id, employee_code, employee_name, tax_code, ni_category)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (pay_run_id, employee_id) DO NOTHING
       RETURNING id::text AS id`,
      [run.company_id, run.id, e.id, e.employee_code ?? null, e.name, String(e.tax_code), String(e.ni_category).trim()],
    );
    if (rows[0]) ids.push(rows[0].id);
  }
  return ids;
}

/* ------------------------------------------------------------------ */
/* Service                                                              */
/* ------------------------------------------------------------------ */

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (d: Date) => d.toISOString().slice(0, 10);

export class PayRunService {
  static async list(ctx: AuthContext, q: PayRunQuery): Promise<PayRunPage> {
    await ensureCompanyPayroll(ctx.companyId);
    const params: unknown[] = [ctx.companyId];
    const where = ["r.company_id = $1"];
    const add = (sql: (n: number) => string, v: unknown) => {
      params.push(v);
      where.push(sql(params.length));
    };
    if (q.tax_year) add((n) => `r.tax_year = $${n}`, q.tax_year);
    if (q.search) add((n) => `(r.run_no ILIKE $${n} OR r.notes ILIKE $${n})`, `%${q.search}%`);
    for (const key of PAY_RUN_COLUMNS) {
      const f = q.columns[key];
      if (!f) continue;
      const sql = RUN_COLUMN_SQL[key];
      if (key === "pay_date" || key === "period") {
        if (f.from) add((n) => `${sql} >= $${n}::date`, f.from);
        if (f.to) add((n) => `${sql} <= $${n}::date`, f.to);
      } else if (["employee_count", "total_gross", "total_net", "total_employer_cost", "tax_period"].includes(key)) {
        if (f.from) add((n) => `${sql} >= $${n}::numeric`, f.from);
        if (f.to) add((n) => `${sql} <= $${n}::numeric`, f.to);
        if (f.value) add((n) => `${sql} = $${n}::numeric`, f.value);
      } else if (f.value) {
        if (key === "status" || key === "pay_frequency") add((n) => `${sql} = $${n}`, f.value);
        else add((n) => `${sql} ILIKE $${n}`, `%${f.value}%`);
      }
    }
    const filter = `WHERE ${where.join(" AND ")}`;
    const [rows, count] = await Promise.all([
      runQuery(
        `${RUN_SELECT} ${filter} ORDER BY ${RUN_COLUMN_SQL[q.sort]} ${q.dir === "asc" ? "ASC" : "DESC"}, r.created_at DESC
         LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
        params,
      ),
      runQuery<{ total: number }>(`SELECT COUNT(*)::int AS total FROM hr_pay_runs r ${filter}`, params),
    ]);
    return { rows: rows.rows.map(toRun), total: count.rows[0]?.total ?? 0 };
  }

  static async get(ctx: AuthContext, id: string): Promise<PayRunDetail> {
    const { rows } = await runQuery(`${RUN_SELECT} WHERE r.company_id = $1 AND r.id = $2`, [ctx.companyId, id]);
    if (!rows.length) throw new PayrollError("This pay run was not found.", 404);
    const slips = await runQuery(
      `SELECT ${PAYSLIP_SUMMARY_SELECT}
         FROM hr_payslips p JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
        WHERE p.company_id = $1 AND p.pay_run_id = $2
        ORDER BY p.employee_code NULLS LAST, p.employee_name`,
      [ctx.companyId, id],
    );
    return { run: toRun(rows[0]), payslips: slips.rows.map(toPayslipSummary) };
  }

  /** The period after the last run of this frequency (or the current month / week). */
  static async suggest(ctx: AuthContext, frequency: PayFrequency): Promise<{ period_start: string; period_end: string; pay_date: string }> {
    await ensureCompanyPayroll(ctx.companyId);
    const { rows } = await runQuery<{ period_end: string; pay_day: number }>(
      `SELECT to_char(MAX(r.period_end), 'YYYY-MM-DD') AS period_end, MAX(s.pay_day) AS pay_day
         FROM hr_payroll_settings s LEFT JOIN hr_pay_runs r ON r.company_id = s.company_id AND r.pay_frequency = $2
        WHERE s.company_id = $1`,
      [ctx.companyId, frequency],
    );
    const payDay = num(rows[0]?.pay_day) || 28;
    const today = new Date();
    if (frequency === "monthly") {
      let y = today.getUTCFullYear();
      let m = today.getUTCMonth() + 1;
      if (rows[0]?.period_end) {
        const [py, pm] = rows[0].period_end.split("-").map(Number);
        y = pm === 12 ? py + 1 : py;
        m = pm === 12 ? 1 : pm + 1;
      }
      const mm = String(m).padStart(2, "0");
      const end = lastDay(y, m);
      return { period_start: `${y}-${mm}-01`, period_end: `${y}-${mm}-${end}`, pay_date: `${y}-${mm}-${String(Math.min(payDay, end)).padStart(2, "0")}` };
    }
    const start = rows[0]?.period_end
      ? new Date(Date.parse(`${rows[0].period_end}T00:00:00Z`) + 86_400_000)
      : new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - ((today.getUTCDay() + 6) % 7)));
    const end = new Date(start.getTime() + 6 * 86_400_000);
    const pay = new Date(end.getTime() - 2 * 86_400_000);
    return { period_start: iso(start), period_end: iso(end), pay_date: iso(pay) };
  }

  static async create(
    ctx: AuthContext,
    input: { pay_frequency: PayFrequency; period_start: string; period_end: string; pay_date: string; notes: string | null },
  ): Promise<string> {
    assertCompanyWide(ctx);
    await ensureCompanyPayroll(ctx.companyId);
    if (input.period_end < input.period_start) throw new PayrollError("The period ends before it starts.", 422);
    const currency = await companyCurrency(pool, ctx.companyId);
    try {
      return await withTransaction(async (client) => {
        const overlap = await client.query(
          `SELECT run_no FROM hr_pay_runs WHERE company_id = $1 AND pay_frequency = $2
             AND period_start <= $4::date AND period_end >= $3::date LIMIT 1`,
          [ctx.companyId, input.pay_frequency, input.period_start, input.period_end],
        );
        if (overlap.rows.length) {
          throw new PayrollError(`${overlap.rows[0].run_no} already covers part of this period.`, 409);
        }
        const taxYear = taxYearOf(input.pay_date);
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO hr_pay_runs (company_id, run_no, pay_frequency, period_start, period_end, pay_date, tax_year, tax_period,
                                    currency, notes, created_by)
           VALUES ($1, get_next_sequence($1, 'payroll'), $2, $3, $4, $5, $6, $7, $8, NULLIF($9, ''), $10)
           RETURNING id::text AS id`,
          [
            ctx.companyId,
            input.pay_frequency,
            input.period_start,
            input.period_end,
            input.pay_date,
            taxYear,
            taxPeriodOf(input.pay_date, input.pay_frequency),
            currency,
            input.notes ?? "",
            ctx.userId,
          ],
        );
        const run = await lockRun(client, ctx.companyId, rows[0].id);
        await insertPayslips(client, run, await eligibleEmployees(client, run));
        await recalculate(client, run);
        return run.id;
      });
    } catch (err) {
      if ((err as { code?: string }).code === "23505") throw new PayrollError("There is already a pay run for this period.", 409);
      throw err;
    }
  }

  static async update(ctx: AuthContext, id: string, input: { pay_date?: string; notes?: string | null }): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      if (input.pay_date && input.pay_date !== run.pay_date) {
        draftOnly(run);
        await client.query(`UPDATE hr_pay_runs SET pay_date = $3, tax_year = $4, tax_period = $5, updated_at = now() WHERE id = $1 AND company_id = $2`, [
          id,
          ctx.companyId,
          input.pay_date,
          taxYearOf(input.pay_date),
          taxPeriodOf(input.pay_date, run.pay_frequency),
        ]);
        await recalculate(client, await lockRun(client, ctx.companyId, id));
      }
      if (input.notes !== undefined) {
        await client.query(`UPDATE hr_pay_runs SET notes = NULLIF($3, ''), updated_at = now() WHERE id = $1 AND company_id = $2`, [
          id,
          ctx.companyId,
          input.notes ?? "",
        ]);
      }
    });
  }

  static async remove(ctx: AuthContext, id: string): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      await client.query(`DELETE FROM hr_pay_runs WHERE id = $1 AND company_id = $2`, [id, ctx.companyId]);
    });
  }

  /** Recalculates every payslip; also adds people who became eligible since the run was made. */
  static async calculate(ctx: AuthContext, id: string, addNew = true): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      if (addNew) await insertPayslips(client, run, await eligibleEmployees(client, run));
      await recalculate(client, run);
    });
  }

  static async addEmployees(ctx: AuthContext, id: string, employeeIds: string[]): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      const { rows } = await client.query<EmployeeRow>(`${EMPLOYEE_SQL} WHERE e.company_id = $1 AND e.id = ANY($2::uuid[])`, [
        ctx.companyId,
        employeeIds,
      ]);
      if (rows.length !== new Set(employeeIds).size) throw new PayrollError("One of the employees was not found.", 404);
      const ids = await insertPayslips(client, run, rows);
      if (ids.length) await recalculate(client, run, ids);
    });
  }

  static async removePayslip(ctx: AuthContext, id: string, payslipId: string): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      const { rowCount } = await client.query(`DELETE FROM hr_payslips WHERE id = $1 AND pay_run_id = $2 AND company_id = $3`, [
        payslipId,
        id,
        ctx.companyId,
      ]);
      if (!rowCount) throw new PayrollError("This payslip was not found.", 404);
      await refreshTotals(client, run);
    });
  }

  /** Typed basic pay and one-off lines of a draft payslip. */
  static async editPayslip(ctx: AuthContext, id: string, payslipId: string, input: PayslipEditInput): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      const { rowCount } = await client.query(
        `UPDATE hr_payslips SET basic_pay = COALESCE($4, basic_pay), basic_pay_override = ($4 IS NOT NULL), notes = NULLIF($5, ''),
                updated_at = now()
          WHERE id = $1 AND pay_run_id = $2 AND company_id = $3`,
        [payslipId, id, ctx.companyId, input.basic_pay, input.notes ?? ""],
      );
      if (!rowCount) throw new PayrollError("This payslip was not found.", 404);

      const elementIds = [...new Set(input.adhoc.map((a) => a.pay_element_id).filter((v): v is string => Boolean(v)))];
      const elements = new Map<string, { code: string; gl_account_id: string | null }>();
      if (elementIds.length) {
        const { rows } = await client.query(
          `SELECT id::text AS id, code, gl_account_id::text AS gl_account_id FROM hr_pay_elements WHERE company_id = $1 AND id = ANY($2::uuid[])`,
          [ctx.companyId, elementIds],
        );
        for (const r of rows) elements.set(r.id, r);
        if (elements.size !== elementIds.length) throw new PayrollError("One of the pay elements was not found.", 422);
      }

      await client.query(`DELETE FROM hr_payslip_items WHERE payslip_id = $1 AND company_id = $2 AND source = 'adhoc'`, [payslipId, ctx.companyId]);
      let n = 100;
      for (const a of input.adhoc) {
        const el = a.pay_element_id ? elements.get(a.pay_element_id) : undefined;
        const amount = a.quantity !== null && a.rate !== null ? round2(a.quantity * a.rate) : round2(a.amount);
        await client.query(
          `INSERT INTO hr_payslip_items (company_id, payslip_id, pay_element_id, source, kind, code, name, quantity, rate, amount,
                                         taxable, niable, pensionable, gl_account_id, sort_order)
           VALUES ($1, $2, $3, 'adhoc', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            ctx.companyId,
            payslipId,
            a.pay_element_id,
            a.kind,
            el?.code ?? (a.kind === "earning" ? "ADHOC" : "ADHOC_DED"),
            a.name.trim(),
            a.quantity,
            a.rate,
            amount,
            a.taxable,
            a.niable,
            a.pensionable,
            el?.gl_account_id ?? null,
            n++,
          ],
        );
      }
      await recalculate(client, run, [payslipId]);
    });
  }

  static async approve(ctx: AuthContext, id: string): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      await recalculate(client, run);

      const { rows } = await client.query(
        `SELECT COUNT(*)::int AS n,
                COUNT(*) FILTER (WHERE net_pay < 0)::int AS negative,
                bool_or(employee_id = (SELECT employee_id FROM users WHERE id = $3)) AS own
           FROM hr_payslips WHERE pay_run_id = $1 AND company_id = $2`,
        [id, ctx.companyId, ctx.userId],
      );
      const check = rows[0];
      if (!check.n) throw new PayrollError("There are no payslips on this pay run.", 422);
      if (check.negative) throw new PayrollError(`${check.negative} payslip(s) have a net pay below zero: fix them first.`, 422);
      if (check.own && !ctx.isAdmin) throw new PayrollError("Your own payslip is on this pay run: ask someone else to approve it.", 403);

      const journalId = await postPayRunJournal(client, ctx.companyId, ctx.userId, {
        id: run.id,
        run_no: run.run_no,
        pay_date: run.pay_date,
        period_label: periodLabel(run.period_start, run.period_end),
      });
      await client.query(
        `UPDATE hr_pay_runs SET status = 'approved', journal_id = $3, approved_at = now(), approved_by = $4, updated_at = now()
          WHERE id = $1 AND company_id = $2`,
        [id, ctx.companyId, journalId, ctx.userId],
      );
    });
  }

  /** Approved → draft: posts the reversing journal so the figures can change. */
  static async reopen(ctx: AuthContext, id: string): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      if (run.status !== "approved") throw new PayrollError(run.status === "paid" ? "Undo the payment first." : `${run.run_no} isn't approved.`, 409);
      const later = await client.query(
        `SELECT run_no FROM hr_pay_runs WHERE company_id = $1 AND pay_frequency = $2 AND pay_date > $3::date AND status <> 'draft' LIMIT 1`,
        [ctx.companyId, run.pay_frequency, run.pay_date],
      );
      if (later.rows.length) throw new PayrollError(`${later.rows[0].run_no} comes later and is approved: reopen it first (its year-to-date figures build on this run).`, 409);
      let reversal: string | null = null;
      if (run.journal_id) reversal = await reversePayRunJournal(client, ctx.companyId, ctx.userId, { ...run, journal_id: run.journal_id });
      await client.query(
        `UPDATE hr_pay_runs SET status = 'draft', journal_id = NULL, reversal_journal_id = $3, approved_at = NULL, approved_by = NULL,
                updated_at = now()
          WHERE id = $1 AND company_id = $2`,
        [id, ctx.companyId, reversal],
      );
    });
  }

  static async markPaid(ctx: AuthContext, id: string, reference: string | null): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      if (run.status !== "approved") throw new PayrollError("Only an approved pay run can be marked as paid.", 409);
      await client.query(
        `UPDATE hr_pay_runs SET status = 'paid', paid_at = now(), paid_by = $3, payment_reference = NULLIF($4, ''), updated_at = now()
          WHERE id = $1 AND company_id = $2`,
        [id, ctx.companyId, ctx.userId, reference ?? ""],
      );
    });
  }

  static async undoPaid(ctx: AuthContext, id: string): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      if (run.status !== "paid") throw new PayrollError(`${run.run_no} isn't marked as paid.`, 409);
      await client.query(
        `UPDATE hr_pay_runs SET status = 'approved', paid_at = NULL, paid_by = NULL, payment_reference = NULL, updated_at = now()
          WHERE id = $1 AND company_id = $2`,
        [id, ctx.companyId],
      );
    });
  }
}
