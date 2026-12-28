// lib/services/hr/payroll/payroll-employee.service.ts
// Payroll › Employees: who is paid, their tax code, NI letter, loans and pension, the pay
// elements given to them and their payslips. Limited to the user's HR scope.

import { pool, runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import { taxYearOf } from "@/lib/hr/payroll/paye";
import type {
  EmployeePayElementInput,
  PayrollEmployeeDetail,
  PayrollEmployeePage,
  PayrollEmployeeRow,
  PayrollProfile,
} from "@/types/hr/payroll";

import { EMPLOYEE_NAME, resolveScope, scopeCondition, withTransaction } from "../hr-scope";
import { PayElementService } from "./pay-element.service";
import { PayrollError, ensureCompanyPayroll, num, numOrNull } from "./payroll-common";
import { PayslipService } from "./payslip.service";

export const PAYROLL_EMPLOYEE_COLUMNS = [
  "employee_code",
  "name",
  "department_name",
  "job_title",
  "pay_frequency",
  "tax_code",
  "ni_category",
  "pension_scheme",
  "annual_salary",
  "last_net_pay",
  "ytd_gross",
  "payroll_enabled",
  "status",
] as const;
export type PayrollEmployeeColumn = (typeof PAYROLL_EMPLOYEE_COLUMNS)[number];

const ANNUAL_SALARY = `(CASE lower(COALESCE(e.salary_frequency, 'yearly'))
    WHEN 'monthly' THEN e.basic_salary * 12
    WHEN 'weekly' THEN e.basic_salary * 52
    WHEN 'hourly' THEN NULL
    ELSE e.basic_salary END)`;

const COLUMN_SQL: Record<PayrollEmployeeColumn, string> = {
  employee_code: "e.employee_code",
  name: EMPLOYEE_NAME,
  department_name: "d.name",
  job_title: "COALESCE(NULLIF(e.job_title, ''), des.name)",
  pay_frequency: "COALESCE(pe.pay_frequency, ps.default_pay_frequency, 'monthly')",
  tax_code: "COALESCE(pe.tax_code, '1257L')",
  ni_category: "COALESCE(pe.ni_category, 'A')",
  pension_scheme: "COALESCE(pe.pension_scheme, 'none')",
  annual_salary: ANNUAL_SALARY,
  last_net_pay: "last.net_pay",
  ytd_gross: "COALESCE(ytd.gross, 0)",
  payroll_enabled: "COALESCE(e.payroll_enabled, false)",
  status: "COALESCE(e.status, 'inactive')",
};

export type PayrollEmployeeQuery = {
  search: string;
  columns: Partial<Record<PayrollEmployeeColumn, { value?: string; from?: string; to?: string }>>;
  sort: PayrollEmployeeColumn;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
};

export const DEFAULT_PROFILE: PayrollProfile = {
  pay_frequency: "monthly",
  tax_code: "1257L",
  week1_month1: false,
  ni_category: "A",
  is_director: false,
  student_loan_plan: "none",
  postgrad_loan: false,
  pension_scheme: "none",
  pension_basis: "qualifying",
  employee_pension_rate: null,
  employer_pension_rate: null,
  payment_method: "bank",
  starter_declaration: null,
  previous_pay_ytd: 0,
  previous_tax_ytd: 0,
  previous_tax_year: null,
  notes: null,
};

function toProfile(r: Record<string, unknown> | undefined, defaultFrequency: "monthly" | "weekly"): PayrollProfile {
  if (!r) return { ...DEFAULT_PROFILE, pay_frequency: defaultFrequency };
  return {
    pay_frequency: r.pay_frequency as PayrollProfile["pay_frequency"],
    tax_code: String(r.tax_code),
    week1_month1: Boolean(r.week1_month1),
    ni_category: String(r.ni_category).trim() as PayrollProfile["ni_category"],
    is_director: Boolean(r.is_director),
    student_loan_plan: r.student_loan_plan as PayrollProfile["student_loan_plan"],
    postgrad_loan: Boolean(r.postgrad_loan),
    pension_scheme: r.pension_scheme as PayrollProfile["pension_scheme"],
    pension_basis: r.pension_basis as PayrollProfile["pension_basis"],
    employee_pension_rate: numOrNull(r.employee_pension_rate),
    employer_pension_rate: numOrNull(r.employer_pension_rate),
    payment_method: r.payment_method as PayrollProfile["payment_method"],
    starter_declaration: (r.starter_declaration ? String(r.starter_declaration).trim() : null) as PayrollProfile["starter_declaration"],
    previous_pay_ytd: num(r.previous_pay_ytd),
    previous_tax_ytd: num(r.previous_tax_ytd),
    previous_tax_year: (r.previous_tax_year as string) || null,
    notes: (r.notes as string) || null,
  };
}

export class PayrollEmployeeService {
  static async list(ctx: AuthContext, q: PayrollEmployeeQuery): Promise<PayrollEmployeePage> {
    await ensureCompanyPayroll(ctx.companyId);
    const scope = await resolveScope(ctx);
    const taxYear = taxYearOf(new Date().toISOString().slice(0, 10));
    const params: unknown[] = [ctx.companyId, taxYear];
    const where = ["e.company_id = $1"];
    const cond = scopeCondition(scope, params.length + 1);
    where.push(cond.sql);
    params.push(...cond.params);
    const add = (sql: (n: number) => string, value: unknown) => {
      params.push(value);
      where.push(sql(params.length));
    };

    if (q.search) {
      add((n) => `(${EMPLOYEE_NAME} ILIKE $${n} OR e.employee_code ILIKE $${n} OR d.name ILIKE $${n} OR pe.tax_code ILIKE $${n})`, `%${q.search}%`);
    }
    for (const key of PAYROLL_EMPLOYEE_COLUMNS) {
      const f = q.columns[key];
      if (!f) continue;
      if (key === "annual_salary" || key === "last_net_pay" || key === "ytd_gross") {
        if (f.from) add((n) => `${COLUMN_SQL[key]} >= $${n}::numeric`, f.from);
        if (f.to) add((n) => `${COLUMN_SQL[key]} <= $${n}::numeric`, f.to);
      } else if (f.value) {
        if (key === "payroll_enabled") add((n) => `${COLUMN_SQL[key]} = $${n}::boolean`, f.value === "yes");
        else if (["pay_frequency", "ni_category", "pension_scheme", "status"].includes(key)) add((n) => `${COLUMN_SQL[key]} = $${n}`, f.value);
        else add((n) => `${COLUMN_SQL[key]} ILIKE $${n}`, `%${f.value}%`);
      }
    }

    const from = `
      FROM employees e
      LEFT JOIN hr_departments d ON d.id = e.department_id
      LEFT JOIN hr_designations des ON des.id = e.designation_id
      LEFT JOIN hr_payroll_employees pe ON pe.company_id = e.company_id AND pe.employee_id = e.id
      LEFT JOIN hr_payroll_settings ps ON ps.company_id = e.company_id
      LEFT JOIN LATERAL (
        SELECT p.net_pay, r.pay_date FROM hr_payslips p
        JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
        WHERE p.company_id = e.company_id AND p.employee_id = e.id AND r.status IN ('approved', 'paid')
        ORDER BY r.pay_date DESC LIMIT 1
      ) last ON true
      LEFT JOIN LATERAL (
        SELECT SUM(p.gross_pay) AS gross FROM hr_payslips p
        JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
        WHERE p.company_id = e.company_id AND p.employee_id = e.id AND r.status IN ('approved', 'paid') AND r.tax_year = $2
      ) ytd ON true
      WHERE ${where.join(" AND ")}`;

    const dir = q.dir === "desc" ? "DESC" : "ASC";
    const [rows, count] = await Promise.all([
      runQuery(
        `SELECT e.id::text AS id, e.employee_code, ${EMPLOYEE_NAME} AS name, d.name AS department_name,
                ${COLUMN_SQL.job_title} AS job_title, ${COLUMN_SQL.status} AS status,
                ${COLUMN_SQL.payroll_enabled} AS payroll_enabled, (pe.employee_id IS NOT NULL) AS has_profile,
                ${COLUMN_SQL.pay_frequency} AS pay_frequency, ${COLUMN_SQL.tax_code} AS tax_code,
                ${COLUMN_SQL.ni_category} AS ni_category, ${COLUMN_SQL.pension_scheme} AS pension_scheme,
                ${ANNUAL_SALARY} AS annual_salary, e.salary_frequency, last.net_pay AS last_net_pay,
                to_char(last.pay_date, 'YYYY-MM-DD') AS last_pay_date, COALESCE(ytd.gross, 0) AS ytd_gross
         ${from}
         ORDER BY ${COLUMN_SQL[q.sort]} ${dir} NULLS LAST, e.employee_code ASC
         LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
        params,
      ),
      runQuery<{ total: number }>(`SELECT COUNT(*)::int AS total ${from}`, params),
    ]);

    return {
      rows: rows.rows.map(
        (r) =>
          ({
            ...r,
            ni_category: String(r.ni_category).trim(),
            annual_salary: numOrNull(r.annual_salary),
            last_net_pay: numOrNull(r.last_net_pay),
            ytd_gross: num(r.ytd_gross),
          }) as PayrollEmployeeRow,
      ),
      total: count.rows[0]?.total ?? 0,
    };
  }

  /** The employee, in the company and the user's scope. */
  private static async assertVisible(ctx: AuthContext, employeeId: string): Promise<void> {
    const scope = await resolveScope(ctx);
    const params: unknown[] = [ctx.companyId, employeeId];
    const cond = scopeCondition(scope, 3);
    params.push(...cond.params);
    const { rows } = await runQuery(`SELECT 1 FROM employees e WHERE e.company_id = $1 AND e.id = $2 AND ${cond.sql}`, params);
    if (!rows.length) throw new PayrollError("This employee was not found.", 404);
  }

  static async get(ctx: AuthContext, employeeId: string): Promise<PayrollEmployeeDetail> {
    await ensureCompanyPayroll(ctx.companyId);
    await this.assertVisible(ctx, employeeId);
    const taxYear = taxYearOf(new Date().toISOString().slice(0, 10));

    const [emp, profile, settings, elements, payslips, ytd] = await Promise.all([
      runQuery(
        `SELECT e.id::text AS id, e.employee_code, ${EMPLOYEE_NAME} AS name, d.name AS department_name,
                COALESCE(NULLIF(e.job_title, ''), des.name) AS job_title, COALESCE(e.status, 'inactive') AS status,
                COALESCE(e.payroll_enabled, false) AS payroll_enabled, e.national_insurance_no, e.basic_salary,
                e.salary_frequency, e.salary_currency, e.employee_pension_percentage, e.employer_pension_percentage,
                to_char(e.hire_date, 'YYYY-MM-DD') AS hire_date, to_char(e.termination_date, 'YYYY-MM-DD') AS termination_date,
                e.bank_account_name, e.bank_sort_code, e.bank_account_no
           FROM employees e
           LEFT JOIN hr_departments d ON d.id = e.department_id
           LEFT JOIN hr_designations des ON des.id = e.designation_id
          WHERE e.company_id = $1 AND e.id = $2`,
        [ctx.companyId, employeeId],
      ),
      runQuery(`SELECT * FROM hr_payroll_employees WHERE company_id = $1 AND employee_id = $2`, [ctx.companyId, employeeId]),
      runQuery<{ default_pay_frequency: "monthly" | "weekly" }>(
        `SELECT default_pay_frequency FROM hr_payroll_settings WHERE company_id = $1`,
        [ctx.companyId],
      ),
      PayElementService.forEmployee(pool, ctx.companyId, employeeId),
      PayslipService.forEmployee(ctx.companyId, employeeId),
      runQuery(
        `SELECT COALESCE(SUM(p.gross_pay), 0) AS gross, COALESCE(SUM(p.income_tax), 0) AS tax,
                COALESCE(SUM(p.employee_ni), 0) AS employee_ni, COALESCE(SUM(p.net_pay), 0) AS net
           FROM hr_payslips p JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
          WHERE p.company_id = $1 AND p.employee_id = $2 AND r.tax_year = $3 AND r.status IN ('approved', 'paid')`,
        [ctx.companyId, employeeId, taxYear],
      ),
    ]);

    const e = emp.rows[0];
    if (!e) throw new PayrollError("This employee was not found.", 404);
    const y = ytd.rows[0] ?? {};
    return {
      employee: {
        ...e,
        basic_salary: numOrNull(e.basic_salary),
        employee_pension_percentage: numOrNull(e.employee_pension_percentage),
        employer_pension_percentage: numOrNull(e.employer_pension_percentage),
      } as PayrollEmployeeDetail["employee"],
      profile: toProfile(profile.rows[0], settings.rows[0]?.default_pay_frequency ?? "monthly"),
      has_profile: profile.rows.length > 0,
      elements,
      payslips,
      ytd: { tax_year: taxYear, gross: num(y.gross), tax: num(y.tax), employee_ni: num(y.employee_ni), net: num(y.net) },
    };
  }

  static async save(
    ctx: AuthContext,
    employeeId: string,
    input: { profile: PayrollProfile; payroll_enabled: boolean; elements: EmployeePayElementInput[] },
  ): Promise<void> {
    await ensureCompanyPayroll(ctx.companyId);
    await this.assertVisible(ctx, employeeId);
    const p = input.profile;
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO hr_payroll_employees (company_id, employee_id, pay_frequency, tax_code, week1_month1, ni_category, is_director,
            student_loan_plan, postgrad_loan, pension_scheme, pension_basis, employee_pension_rate, employer_pension_rate,
            payment_method, starter_declaration, previous_pay_ytd, previous_tax_ytd, previous_tax_year, notes, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
         ON CONFLICT (company_id, employee_id) DO UPDATE SET
            pay_frequency = EXCLUDED.pay_frequency, tax_code = EXCLUDED.tax_code, week1_month1 = EXCLUDED.week1_month1,
            ni_category = EXCLUDED.ni_category, is_director = EXCLUDED.is_director, student_loan_plan = EXCLUDED.student_loan_plan,
            postgrad_loan = EXCLUDED.postgrad_loan, pension_scheme = EXCLUDED.pension_scheme, pension_basis = EXCLUDED.pension_basis,
            employee_pension_rate = EXCLUDED.employee_pension_rate, employer_pension_rate = EXCLUDED.employer_pension_rate,
            payment_method = EXCLUDED.payment_method, starter_declaration = EXCLUDED.starter_declaration,
            previous_pay_ytd = EXCLUDED.previous_pay_ytd, previous_tax_ytd = EXCLUDED.previous_tax_ytd,
            previous_tax_year = EXCLUDED.previous_tax_year, notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by,
            updated_at = now()`,
        [
          ctx.companyId,
          employeeId,
          p.pay_frequency,
          p.tax_code.toUpperCase().replace(/\s+/g, ""),
          p.week1_month1,
          p.ni_category,
          p.is_director,
          p.student_loan_plan,
          p.postgrad_loan,
          p.pension_scheme,
          p.pension_basis,
          p.employee_pension_rate,
          p.employer_pension_rate,
          p.payment_method,
          p.starter_declaration,
          p.previous_pay_ytd,
          p.previous_tax_ytd,
          p.previous_tax_year || null,
          p.notes?.trim() || null,
          ctx.userId,
        ],
      );
      await client.query(`UPDATE employees SET payroll_enabled = $3 WHERE company_id = $1 AND id = $2`, [
        ctx.companyId,
        employeeId,
        input.payroll_enabled,
      ]);
      await PayElementService.saveForEmployee(client, ctx.companyId, ctx.userId, employeeId, input.elements);
    });
  }
}
