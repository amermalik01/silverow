// lib/services/hr/expense-summary.service.ts
// Figures for the Expenses pages. "Spent" always means approved or reimbursed claims, by the date of the expense.

import type { AuthContext } from "@/lib/auth/authorize";
import { runQuery } from "@/lib/db";
import type { CategorySpend, EmployeeExpenses, ExpenseSummary, LimitUse } from "@/types/hr/expense";

import { ExpenseSettingsService } from "./expense-settings.service";
import { EMPLOYEE_NAME, resolveScope, scopeCondition } from "./hr-scope";

const MONTHS = 12;

type Totals = {
  waiting: number;
  waiting_total: number;
  to_pay: number;
  to_pay_total: number;
  reimbursed_month: number;
  reimbursed_year: number;
  drafts: number;
  over_limit: number;
  month: string;
  this_year: number;
};

export class ExpenseSummaryService {
  static async get(ctx: AuthContext, year: number): Promise<ExpenseSummary> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 3);
    const params = [ctx.companyId, year, ...cond.params];
    const me = `$${params.length + 1}::uuid`;

    const [categories, currency] = await Promise.all([
      ExpenseSettingsService.categories(ctx.companyId),
      ExpenseSettingsService.currency(ctx.companyId),
    ]);

    const [totals, monthly, byCategory, byEmployee, averages] = await Promise.all([
      runQuery<Totals>(
        `
        SELECT
          count(*) FILTER (WHERE c.status = 'pending')::int AS waiting,
          COALESCE(sum(c.total) FILTER (WHERE c.status = 'pending'), 0)::float8 AS waiting_total,
          count(*) FILTER (WHERE c.status = 'approved')::int AS to_pay,
          COALESCE(sum(c.total) FILTER (WHERE c.status = 'approved'), 0)::float8 AS to_pay_total,
          COALESCE(sum(c.total) FILTER (WHERE date_trunc('month', c.paid_on) = date_trunc('month', CURRENT_DATE)), 0)::float8
            AS reimbursed_month,
          COALESCE(sum(c.total) FILTER (WHERE date_part('year', c.paid_on) = $2::int), 0)::float8 AS reimbursed_year,
          count(*) FILTER (WHERE c.status = 'draft' AND c.employee_id = ${me})::int AS drafts,
          count(*) FILTER (WHERE c.status = 'pending' AND EXISTS (
            SELECT 1 FROM hr_expense_lines l WHERE l.claim_id = c.id AND l.over_limit IS NOT NULL))::int AS over_limit,
          to_char(CURRENT_DATE, 'FMMonth') AS month,
          date_part('year', CURRENT_DATE)::int AS this_year
        FROM hr_expense_claims c
        INNER JOIN employees e ON e.id = c.employee_id
        WHERE c.company_id = $1 AND ${cond.sql}
        `,
        [...params, scope.employeeId],
      ),
      runQuery<{ year: number; month: number; total: number }>(
        `
        SELECT date_part('year', l.expense_date)::int AS year, date_part('month', l.expense_date)::int AS month,
               sum(l.total)::float8 AS total
        FROM hr_expense_lines l
        INNER JOIN hr_expense_claims c ON c.id = l.claim_id
        INNER JOIN employees e ON e.id = c.employee_id
        WHERE c.company_id = $1 AND c.status IN ('approved', 'reimbursed') AND ${cond.sql}
          AND date_part('year', l.expense_date) IN ($2::int, $2::int - 1)
        GROUP BY 1, 2
        `,
        params,
      ),
      runQuery<CategorySpend>(
        `
        SELECT c.employee_id, k.id AS category_id, k.name, k.color, sum(l.total)::float8 AS total
        FROM hr_expense_lines l
        INNER JOIN hr_expense_claims c ON c.id = l.claim_id
        INNER JOIN hr_expense_categories k ON k.id = l.category_id
        INNER JOIN employees e ON e.id = c.employee_id
        WHERE c.company_id = $1 AND c.status IN ('approved', 'reimbursed') AND ${cond.sql}
          AND date_part('year', l.expense_date) = $2::int
        GROUP BY 1, 2
        `,
        params,
      ),
      runQuery<EmployeeExpenses>(
        `
        SELECT e.id AS employee_id, ${EMPLOYEE_NAME} AS employee_name, COALESCE(e.employee_code, '') AS employee_code,
               d.name AS department_name, count(*)::int AS claims,
               COALESCE(sum(c.total) FILTER (WHERE c.status = 'pending'), 0)::float8 AS waiting,
               COALESCE(sum(c.total) FILTER (WHERE c.status = 'approved'), 0)::float8 AS to_pay,
               COALESCE(sum(c.total) FILTER (WHERE c.status = 'reimbursed'), 0)::float8 AS reimbursed,
               COALESCE(sum(c.total) FILTER (WHERE c.status IN ('approved', 'reimbursed')), 0)::float8 AS spent
        FROM hr_expense_claims c
        INNER JOIN employees e ON e.id = c.employee_id
        LEFT JOIN hr_departments d ON d.id = e.department_id
        WHERE c.company_id = $1 AND c.status IN ('pending', 'approved', 'reimbursed') AND ${cond.sql}
          AND date_part('year', c.period_end) = $2::int
        GROUP BY e.id, d.name
        ORDER BY spent DESC, employee_name
        `,
        params,
      ),
      // One row per category: what a person spends on the days / nights / months they use it, on average.
      runQuery<{ category_id: string; average: number | null; miles: number }>(
        `
        SELECT u.category_id, (sum(u.total) / NULLIF(sum(u.units), 0))::float8 AS average, sum(u.miles)::float8 AS miles
        FROM (
          SELECT k.id AS category_id, sum(l.total) AS total, COALESCE(sum(l.miles), 0) AS miles,
                 CASE WHEN k.limit_period = 'night' THEN sum(COALESCE(l.nights, 1)) ELSE 1 END AS units
          FROM hr_expense_lines l
          INNER JOIN hr_expense_claims c ON c.id = l.claim_id
          INNER JOIN hr_expense_categories k ON k.id = l.category_id
          INNER JOIN employees e ON e.id = c.employee_id
          WHERE c.company_id = $1 AND c.status IN ('approved', 'reimbursed') AND ${cond.sql}
            AND date_part('year', l.expense_date) = $2::int
          GROUP BY k.id, c.employee_id,
                   CASE WHEN k.limit_period = 'month' THEN date_trunc('month', l.expense_date) ELSE l.expense_date END
        ) u
        GROUP BY u.category_id
        `,
        params,
      ),
    ]);

    const t = totals.rows[0];
    const trend = { thisYear: Array<number>(MONTHS).fill(0), lastYear: Array<number>(MONTHS).fill(0) };
    for (const row of monthly.rows) {
      (row.year === year ? trend.thisYear : trend.lastYear)[row.month - 1] = row.total;
    }

    const usage = new Map(averages.rows.map((r) => [r.category_id, r]));
    const limits: LimitUse[] = categories
      .filter((c) => c.status === "active" && (c.limit_amount !== null || c.kind === "mileage"))
      .map((c) => ({
        category_id: c.id,
        name: c.name,
        color: c.color,
        kind: c.kind,
        mileage_rate: c.mileage_rate,
        limit_amount: c.limit_amount,
        limit_period: c.limit_period,
        average: usage.get(c.id)?.average ?? null,
        miles: usage.get(c.id)?.miles ?? 0,
      }));

    const current = year === t.this_year;

    return {
      year,
      currency,
      waiting: { count: t.waiting, total: t.waiting_total },
      toPay: { count: t.to_pay, total: t.to_pay_total },
      reimbursed: { total: current ? t.reimbursed_month : t.reimbursed_year, month: current ? t.month : null },
      reimbursedYear: t.reimbursed_year,
      spent: trend.thisYear.reduce((a, b) => a + b, 0),
      drafts: t.drafts,
      overLimitWaiting: t.over_limit,
      trend,
      byCategory: byCategory.rows,
      byEmployee: byEmployee.rows,
      limits,
    };
  }
}
