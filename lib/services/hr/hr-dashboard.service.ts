// lib/services/hr/hr-dashboard.service.ts
// Figures for the HR Dashboard, from employees, attendance and leave only.
// The scope of the person's hr_dashboard.view permission decides whose figures they see
// (whole company, their own department, or just themselves).

import { runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import type { LeaveColor } from "@/types/hr/leave";
import type { HrDashboard, HrDashboardEvent, HrDashboardUpdate } from "@/types/hr/dashboard";

import { EMPLOYEE_NAME, resolveScope, scopeCondition } from "./hr-scope";

/** Someone counts as employed from their start date (or when their record was added) until they leave. */
const STARTED = "COALESCE(e.hire_date, e.created_at::date)";

export class HrDashboardService {
  static async get(ctx: AuthContext): Promise<HrDashboard> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 2);
    const base = [ctx.companyId, ...cond.params];

    const [today, employees, movement, trend, attendance, leaveTaken, leaveCounts, upcoming, recent] =
      await Promise.all([
        runQuery<{ year: number; month: number; label: string }>(
          `SELECT date_part('year', CURRENT_DATE)::int AS year,
                  date_part('month', CURRENT_DATE)::int AS month,
                  to_char(CURRENT_DATE, 'FMMonth YYYY') AS label`,
        ),

        runQuery<{ active: number; full_time: number; part_time: number; at_year_start: number }>(
          `
          SELECT
            COUNT(*) FILTER (WHERE COALESCE(e.status, 'active') = 'active')::int AS active,
            COUNT(*) FILTER (WHERE COALESCE(e.status, 'active') = 'active' AND e.job_status = 'full_time')::int AS full_time,
            COUNT(*) FILTER (WHERE COALESCE(e.status, 'active') = 'active' AND e.job_status = 'part_time')::int AS part_time,
            COUNT(*) FILTER (
              WHERE ${STARTED} < date_trunc('year', CURRENT_DATE)::date
                AND (e.termination_date IS NULL OR e.termination_date >= date_trunc('year', CURRENT_DATE)::date)
            )::int AS at_year_start
          FROM employees e
          WHERE e.company_id = $1 AND ${cond.sql}
          `,
          base,
        ),

        runQuery<{ joiners: number; leavers: number }>(
          `
          SELECT
            COUNT(*) FILTER (
              WHERE e.hire_date >= date_trunc('year', CURRENT_DATE)::date AND e.hire_date <= CURRENT_DATE
            )::int AS joiners,
            COUNT(*) FILTER (
              WHERE e.termination_date >= date_trunc('year', CURRENT_DATE)::date AND e.termination_date <= CURRENT_DATE
            )::int AS leavers
          FROM employees e
          WHERE e.company_id = $1 AND ${cond.sql}
          `,
          base,
        ),

        runQuery<{ month: number; headcount: number }>(
          `
          SELECT
            date_part('month', m)::int AS month,
            COUNT(e.id)::int AS headcount
          FROM generate_series(
            date_trunc('year', CURRENT_DATE), date_trunc('month', CURRENT_DATE), INTERVAL '1 month'
          ) AS m
          LEFT JOIN employees e
            ON e.company_id = $1 AND ${cond.sql}
           AND ${STARTED} <= LEAST((m + INTERVAL '1 month - 1 day')::date, CURRENT_DATE)
           AND (e.termination_date IS NULL OR e.termination_date > LEAST((m + INTERVAL '1 month - 1 day')::date, CURRENT_DATE))
          GROUP BY m
          ORDER BY m
          `,
          base,
        ),

        runQuery<{ present: number; half_day: number; absent: number; on_leave: number; holiday: number; late: number }>(
          `
          SELECT
            COUNT(*) FILTER (WHERE a.status = 'present')::int AS present,
            COUNT(*) FILTER (WHERE a.status = 'half_day')::int AS half_day,
            COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent,
            COUNT(*) FILTER (WHERE a.status = 'leave')::int AS on_leave,
            COUNT(*) FILTER (WHERE a.status = 'holiday')::int AS holiday,
            COUNT(*) FILTER (WHERE a.status IN ('present', 'half_day') AND COALESCE(a.late_minutes, 0) > 0)::int AS late
          FROM hr_attendance a
          INNER JOIN employees e ON e.id = a.employee_id
          WHERE a.company_id = $1 AND ${cond.sql}
            AND a.voided_at IS NULL
            AND a.attendance_date >= date_trunc('month', CURRENT_DATE)::date
            AND a.attendance_date <= CURRENT_DATE
          `,
          base,
        ),

        runQuery<{ id: string; name: string; color: LeaveColor; days: number }>(
          `
          SELECT t.id, t.name, t.color, COALESCE(SUM(r.total_days), 0)::float8 AS days
          FROM hr_leave_types t
          LEFT JOIN (
            hr_leave_requests r
            INNER JOIN employees e ON e.id = r.employee_id AND ${cond.sql}
          )
            ON r.leave_type_id = t.id
           AND r.status = 'approved'
           AND date_part('year', r.start_date) = date_part('year', CURRENT_DATE)
          WHERE t.company_id = $1 AND t.status = 'active'
          GROUP BY t.id
          ORDER BY upper(t.code) = 'ANNUAL' DESC, days DESC, t.name
          `,
          base,
        ),

        runQuery<{ pending: number; off_today: number }>(
          `
          SELECT
            COUNT(*) FILTER (WHERE r.status = 'pending')::int AS pending,
            COUNT(DISTINCT r.employee_id) FILTER (
              WHERE r.status = 'approved' AND CURRENT_DATE BETWEEN r.start_date AND r.end_date
            )::int AS off_today
          FROM hr_leave_requests r
          INNER JOIN employees e ON e.id = r.employee_id
          WHERE r.company_id = $1 AND ${cond.sql}
          `,
          base,
        ),

        runQuery<HrDashboardEvent>(
          `
          (
            SELECT r.id::text AS id, 'leave' AS kind,
                   to_char(r.start_date, 'YYYY-MM-DD') AS date,
                   to_char(r.end_date, 'YYYY-MM-DD') AS end_date,
                   ${EMPLOYEE_NAME} AS title,
                   t.name AS subtitle,
                   t.color AS color,
                   r.status AS status
            FROM hr_leave_requests r
            INNER JOIN employees e ON e.id = r.employee_id
            INNER JOIN hr_leave_types t ON t.id = r.leave_type_id
            WHERE r.company_id = $1 AND ${cond.sql}
              AND r.status IN ('approved', 'pending')
              AND r.end_date >= CURRENT_DATE
              AND r.start_date <= CURRENT_DATE + 14
          )
          UNION ALL
          (
            SELECT e.id::text, 'joining',
                   to_char(e.hire_date, 'YYYY-MM-DD'), NULL,
                   ${EMPLOYEE_NAME},
                   COALESCE(NULLIF(e.job_title, ''), 'Starts work'),
                   NULL, NULL
            FROM employees e
            WHERE e.company_id = $1 AND ${cond.sql}
              AND e.hire_date > CURRENT_DATE
              AND e.hire_date <= CURRENT_DATE + 14
          )
          ORDER BY date, title
          LIMIT 6
          `,
          base,
        ),

        runQuery<{ id: string; kind: HrDashboardUpdate["kind"]; employee_name: string; extra: string | null; date: string }>(
          `
          SELECT u.id, u.kind, u.employee_name, u.extra, to_char(u.at, 'YYYY-MM-DD"T"HH24:MI:SS') AS date
          FROM (
            SELECT e.id::text || ':joined' AS id, 'joined' AS kind, ${EMPLOYEE_NAME} AS employee_name,
                   NULL AS extra, e.hire_date::timestamp AS at
            FROM employees e
            WHERE e.company_id = $1 AND ${cond.sql} AND e.hire_date IS NOT NULL AND e.hire_date <= CURRENT_DATE
            UNION ALL
            SELECT e.id::text || ':left', 'left', ${EMPLOYEE_NAME}, NULL, e.termination_date::timestamp
            FROM employees e
            WHERE e.company_id = $1 AND ${cond.sql} AND e.termination_date IS NOT NULL AND e.termination_date <= CURRENT_DATE
            UNION ALL
            SELECT r.id::text || ':' || r.status,
                   CASE r.status WHEN 'approved' THEN 'leave_approved' ELSE 'leave_rejected' END,
                   ${EMPLOYEE_NAME}, t.name, r.decided_at
            FROM hr_leave_requests r
            INNER JOIN employees e ON e.id = r.employee_id
            INNER JOIN hr_leave_types t ON t.id = r.leave_type_id
            WHERE r.company_id = $1 AND ${cond.sql} AND r.status IN ('approved', 'rejected') AND r.decided_at IS NOT NULL
            UNION ALL
            SELECT r.id::text || ':requested', 'leave_requested', ${EMPLOYEE_NAME}, t.name, r.created_at
            FROM hr_leave_requests r
            INNER JOIN employees e ON e.id = r.employee_id
            INNER JOIN hr_leave_types t ON t.id = r.leave_type_id
            WHERE r.company_id = $1 AND ${cond.sql} AND r.status = 'pending'
          ) u
          ORDER BY u.at DESC
          LIMIT 5
          `,
          base,
        ).then((res) => ({
          rows: res.rows.map(
            (r): HrDashboardUpdate => ({
              id: r.id,
              kind: r.kind,
              employee_name: r.employee_name,
              date: r.date,
              text: UPDATE_TEXT[r.kind](r.employee_name, r.extra),
            }),
          ),
        })),
      ]);

    const { year, month, label } = today.rows[0];
    const emp = employees.rows[0];
    const att = attendance.rows[0];
    const countable = att.present + att.half_day + att.absent;

    const headcountTrend: (number | null)[] = Array<number | null>(12).fill(null);
    for (const row of trend.rows) headcountTrend[row.month - 1] = row.headcount;

    return {
      scope: scope.kind,
      year,
      monthLabel: label,
      employees: {
        active: emp.active,
        fullTime: emp.full_time,
        partTime: emp.part_time,
        notSet: Math.max(emp.active - emp.full_time - emp.part_time, 0),
        atYearStart: emp.at_year_start,
      },
      newJoinersYtd: movement.rows[0].joiners,
      leaversYtd: movement.rows[0].leavers,
      headcountTrend: headcountTrend.map((v, i) => (i < month ? (v ?? 0) : null)),
      attendance: {
        present: att.present,
        halfDay: att.half_day,
        absent: att.absent,
        onLeave: att.on_leave,
        holiday: att.holiday,
        late: att.late,
        rate: countable > 0 ? Math.round(((att.present + att.half_day * 0.5) / countable) * 1000) / 10 : null,
      },
      leave: {
        takenByType: leaveTaken.rows,
        pending: leaveCounts.rows[0].pending,
        offToday: leaveCounts.rows[0].off_today,
      },
      upcoming: upcoming.rows,
      recent: recent.rows,
    };
  }
}

const UPDATE_TEXT: Record<HrDashboardUpdate["kind"], (name: string, extra: string | null) => string> = {
  joined: (name) => `${name} joined the company`,
  left: (name) => `${name} left the company`,
  leave_approved: (name, type) => `${type ?? "Leave"} approved for ${name}`,
  leave_rejected: (name, type) => `${type ?? "Leave"} request from ${name} was rejected`,
  leave_requested: (name, type) => `${name} asked for ${type ?? "leave"}`,
};
