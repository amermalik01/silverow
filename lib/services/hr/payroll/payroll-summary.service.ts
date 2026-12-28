// lib/services/hr/payroll/payroll-summary.service.ts
// Figures for the Payroll dashboard, for one tax year (approved and paid runs).

import { pool, runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import { taxPeriodOf } from "@/lib/hr/payroll/paye";
import { PAYROLL_ACCOUNT_KEYS, type PayrollSummary } from "@/types/hr/payroll";

import { payrollAccountLabel } from "./payroll-gl";
import { companyCurrency, ensureCompanyPayroll, num } from "./payroll-common";
import { toRun } from "./pay-run.service";

const previousTaxYear = (taxYear: string) => {
  const y = Number(taxYear.slice(0, 4)) - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
};

export class PayrollSummaryService {
  static async get(ctx: AuthContext, taxYear: string): Promise<PayrollSummary> {
    await ensureCompanyPayroll(ctx.companyId);
    const c = ctx.companyId;
    const last = previousTaxYear(taxYear);

    const [people, lastRun, counts, nextRun, runs, depts, settings, currency] = await Promise.all([
      runQuery(
        `SELECT COUNT(*) FILTER (WHERE COALESCE(e.payroll_enabled, false))::int AS on_payroll,
                COUNT(*) FILTER (WHERE COALESCE(e.payroll_enabled, false) AND pe.employee_id IS NULL)::int AS no_profile
           FROM employees e
           LEFT JOIN hr_payroll_employees pe ON pe.company_id = e.company_id AND pe.employee_id = e.id
          WHERE e.company_id = $1 AND COALESCE(e.status, 'active') = 'active'`,
        [c],
      ),
      runQuery(
        `SELECT r.*, r.id::text AS id, to_char(r.period_start, 'YYYY-MM-DD') AS period_start,
                to_char(r.period_end, 'YYYY-MM-DD') AS period_end, to_char(r.pay_date, 'YYYY-MM-DD') AS pay_date,
                NULL AS journal_no, 0 AS warning_count
           FROM hr_pay_runs r WHERE r.company_id = $1 AND r.status IN ('approved', 'paid')
          ORDER BY r.pay_date DESC LIMIT 1`,
        [c],
      ),
      runQuery(
        `SELECT COUNT(*) FILTER (WHERE status = 'draft')::int AS drafts, COUNT(*) FILTER (WHERE status = 'approved')::int AS approved
           FROM hr_pay_runs WHERE company_id = $1`,
        [c],
      ),
      runQuery(
        `SELECT to_char(MIN(pay_date), 'YYYY-MM-DD') AS pay_date FROM hr_pay_runs
          WHERE company_id = $1 AND status <> 'paid' AND pay_date >= CURRENT_DATE - 31`,
        [c],
      ),
      runQuery(
        `SELECT tax_year, to_char(pay_date, 'YYYY-MM-DD') AS pay_date, total_gross, total_net, total_tax, total_employee_ni,
                total_employer_ni, total_employee_pension, total_employer_pension, total_student_loan, total_other_deductions,
                total_employer_cost
           FROM hr_pay_runs WHERE company_id = $1 AND status IN ('approved', 'paid') AND tax_year IN ($2, $3)`,
        [c, taxYear, last],
      ),
      runQuery(
        `SELECT COALESCE(p.department_name, 'No department') AS name, SUM(p.gross_pay) AS gross,
                COUNT(DISTINCT p.employee_id)::int AS employees
           FROM hr_payslips p JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
          WHERE p.company_id = $1 AND r.tax_year = $2 AND r.status IN ('approved', 'paid')
          GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
        [c, taxYear],
      ),
      runQuery(`SELECT * FROM hr_payroll_settings WHERE company_id = $1`, [c]),
      companyCurrency(pool, c),
    ]);

    const zero = () => Array.from({ length: 12 }, () => 0);
    const trend = { gross: zero(), net: zero(), employer_cost: zero(), lastYearGross: zero() };
    const ytd = { gross: 0, net: 0, tax: 0, employee_ni: 0, employer_ni: 0, pension: 0, employer_cost: 0 };
    const parts = { net: 0, tax: 0, eeNi: 0, erNi: 0, pension: 0, loans: 0, other: 0 };

    for (const r of runs.rows) {
      const month = taxPeriodOf(r.pay_date, "monthly") - 1;
      if (r.tax_year === taxYear) {
        trend.gross[month] += num(r.total_gross);
        trend.net[month] += num(r.total_net);
        trend.employer_cost[month] += num(r.total_employer_cost);
        ytd.gross += num(r.total_gross);
        ytd.net += num(r.total_net);
        ytd.tax += num(r.total_tax);
        ytd.employee_ni += num(r.total_employee_ni);
        ytd.employer_ni += num(r.total_employer_ni);
        ytd.pension += num(r.total_employee_pension) + num(r.total_employer_pension);
        ytd.employer_cost += num(r.total_employer_cost);
        parts.net += num(r.total_net);
        parts.tax += num(r.total_tax);
        parts.eeNi += num(r.total_employee_ni);
        parts.erNi += num(r.total_employer_ni);
        parts.pension += num(r.total_employee_pension) + num(r.total_employer_pension);
        parts.loans += num(r.total_student_loan);
        parts.other += num(r.total_other_deductions);
      } else {
        trend.lastYearGross[month] += num(r.total_gross);
      }
    }
    const round = (a: number[]) => a.map((v) => Math.round(v * 100) / 100);
    const s = settings.rows[0] ?? {};

    return {
      taxYear,
      currency,
      employeesOnPayroll: num(people.rows[0]?.on_payroll),
      employeesWithoutProfile: num(people.rows[0]?.no_profile),
      lastRun: lastRun.rows[0] ? toRun(lastRun.rows[0]) : null,
      nextPayDate: nextRun.rows[0]?.pay_date ?? null,
      draftRuns: num(counts.rows[0]?.drafts),
      approvedRuns: num(counts.rows[0]?.approved),
      ytd,
      trend: { gross: round(trend.gross), net: round(trend.net), employer_cost: round(trend.employer_cost), lastYearGross: round(trend.lastYearGross) },
      breakdown: [
        { name: "Net pay", amount: parts.net },
        { name: "Income tax", amount: parts.tax },
        { name: "Employee NI", amount: parts.eeNi },
        { name: "Employer NI", amount: parts.erNi },
        { name: "Pension", amount: parts.pension },
        { name: "Student loans", amount: parts.loans },
        { name: "Other deductions", amount: parts.other },
      ]
        .map((b) => ({ ...b, amount: Math.round(b.amount * 100) / 100 }))
        .filter((b) => b.amount > 0),
      departments: depts.rows.map((d) => ({ name: String(d.name), gross: num(d.gross), employees: num(d.employees) })),
      missingAccounts: PAYROLL_ACCOUNT_KEYS.filter((k) => !s[k]).map(payrollAccountLabel),
    };
  }
}
