// lib/services/hr/payroll/payslip.service.ts
// Reading payslips: HR (within the HR scope) and the employee's own (Employee Portal, paid runs only).

import { pool, runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import type { SelfContext } from "@/lib/auth/self";
import type { Payslip, PayslipItem, PayslipSummary } from "@/types/hr/payroll";

import { resolveScope, scopeCondition } from "../hr-scope";
import { PayrollError, companyCurrency, num, numOrNull } from "./payroll-common";

const MONEY = [
  "gross_pay",
  "income_tax",
  "employee_ni",
  "employee_pension",
  "student_loan",
  "other_deductions",
  "net_pay",
  "employer_ni",
  "employer_pension",
  "annual_salary",
  "basic_pay",
  "taxable_pay",
  "niable_pay",
  "pensionable_pay",
  "postgrad_loan_deduction",
  "ytd_gross",
  "ytd_taxable",
  "ytd_tax",
  "ytd_employee_ni",
  "ytd_employer_ni",
  "ytd_employee_pension",
  "ytd_student_loan",
  "ytd_net",
  "days_worked",
  "days_in_period",
  "tax_period",
] as const;

export const PAYSLIP_SUMMARY_SELECT = `
  p.id::text AS id, p.pay_run_id::text AS pay_run_id, r.run_no, r.status AS run_status,
  to_char(r.pay_date, 'YYYY-MM-DD') AS pay_date, to_char(r.period_start, 'YYYY-MM-DD') AS period_start,
  to_char(r.period_end, 'YYYY-MM-DD') AS period_end, r.tax_period, r.pay_frequency,
  p.employee_id::text AS employee_id, p.employee_code, p.employee_name, p.department_name, p.tax_code, p.ni_category,
  p.gross_pay, p.income_tax, p.employee_ni, p.employee_pension, (p.student_loan + p.postgrad_loan_deduction) AS student_loan,
  p.other_deductions, p.net_pay, p.employer_ni, p.employer_pension, p.warnings`;

export function toPayslipSummary(r: Record<string, unknown>): PayslipSummary {
  const out: Record<string, unknown> = { ...r, ni_category: String(r.ni_category ?? "").trim(), warnings: r.warnings ?? [] };
  for (const k of MONEY) if (k in r) out[k] = k === "annual_salary" || k.startsWith("days") ? numOrNull(r[k]) : num(r[k]);
  return out as PayslipSummary;
}

async function load(where: string, params: unknown[]): Promise<Payslip | null> {
  const { rows } = await runQuery(
    `SELECT ${PAYSLIP_SUMMARY_SELECT}, p.company_id::text AS company_id, p.job_title, p.ni_number, p.week1_month1,
            p.student_loan_plan, p.postgrad_loan, p.pension_scheme, p.payment_method, p.bank_account_name, p.bank_sort_code,
            p.bank_account_no, p.annual_salary, p.basic_pay, p.basic_pay_override, p.days_worked, p.days_in_period,
            p.taxable_pay, p.niable_pay, p.pensionable_pay, p.postgrad_loan_deduction, p.ytd_gross, p.ytd_taxable, p.ytd_tax,
            p.ytd_employee_ni, p.ytd_employer_ni, p.ytd_employee_pension, p.ytd_student_loan, p.ytd_net, p.notes,
            c.name AS company_name, ps.paye_reference, r.currency
       FROM hr_payslips p
       JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
       JOIN employees e ON e.id = p.employee_id AND e.company_id = p.company_id
       JOIN companies c ON c.id = p.company_id
       LEFT JOIN hr_payroll_settings ps ON ps.company_id = p.company_id
      WHERE ${where}`,
    params,
  );
  const r = rows[0];
  if (!r) return null;
  const items = await runQuery(
    `SELECT id::text AS id, pay_element_id::text AS pay_element_id, source, kind, code, name, quantity, rate, amount,
            taxable, niable, pensionable
       FROM hr_payslip_items WHERE company_id = $1 AND payslip_id = $2 ORDER BY sort_order, created_at`,
    [r.company_id, r.id],
  );
  const summary = toPayslipSummary(r) as Payslip;
  return {
    ...summary,
    items: items.rows.map((i) => ({ ...i, quantity: numOrNull(i.quantity), rate: numOrNull(i.rate), amount: num(i.amount) }) as PayslipItem),
    company: { name: String(r.company_name ?? ""), paye_reference: (r.paye_reference as string) || null, currency: String(r.currency || "GBP") },
  };
}

export class PayslipService {
  /** One payslip for HR, within their scope. */
  static async get(ctx: AuthContext, id: string): Promise<Payslip> {
    const scope = await resolveScope(ctx);
    const params: unknown[] = [ctx.companyId, id];
    const cond = scopeCondition(scope, 3);
    params.push(...cond.params);
    const slip = await load(`p.company_id = $1 AND p.id = $2 AND ${cond.sql}`, params);
    if (!slip) throw new PayrollError("This payslip was not found.", 404);
    return slip;
  }

  /** Payslips of approved and paid runs for one employee (newest first). */
  static async forEmployee(companyId: string, employeeId: string, limit = 24): Promise<PayslipSummary[]> {
    const { rows } = await runQuery(
      `SELECT ${PAYSLIP_SUMMARY_SELECT}
         FROM hr_payslips p JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
        WHERE p.company_id = $1 AND p.employee_id = $2
        ORDER BY r.pay_date DESC LIMIT ${limit}`,
      [companyId, employeeId],
    );
    return rows.map(toPayslipSummary);
  }

  /* ---------------- Employee Portal ---------------- */

  private static async myEmployeeId(self: SelfContext): Promise<string> {
    const { rows } = await runQuery<{ employee_id: string | null }>(
      `SELECT employee_id::text AS employee_id FROM users WHERE id = $1 AND company_id = $2`,
      [self.userId, self.companyId],
    );
    const id = rows[0]?.employee_id;
    if (!id) throw new PayrollError("Your login is not linked to an employee record.", 404);
    return id;
  }

  static async mine(self: SelfContext): Promise<{ payslips: PayslipSummary[]; currency: string }> {
    const employeeId = await this.myEmployeeId(self);
    const { rows } = await runQuery(
      `SELECT ${PAYSLIP_SUMMARY_SELECT}
         FROM hr_payslips p JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
        WHERE p.company_id = $1 AND p.employee_id = $2 AND r.status = 'paid'
        ORDER BY r.pay_date DESC LIMIT 60`,
      [self.companyId, employeeId],
    );
    return { payslips: rows.map(toPayslipSummary), currency: await companyCurrency(pool, self.companyId) };
  }

  static async myPayslip(self: SelfContext, id: string): Promise<Payslip> {
    const employeeId = await this.myEmployeeId(self);
    const slip = await load(`p.company_id = $1 AND p.id = $2 AND p.employee_id = $3 AND r.status = 'paid'`, [self.companyId, id, employeeId]);
    if (!slip) throw new PayrollError("This payslip was not found.", 404);
    return slip;
  }
}
