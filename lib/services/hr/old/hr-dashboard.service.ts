// lib/services/hr/hr-dashboard.service.ts
// Figures for the HR Dashboard, from employees, attendance and leave only, for the chosen dates.
// The scope of the person's hr_dashboard.view permission decides whose figures they see
// (whole company, their own department, or just themselves).

import { runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import type { LeaveColor } from "@/types/hr/leave";
import type {
  HrDashboard,
  HrDashboardEmployeeLeave,
  HrDashboardEvent,
  HrDashboardQuery,
  HrDashboardUpdate,
  HrHeadcountPoint,
} from "@/types/hr/dashboard";

import { EMPLOYEE_NAME, resolveScope, scopeCondition } from "./hr-scope";

/** Someone counts as employed from their start date (or when their record was added) until they leave. */
const STARTED = "COALESCE(e.hire_date, e.created_at::date)";

/**
 * Employed at the end of `day`. Today also needs the Active status. Someone inactive without an
 * end date is never counted: there is no telling when they left.
 */
const employedOn = (day: string) => `(
  ${STARTED} <= ${day}
  AND (e.termination_date IS NULL OR e.termination_date > ${day})
  AND (COALESCE(e.status, 'active') = 'active' OR (e.termination_date IS NOT NULL AND ${day} < CURRENT_DATE))
)`;

/** Leave days inside the dates. A request that runs over an edge is split by calendar days, like the leave trend. */
const leaveDaysIn = (from: string, to: string) => `(
  r.total_days
  * (LEAST(r.end_date, ${to}) - GREATEST(r.start_date, ${from}) + 1)
  / (r.end_date - r.start_date + 1)
)`;

const DAY_MS = 86_400_000;

/** Bars of the headcount chart: days for up to a month, months for up to two years, otherwise years. */
function headcountUnit(from: string, to: string): "day" | "month" | "year" {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
  if (days <= 31) return "day";
  return days <= 731 ? "month" : "year";
}

export class HrDashboardService {
  static async get(ctx: AuthContext, query: HrDashboardQuery): Promise<HrDashboard> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 2);
    const base = [ctx.companyId, ...cond.params];

    // Open ends: from the first person's start date, and up to today.
    const bounds = await runQuery<{ today: string; first: string }>(
      `
      SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS today,
             to_char(LEAST(MIN(${STARTED}), CURRENT_DATE), 'YYYY-MM-DD') AS first
      FROM employees e
      WHERE e.company_id = $1 AND ${cond.sql}
      `,
      base,
    );
    const { today, first } = bounds.rows[0];
    const to = query.to ?? (query.from && query.from > today ? query.from : today);
    const from = query.from ?? (first < to ? first : to);
    const asOf = to < today ? to : today;
    const unit = headcountUnit(from, to);

    // Every query below takes the dates (or asOf) after the scope's own parameters.
    const a = `$${base.length + 1}::date`;
    const b = `$${base.length + 2}::date`;
    const dates = [...base, from, to];

    const [employees, movement, headcount, attendance, leaveTypes, leaveByEmployee, leaveCounts, upcoming, recent] =
      await Promise.all([
        runQuery<{ active: number; full_time: number; part_time: number; at_start: number }>(
          `
          SELECT
            COUNT(*) FILTER (WHERE ${employedOn(b)})::int AS active,
            COUNT(*) FILTER (WHERE ${employedOn(b)} AND e.job_status = 'full_time')::int AS full_time,
            COUNT(*) FILTER (WHERE ${employedOn(b)} AND e.job_status = 'part_time')::int AS part_time,
            COUNT(*) FILTER (WHERE ${employedOn(`(${a} - 1)`)})::int AS at_start
          FROM employees e
          WHERE e.company_id = $1 AND ${cond.sql}
          `,
          [...base, from, asOf],
        ),

        runQuery<{ joiners: number; leavers: number }>(
          `
          SELECT
            COUNT(*) FILTER (WHERE ${STARTED} BETWEEN ${a} AND LEAST(${b}, CURRENT_DATE))::int AS joiners,
            COUNT(*) FILTER (WHERE e.termination_date BETWEEN ${a} AND LEAST(${b}, CURRENT_DATE))::int AS leavers
          FROM employees e
          WHERE e.company_id = $1 AND ${cond.sql}
          `,
          dates,
        ),

        runQuery<HrHeadcountPoint>(
          `
          SELECT
            to_char(p.starts, 'YYYY-MM-DD') AS date,
            CASE WHEN p.starts > CURRENT_DATE THEN NULL ELSE COUNT(e.id)::int END AS count
          FROM (
            SELECT s::date AS starts,
                   LEAST((s + INTERVAL '1 ${unit}' - INTERVAL '1 day')::date, ${b}, CURRENT_DATE) AS ends
            FROM generate_series(date_trunc('${unit}', ${a}), ${b}, INTERVAL '1 ${unit}') AS s
          ) p
          LEFT JOIN employees e
            ON e.company_id = $1 AND ${cond.sql} AND ${employedOn("p.ends")}
          GROUP BY p.starts
          ORDER BY p.starts
          `,
          dates,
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
            AND a.attendance_date BETWEEN ${a} AND LEAST(${b}, CURRENT_DATE)
          `,
          dates,
        ),

        runQuery<{ id: string; name: string; color: LeaveColor; days: number }>(
          `
          SELECT t.id, t.name, t.color, COALESCE(SUM(${leaveDaysIn(a, b)}), 0)::float8 AS days
          FROM hr_leave_types t
          LEFT JOIN (
            hr_leave_requests r
            INNER JOIN employees e ON e.id = r.employee_id AND ${cond.sql}
          )
            ON r.leave_type_id = t.id
           AND r.status = 'approved'
           AND r.start_date <= ${b} AND r.end_date >= ${a}
          WHERE t.company_id = $1 AND t.status = 'active'
          GROUP BY t.id
          ORDER BY upper(t.code) = 'ANNUAL' DESC, days DESC, t.name
          `,
          dates,
        ),

        runQuery<Omit<HrDashboardEmployeeLeave, "days" | "offToday"> & { days: Record<string, number> | null; off_today: boolean }>(
          `
          SELECT
            e.id AS employee_id,
            ${EMPLOYEE_NAME} AS employee_name,
            e.employee_code,
            d.name AS department_name,
            (
              SELECT json_object_agg(x.leave_type_id, x.days)
              FROM (
                SELECT r.leave_type_id, SUM(${leaveDaysIn(a, b)})::float8 AS days
                FROM hr_leave_requests r
                WHERE r.employee_id = e.id AND r.status = 'approved'
                  AND r.start_date <= ${b} AND r.end_date >= ${a}
                GROUP BY r.leave_type_id
              ) x
            ) AS days,
            (
              SELECT COUNT(*)::int FROM hr_leave_requests r
              WHERE r.employee_id = e.id AND r.status = 'pending'
                AND r.start_date <= ${b} AND r.end_date >= ${a}
            ) AS pending,
            EXISTS (
              SELECT 1 FROM hr_leave_requests r
              WHERE r.employee_id = e.id AND r.status = 'approved'
                AND CURRENT_DATE BETWEEN r.start_date AND r.end_date
            ) AS off_today
          FROM employees e
          LEFT JOIN hr_departments d ON d.id = e.department_id
          WHERE e.company_id = $1 AND ${cond.sql}
          ORDER BY employee_name
          `,
          dates,
        ),

        runQuery<{ pending: number; pending_all: number; off_today: number }>(
          `
          SELECT
            COUNT(*) FILTER (
              WHERE r.status = 'pending' AND r.start_date <= ${b} AND r.end_date >= ${a}
            )::int AS pending,
            COUNT(*) FILTER (WHERE r.status = 'pending')::int AS pending_all,
            COUNT(DISTINCT r.employee_id) FILTER (
              WHERE r.status = 'approved' AND CURRENT_DATE BETWEEN r.start_date AND r.end_date
            )::int AS off_today
          FROM hr_leave_requests r
          INNER JOIN employees e ON e.id = r.employee_id
          WHERE r.company_id = $1 AND ${cond.sql}
          `,
          dates,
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
              AND r.end_date >= GREATEST(${a}, CURRENT_DATE)
              AND r.start_date <= ${b}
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
              AND e.hire_date BETWEEN ${a} AND ${b}
          )
          ORDER BY date, title
          LIMIT 6
          `,
          // "All time" has no end, so look two weeks ahead.
          query.to || (query.from && query.from > today) ? dates : [...base, from, addDays(today, 14)],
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
          WHERE u.at >= ${a} AND u.at < ${b} + 1
          ORDER BY u.at DESC
          LIMIT 5
          `,
          dates,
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

    const emp = employees.rows[0];
    const att = attendance.rows[0];
    const countable = att.present + att.half_day + att.absent;

    return {
      scope: scope.kind,
      today,
      asOf,
      employees: {
        active: emp.active,
        fullTime: emp.full_time,
        partTime: emp.part_time,
        notSet: Math.max(emp.active - emp.full_time - emp.part_time, 0),
        atStart: query.from && from <= today ? emp.at_start : null,
      },
      joiners: movement.rows[0].joiners,
      leavers: movement.rows[0].leavers,
      headcount: { unit, points: headcount.rows },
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
        takenByType: leaveTypes.rows.map((t) => ({ ...t, days: roundDays(t.days) })),
        byEmployee: leaveByEmployee.rows.map(({ off_today, days, ...row }) => ({
          ...row,
          days: Object.fromEntries(Object.entries(days ?? {}).map(([id, n]) => [id, roundDays(n)])),
          offToday: off_today,
        })),
        pending: leaveCounts.rows[0].pending,
        pendingAll: leaveCounts.rows[0].pending_all,
        offToday: leaveCounts.rows[0].off_today,
      },
      upcoming: upcoming.rows,
      recent: recent.rows,
    };
  }
}

const roundDays = (days: number) => Math.round(days * 10) / 10;

function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

const UPDATE_TEXT: Record<HrDashboardUpdate["kind"], (name: string, extra: string | null) => string> = {
  joined: (name) => `${name} joined the company`,
  left: (name) => `${name} left the company`,
  leave_approved: (name, type) => `${type ?? "Leave"} approved for ${name}`,
  leave_rejected: (name, type) => `${type ?? "Leave"} request from ${name} was rejected`,
  leave_requested: (name, type) => `${name} asked for ${type ?? "leave"}`,
};
