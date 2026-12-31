// lib/services/hr/employee-directory.service.ts
// Data for the Employees page: the filtered, paged table and the summary around it
// (stats and filter choices). Always limited to the signed-in user's HR scope.

import { runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import { EMPLOYEE_COLUMNS } from "@/types/hr/employee-directory";
import type {
  EmployeeColumnKey,
  EmployeeDirectoryPage,
  EmployeeDirectoryQuery,
  EmployeeDirectoryRow,
  EmployeeDirectorySummary,
} from "@/types/hr/employee-directory";

import { EMPLOYEE_NAME, resolveScope, scopeCondition } from "./hr-scope";

/** Approved leave covering today, for employee alias `e`. */
const ON_LEAVE_TODAY = `EXISTS (
  SELECT 1 FROM hr_leave_requests lr
  WHERE lr.employee_id = e.id AND lr.company_id = e.company_id
    AND lr.status = 'approved'
    AND CURRENT_DATE BETWEEN lr.start_date AND lr.end_date
)`;

const STARTED = `COALESCE(e.hire_date, e.created_at::date)`;

const JOB_TITLE = `COALESCE(NULLIF(e.job_title, ''), des.name)`;
const MANAGER_NAME = `NULLIF(COALESCE(NULLIF(m.display_name, ''), CONCAT_WS(' ', m.first_name, m.last_name)), '')`;

/** What each table column sorts and filters by. */
const COLUMN_SQL: Record<EmployeeColumnKey, string> = {
  employee_code: "e.employee_code",
  name: EMPLOYEE_NAME,
  job_title: JOB_TITLE,
  department_name: "d.name",
  city: "e.city",
  manager_name: MANAGER_NAME,
  job_status: "e.job_status",
  start_date: STARTED,
  end_date: "e.termination_date",
  status: "COALESCE(e.status, 'inactive')",
};

export class EmployeeDirectoryService {
  static async list(ctx: AuthContext, q: EmployeeDirectoryQuery): Promise<EmployeeDirectoryPage> {
    const scope = await resolveScope(ctx);
    const params: unknown[] = [ctx.companyId];
    const where: string[] = ["e.company_id = $1"];

    const cond = scopeCondition(scope, params.length + 1);
    where.push(cond.sql);
    params.push(...cond.params);

    const add = (sql: (n: number) => string, value: unknown) => {
      params.push(value);
      where.push(sql(params.length));
    };

    if (q.search) {
      add(
        (n) => `(${EMPLOYEE_NAME} ILIKE $${n} OR e.employee_code ILIKE $${n} OR e.job_title ILIKE $${n}
                 OR des.name ILIKE $${n} OR e.email ILIKE $${n})`,
        `%${q.search}%`,
      );
    }
    const addStatus = (status: string) => {
      if (status === "on_leave") where.push(`e.status = 'active' AND ${ON_LEAVE_TODAY}`);
      else add((n) => `${COLUMN_SQL.status} = $${n}`, status);
    };

    // The table's own column filters.
    for (const key of EMPLOYEE_COLUMNS) {
      const filter = q.columns[key];
      if (!filter) continue;

      if (key === "start_date" || key === "end_date") {
        if (filter.from) add((n) => `${COLUMN_SQL[key]} >= $${n}::date`, filter.from);
        if (filter.to) add((n) => `${COLUMN_SQL[key]} <= $${n}::date`, filter.to);
      } else if (filter.value) {
        if (key === "status") addStatus(filter.value);
        else if (key === "job_status") add((n) => `e.job_status = $${n}`, filter.value);
        else add((n) => `${COLUMN_SQL[key]} ILIKE $${n}`, `%${filter.value}%`);
      }
    }

    const from = `
      FROM employees e
      LEFT JOIN hr_departments d ON d.id = e.department_id
      LEFT JOIN hr_designations des ON des.id = e.designation_id
      LEFT JOIN employees m ON m.id = e.manager_id
      WHERE ${where.join(" AND ")}
    `;

    const dir = q.dir === "desc" ? "DESC" : "ASC";
    const offset = (q.page - 1) * q.pageSize;

    const [rows, count] = await Promise.all([
      runQuery<EmployeeDirectoryRow>(
        `
        SELECT
          e.id,
          e.employee_code,
          ${EMPLOYEE_NAME} AS name,
          ${JOB_TITLE} AS job_title,
          e.department_id,
          d.name AS department_name,
          NULLIF(e.city, '') AS city,
          ${MANAGER_NAME} AS manager_name,
          NULLIF(e.job_status, '') AS job_status,
          to_char(${STARTED}, 'YYYY-MM-DD') AS start_date,
          to_char(e.termination_date, 'YYYY-MM-DD') AS end_date,
          COALESCE(e.status, 'inactive') AS status,
          (e.status = 'active' AND ${ON_LEAVE_TODAY}) AS on_leave_today
        ${from}
        ORDER BY ${COLUMN_SQL[q.sort]} ${dir} NULLS LAST, e.employee_code ASC
        LIMIT ${q.pageSize} OFFSET ${offset}
        `,
        params,
      ),
      runQuery<{ total: number }>(`SELECT COUNT(*)::int AS total ${from}`, params),
    ]);

    return { rows: rows.rows, total: count.rows[0]?.total ?? 0, page: q.page, pageSize: q.pageSize };
  }

  /** True when the employee is in the user's company and HR scope (used before showing their files). */
  static async isVisible(ctx: AuthContext, employeeId: string): Promise<boolean> {
    const scope = await resolveScope(ctx);
    const params: unknown[] = [ctx.companyId, employeeId];
    const cond = scopeCondition(scope, params.length + 1);
    params.push(...cond.params);

    const result = await runQuery<{ id: string }>(
      `SELECT e.id FROM employees e WHERE e.company_id = $1 AND e.id = $2 AND ${cond.sql}`,
      params,
    );
    return result.rows.length > 0;
  }

  static async summary(ctx: AuthContext): Promise<EmployeeDirectorySummary> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 2);
    const base = [ctx.companyId, ...cond.params];
    const visible = `e.company_id = $1 AND ${cond.sql}`;

    const [stats, departments, cities, jobStatuses] = await Promise.all([
      runQuery<{ total: number; active: number; on_leave: number; at_year_start: number; departments: number }>(
        `
        SELECT
          COUNT(*) FILTER (WHERE e.status <> 'terminated')::int AS total,
          COUNT(*) FILTER (WHERE e.status = 'active')::int AS active,
          COUNT(*) FILTER (WHERE e.status = 'active' AND ${ON_LEAVE_TODAY})::int AS on_leave,
          COUNT(*) FILTER (
            WHERE ${STARTED} < date_trunc('year', CURRENT_DATE)::date
              AND (e.termination_date IS NULL OR e.termination_date >= date_trunc('year', CURRENT_DATE)::date)
          )::int AS at_year_start,
          COUNT(DISTINCT e.department_id) FILTER (WHERE e.status <> 'terminated')::int AS departments
        FROM employees e
        WHERE ${visible}
        `,
        base,
      ),
      // Choices: every active department for the whole company; only their own otherwise.
      scope.kind === "company"
        ? runQuery<{ id: string; name: string }>(
            `SELECT id, name FROM hr_departments WHERE company_id = $1 AND status = 'active' ORDER BY name`,
            [ctx.companyId],
          )
        : runQuery<{ id: string; name: string }>(
            `
            SELECT DISTINCT d.id, d.name
            FROM employees e INNER JOIN hr_departments d ON d.id = e.department_id
            WHERE ${visible}
            ORDER BY d.name
            `,
            base,
          ),
      runQuery<{ city: string }>(
        `SELECT DISTINCT e.city FROM employees e WHERE ${visible} AND NULLIF(e.city, '') IS NOT NULL ORDER BY e.city`,
        base,
      ),
      runQuery<{ job_status: string }>(
        `
        SELECT DISTINCT e.job_status FROM employees e
        WHERE ${visible} AND NULLIF(e.job_status, '') IS NOT NULL ORDER BY e.job_status
        `,
        base,
      ),
    ]);

    const s = stats.rows[0];

    return {
      scope: scope.kind,
      stats: {
        total: s.total,
        growthPct: s.at_year_start > 0 ? Math.round(((s.total - s.at_year_start) / s.at_year_start) * 100) : null,
        active: s.active,
        onLeaveToday: s.on_leave,
        // The whole company sees every active department; others see the departments their people are in.
        departments: scope.kind === "company" ? departments.rows.length : s.departments,
      },
      options: {
        departments: departments.rows,
        cities: cities.rows.map((r) => r.city),
        jobStatuses: jobStatuses.rows.map((r) => r.job_status),
      },
    };
  }
}
