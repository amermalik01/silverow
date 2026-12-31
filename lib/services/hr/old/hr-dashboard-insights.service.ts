// lib/services/hr/hr-dashboard-insights.service.ts
// Attendance and leave figures for the HR dashboard widgets, limited to the
// people the signed-in user may see (company / department / own).

import { runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import { EMPLOYEE_NAME, resolveScope, scopeCondition } from "./hr-scope";

export const DASHBOARD_PERIODS = [
  "this_month",
  "last_month",
  "last_30_days",
  "this_year",
  "last_year",
] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

/** [from, to] as SQL date expressions for a period. */
function periodSql(period: DashboardPeriod): { from: string; to: string } {
  switch (period) {
    case "last_month":
      return {
        from: `(date_trunc('month', CURRENT_DATE) - interval '1 month')::date`,
        to: `(date_trunc('month', CURRENT_DATE) - interval '1 day')::date`,
      };
    case "last_30_days":
      return { from: `(CURRENT_DATE - 29)`, to: `CURRENT_DATE` };
    case "this_year":
      return { from: `date_trunc('year', CURRENT_DATE)::date`, to: `CURRENT_DATE` };
    case "last_year":
      return {
        from: `(date_trunc('year', CURRENT_DATE) - interval '1 year')::date`,
        to: `(date_trunc('year', CURRENT_DATE) - interval '1 day')::date`,
      };
    default:
      return { from: `date_trunc('month', CURRENT_DATE)::date`, to: `CURRENT_DATE` };
  }
}

export interface AttendanceInsights {
  period: DashboardPeriod;
  from: string;
  to: string;
  granularity: "day" | "month";
  totals: {
    present: number;
    half_day: number;
    absent: number;
    leave: number;
    holiday: number;
    late: number;
    avg_worked_minutes: number;
    attendance_rate: number | null;
  };
  series: { label: string; present: number; half_day: number; absent: number; leave: number }[];
}

export interface LeaveInsights {
  period: DashboardPeriod;
  from: string;
  to: string;
  byStatus: { pending: number; approved: number; rejected: number; cancelled: number };
  approvedDays: number;
  onLeaveToday: number;
  byType: { name: string; color: string; days: number; requests: number }[];
  upcoming: {
    id: string;
    employee_name: string;
    leave_type_name: string;
    leave_type_color: string;
    start_date: string;
    end_date: string;
    total_days: number;
  }[];
}

export class HrDashboardInsightsService {
  static async attendance(ctx: AuthContext, period: DashboardPeriod): Promise<AttendanceInsights> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 2);
    const { from, to } = periodSql(period);
    const params = [ctx.companyId, ...cond.params];

    const range = await runQuery<{ from: string; to: string; days: number }>(
      `SELECT to_char(${from}, 'YYYY-MM-DD') AS "from", to_char(${to}, 'YYYY-MM-DD') AS "to", (${to} - ${from} + 1)::int AS days`,
    );
    const { from: fromStr, to: toStr, days } = range.rows[0];
    const granularity: "day" | "month" = days <= 62 ? "day" : "month";

    const base = `
      FROM hr_attendance a
      INNER JOIN employees e ON e.id = a.employee_id AND e.company_id = a.company_id
      WHERE a.company_id = $1
        AND a.voided_at IS NULL
        AND a.attendance_date BETWEEN ${from} AND ${to}
        AND ${cond.sql}
    `;

    const [totals, series] = await Promise.all([
      runQuery<Record<string, string | number | null>>(
        `
        SELECT
          COUNT(*) FILTER (WHERE a.status = 'present')::int AS present,
          COUNT(*) FILTER (WHERE a.status = 'half_day')::int AS half_day,
          COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent,
          COUNT(*) FILTER (WHERE a.status = 'leave')::int AS leave,
          COUNT(*) FILTER (WHERE a.status = 'holiday')::int AS holiday,
          COUNT(*) FILTER (WHERE COALESCE(a.late_minutes, 0) > 0)::int AS late,
          COALESCE(AVG(NULLIF(a.worked_minutes, 0)) FILTER (WHERE a.status IN ('present', 'half_day')), 0)::float8 AS avg_worked_minutes
        ${base}
        `,
        params,
      ),
      runQuery<{ label: string; present: number; half_day: number; absent: number; leave: number }>(
        granularity === "day"
          ? `
            WITH slots AS (
              SELECT generate_series(${from}, ${to}, interval '1 day')::date AS d
            ),
            counts AS (
              SELECT a.attendance_date::date AS d,
                     COUNT(*) FILTER (WHERE a.status = 'present')::int AS present,
                     COUNT(*) FILTER (WHERE a.status = 'half_day')::int AS half_day,
                     COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent,
                     COUNT(*) FILTER (WHERE a.status = 'leave')::int AS leave
              ${base}
              GROUP BY 1
            )
            SELECT to_char(slots.d, 'YYYY-MM-DD') AS label,
                   COALESCE(c.present, 0) AS present, COALESCE(c.half_day, 0) AS half_day,
                   COALESCE(c.absent, 0) AS absent, COALESCE(c.leave, 0) AS leave
            FROM slots LEFT JOIN counts c ON c.d = slots.d
            ORDER BY slots.d
            `
          : `
            WITH slots AS (
              SELECT generate_series(date_trunc('month', ${from}), date_trunc('month', ${to}), interval '1 month')::date AS m
            ),
            counts AS (
              SELECT date_trunc('month', a.attendance_date)::date AS m,
                     COUNT(*) FILTER (WHERE a.status = 'present')::int AS present,
                     COUNT(*) FILTER (WHERE a.status = 'half_day')::int AS half_day,
                     COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent,
                     COUNT(*) FILTER (WHERE a.status = 'leave')::int AS leave
              ${base}
              GROUP BY 1
            )
            SELECT to_char(slots.m, 'YYYY-MM') AS label,
                   COALESCE(c.present, 0) AS present, COALESCE(c.half_day, 0) AS half_day,
                   COALESCE(c.absent, 0) AS absent, COALESCE(c.leave, 0) AS leave
            FROM slots LEFT JOIN counts c ON c.m = slots.m
            ORDER BY slots.m
            `,
        params,
      ),
    ]);

    const t = totals.rows[0] ?? {};
    const present = Number(t.present ?? 0);
    const halfDay = Number(t.half_day ?? 0);
    const absent = Number(t.absent ?? 0);
    const worked = present + halfDay + absent;

    return {
      period,
      from: fromStr,
      to: toStr,
      granularity,
      totals: {
        present,
        half_day: halfDay,
        absent,
        leave: Number(t.leave ?? 0),
        holiday: Number(t.holiday ?? 0),
        late: Number(t.late ?? 0),
        avg_worked_minutes: Math.round(Number(t.avg_worked_minutes ?? 0)),
        attendance_rate: worked > 0 ? Math.round(((present + halfDay * 0.5) / worked) * 1000) / 10 : null,
      },
      series: series.rows.map((r) => ({
        label: r.label,
        present: Number(r.present),
        half_day: Number(r.half_day),
        absent: Number(r.absent),
        leave: Number(r.leave),
      })),
    };
  }

  static async leaves(ctx: AuthContext, period: DashboardPeriod): Promise<LeaveInsights> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 2);
    const { from, to } = periodSql(period);
    const params = [ctx.companyId, ...cond.params];

    const base = `
      FROM hr_leave_requests r
      INNER JOIN employees e ON e.id = r.employee_id AND e.company_id = r.company_id
      INNER JOIN hr_leave_types t ON t.id = r.leave_type_id
      WHERE r.company_id = $1
        AND ${cond.sql}
    `;
    const inPeriod = `r.start_date <= ${to} AND r.end_date >= ${from}`;

    const [range, status, byType, today, upcoming] = await Promise.all([
      runQuery<{ from: string; to: string }>(
        `SELECT to_char(${from}, 'YYYY-MM-DD') AS "from", to_char(${to}, 'YYYY-MM-DD') AS "to"`,
      ),
      runQuery<Record<string, number>>(
        `
        SELECT
          COUNT(*) FILTER (WHERE r.status = 'pending')::int AS pending,
          COUNT(*) FILTER (WHERE r.status = 'approved')::int AS approved,
          COUNT(*) FILTER (WHERE r.status = 'rejected')::int AS rejected,
          COUNT(*) FILTER (WHERE r.status = 'cancelled')::int AS cancelled,
          COALESCE(SUM(r.total_days) FILTER (WHERE r.status = 'approved'), 0)::float8 AS approved_days
        ${base} AND ${inPeriod}
        `,
        params,
      ),
      runQuery<{ name: string; color: string; days: number; requests: number }>(
        `
        SELECT t.name, COALESCE(t.color, 'slate') AS color,
               COALESCE(SUM(r.total_days), 0)::float8 AS days,
               COUNT(*)::int AS requests
        ${base} AND ${inPeriod} AND r.status = 'approved'
        GROUP BY t.name, t.color
        ORDER BY days DESC
        `,
        params,
      ),
      runQuery<{ count: number }>(
        `
        SELECT COUNT(DISTINCT r.employee_id)::int AS count
        ${base} AND r.status = 'approved' AND CURRENT_DATE BETWEEN r.start_date AND r.end_date
        `,
        params,
      ),
      runQuery<LeaveInsights["upcoming"][number]>(
        `
        SELECT r.id, ${EMPLOYEE_NAME} AS employee_name,
               t.name AS leave_type_name, COALESCE(t.color, 'slate') AS leave_type_color,
               to_char(r.start_date, 'YYYY-MM-DD') AS start_date,
               to_char(r.end_date, 'YYYY-MM-DD') AS end_date,
               r.total_days::float8 AS total_days
        ${base} AND r.status = 'approved' AND r.end_date >= CURRENT_DATE AND r.start_date <= CURRENT_DATE + 30
        ORDER BY r.start_date
        LIMIT 5
        `,
        params,
      ),
    ]);

    const s = status.rows[0] ?? {};

    return {
      period,
      from: range.rows[0].from,
      to: range.rows[0].to,
      byStatus: {
        pending: Number(s.pending ?? 0),
        approved: Number(s.approved ?? 0),
        rejected: Number(s.rejected ?? 0),
        cancelled: Number(s.cancelled ?? 0),
      },
      approvedDays: Number(s.approved_days ?? 0),
      onLeaveToday: Number(today.rows[0]?.count ?? 0),
      byType: byType.rows.map((r) => ({ ...r, days: Number(r.days), requests: Number(r.requests) })),
      upcoming: upcoming.rows.map((r) => ({ ...r, total_days: Number(r.total_days) })),
    };
  }
}
