// lib/services/hr/employee-dashboard.service.ts
// Figures for the HR (employees) dashboard.

import { pool } from "@/lib/db";

export interface EmployeeDashboardData {
  totals: {
    total: number;
    active: number;
    inactive: number;
    newThisMonth: number;
    departments: number;
  };
  byDepartment: { name: string; count: number }[];
  /** Active employees by employment type (full time, part time, contract…). */
  byEmploymentType: { name: string; count: number }[];
  byDesignation: { name: string; count: number }[];
  recentHires: {
    id: string;
    employee_code: string | null;
    name: string;
    department_name: string | null;
    designation_name: string | null;
    hire_date: string | null;
  }[];
  upcomingBirthdays: {
    id: string;
    name: string;
    department_name: string | null;
    birthday: string;
    days_until: number;
  }[];
}

const NAME_SQL = `COALESCE(NULLIF(e.display_name, ''), NULLIF(CONCAT_WS(' ', e.first_name, e.last_name), ''), e.employee_code)`;

export class EmployeeDashboardService {
  static async get(companyId: string): Promise<EmployeeDashboardData> {
    const [totals, byDept, byDesig, recent, birthdays, byType] = await Promise.all([
      pool.query(
        `
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE e.status = 'active')::int AS active,
          COUNT(*) FILTER (WHERE e.status <> 'active')::int AS inactive,
          COUNT(*) FILTER (
            WHERE COALESCE(e.hire_date::date, e.created_at::date) >= date_trunc('month', CURRENT_DATE)::date
          )::int AS new_this_month,
          COUNT(DISTINCT e.department_id) FILTER (WHERE e.status = 'active')::int AS departments
        FROM employees e
        WHERE e.company_id = $1
        `,
        [companyId],
      ),
      pool.query(
        `
        SELECT COALESCE(d.name, 'Unassigned') AS name, COUNT(*)::int AS count
        FROM employees e
        LEFT JOIN hr_departments d ON d.id = e.department_id
        WHERE e.company_id = $1 AND e.status = 'active'
        GROUP BY 1
        ORDER BY count DESC, name
        LIMIT 8
        `,
        [companyId],
      ),
      pool.query(
        `
        SELECT COALESCE(des.name, 'Unassigned') AS name, COUNT(*)::int AS count
        FROM employees e
        LEFT JOIN hr_designations des ON des.id = e.designation_id
        WHERE e.company_id = $1 AND e.status = 'active'
        GROUP BY 1
        ORDER BY count DESC, name
        LIMIT 8
        `,
        [companyId],
      ),
      pool.query(
        `
        SELECT
          e.id,
          e.employee_code,
          ${NAME_SQL} AS name,
          d.name AS department_name,
          des.name AS designation_name,
          to_char(COALESCE(e.hire_date::date, e.created_at::date), 'YYYY-MM-DD') AS hire_date
        FROM employees e
        LEFT JOIN hr_departments d ON d.id = e.department_id
        LEFT JOIN hr_designations des ON des.id = e.designation_id
        WHERE e.company_id = $1 AND e.status = 'active'
        ORDER BY COALESCE(e.hire_date::date, e.created_at::date) DESC NULLS LAST
        LIMIT 6
        `,
        [companyId],
      ),
      pool.query(
        `
        WITH next_bd AS (
          SELECT
            e.id,
            ${NAME_SQL} AS name,
            d.name AS department_name,
            (
              CASE
                WHEN (e.date_of_birth::date + make_interval(years => EXTRACT(YEAR FROM age(CURRENT_DATE, e.date_of_birth::date))::int))::date = CURRENT_DATE
                  THEN CURRENT_DATE
                ELSE (e.date_of_birth::date + make_interval(years => EXTRACT(YEAR FROM age(CURRENT_DATE, e.date_of_birth::date))::int + 1))::date
              END
            ) AS birthday
          FROM employees e
          LEFT JOIN hr_departments d ON d.id = e.department_id
          WHERE e.company_id = $1
            AND e.status = 'active'
            AND e.date_of_birth IS NOT NULL
        )
        SELECT id, name, department_name,
               to_char(birthday, 'YYYY-MM-DD') AS birthday,
               (birthday - CURRENT_DATE)::int AS days_until
        FROM next_bd
        WHERE birthday - CURRENT_DATE <= 30
        ORDER BY birthday
        LIMIT 6
        `,
        [companyId],
      ),
      pool.query(
        `
        SELECT
          COALESCE(NULLIF(TRIM(et.name), ''), NULLIF(TRIM(e.job_status), ''), 'Not set') AS name,
          COUNT(*)::int AS count
        FROM employees e
        LEFT JOIN hr_employee_type et ON et.id::text = e.employment_type_id::text
        WHERE e.company_id = $1 AND e.status = 'active'
        GROUP BY 1
        ORDER BY count DESC, name
        `,
        [companyId],
      ),
    ]);

    const t = totals.rows[0] ?? {};

    return {
      totals: {
        total: Number(t.total ?? 0),
        active: Number(t.active ?? 0),
        inactive: Number(t.inactive ?? 0),
        newThisMonth: Number(t.new_this_month ?? 0),
        departments: Number(t.departments ?? 0),
      },
      byDepartment: byDept.rows,
      byDesignation: byDesig.rows,
      byEmploymentType: byType.rows.map((r) => ({ name: r.name, count: Number(r.count) })),
      recentHires: recent.rows,
      upcomingBirthdays: birthdays.rows,
    };
  }
}
