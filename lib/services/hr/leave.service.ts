// lib/services/hr/leave.service.ts

import type { PoolClient } from "pg";

import { runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import {
  computeLeave,
  describePartDay,
  formatClock,
  formatLeaveDays,
  isWorkingDay,
  leaveWindow,
  offDaysBetween,
  timeToMinutes,
  workdayMinutes,
  type LeavePeriod,
} from "@/lib/hr/leave-days";
import type {
  LeaveDecisionInput,
  LeaveFilter,
  LeaveRequestInput,
} from "@/lib/validations/leave.schema";
import type {
  EmployeeLeaveBalance,
  LeaveBalance,
  LeaveColor,
  LeaveEmployeeOption,
  LeaveOptions,
  LeaveRequest,
  LeaveSettings,
  LeaveStatus,
  LeaveSummary,
} from "@/types/hr/leave";

import {
  EMPLOYEE_NAME,
  resolveScope,
  scopeCondition,
  withTransaction,
  type ActorScope,
} from "./hr-scope";
import { ApprovalEngine } from "@/lib/services/approvals/approval-engine";
import { LeaveError, type AttendanceClash } from "./leave-error";
import { LeaveSettingsService } from "./leave-settings.service";
import { LeaveTypeService } from "./leave-type.service";

/** Annual leave follows each person's entitled holidays (HR record); other types use their own yearly days. */
const ALLOWANCE = `
  CASE
    WHEN upper(t.code) = 'ANNUAL' AND COALESCE(e.entitled_holidays, 0) > 0 THEN e.entitled_holidays::float8
    WHEN t.days_allowed > 0 THEN t.days_allowed::float8
    ELSE NULL
  END`;

const ALLOWANCE_SOURCE = `
  CASE
    WHEN upper(t.code) = 'ANNUAL' AND COALESCE(e.entitled_holidays, 0) > 0 THEN 'employee'
    WHEN t.days_allowed > 0 THEN 'company'
    ELSE NULL
  END`;

const REQUEST_SELECT = `
  SELECT
    r.id,
    r.leave_no,
    r.employee_id,
    ${EMPLOYEE_NAME} AS employee_name,
    e.employee_code,
    d.name AS department_name,
    r.leave_type_id,
    t.name AS leave_type_name,
    t.color AS leave_type_color,
    to_char(r.start_date, 'YYYY-MM-DD') AS start_date,
    to_char(r.end_date, 'YYYY-MM-DD') AS end_date,
    r.duration_type,
    to_char(r.start_time, 'HH24:MI') AS start_time,
    to_char(r.end_time, 'HH24:MI') AS end_time,
    ARRAY(SELECT to_char(x, 'YYYY-MM-DD') FROM unnest(r.counted_off_days) AS x ORDER BY x) AS counted_off_days,
    r.total_days::float8 AS total_days,
    r.reason,
    r.status,
    u.name AS decided_by_name,
    r.decided_at,
    r.decision_note,
    r.created_at,
    (
      SELECT count(*)::int FROM attachments x
      WHERE x.company_id = r.company_id AND x.module = 'leave' AND x.record_id = r.id
    ) AS attachment_count
  FROM hr_leave_requests r
  INNER JOIN employees e ON e.id = r.employee_id AND e.company_id = r.company_id
  INNER JOIN hr_leave_types t ON t.id = r.leave_type_id
  LEFT JOIN hr_departments d ON d.id = e.department_id
  LEFT JOIN users u ON u.id = r.decided_by
`;

function scopeDeniedMessage(scope: ActorScope): string {
  if (scope.kind === "department") return "You can only manage leave for people in your department.";
  if (scope.employeeId) return "You can only manage your own leave.";
  return "Your login isn't linked to an employee record, so you can't manage leave.";
}

async function findRequest(
  client: PoolClient,
  companyId: string,
  id: string,
  scope: ActorScope,
  lock: boolean,
): Promise<{ id: string; employee_id: string; status: LeaveStatus }> {
  const cond = scopeCondition(scope, 3);

  const result = await client.query<{ id: string; employee_id: string; status: LeaveStatus; in_scope: boolean }>(
    `
    SELECT r.id, r.employee_id, r.status, (${cond.sql}) AS in_scope
    FROM hr_leave_requests r
    INNER JOIN employees e ON e.id = r.employee_id
    WHERE r.id = $1 AND r.company_id = $2
    ${lock ? "FOR UPDATE OF r" : ""}
    `,
    [id, companyId, ...cond.params],
  );

  const row = result.rows[0];

  if (!row) throw new LeaveError("This leave request no longer exists.", 404);
  if (!row.in_scope) throw new LeaveError(scopeDeniedMessage(scope), 403);

  return row;
}

/** Days inside a full-day booking (working days, plus days off it counts) on which the person was marked as in. */
async function attendanceClashes(
  client: PoolClient,
  companyId: string,
  employeeId: string,
  start: string,
  end: string,
  countedOffDays: string[],
  settings: LeaveSettings,
): Promise<(AttendanceClash & { id: string })[]> {
  const result = await client.query<AttendanceClash & { id: string }>(
    `
    SELECT id, to_char(attendance_date, 'YYYY-MM-DD') AS date, attendance_no, status
    FROM hr_attendance
    WHERE company_id = $1 AND employee_id = $2 AND voided_at IS NULL
      AND status IN ('present', 'half_day')
      AND attendance_date BETWEEN $3::date AND $4::date
    ORDER BY attendance_date
    FOR UPDATE
    `,
    [companyId, employeeId, start, end],
  );

  return result.rows.filter((r) => isWorkingDay(r.date, settings) || countedOffDays.includes(r.date));
}

function clashDays(clashes: AttendanceClash[]): string {
  const days = clashes.map((c) =>
    new Date(`${c.date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }),
  );
  return days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}` : days[0];
}

async function validateRequest(
  client: PoolClient,
  companyId: string,
  scope: ActorScope,
  input: LeaveRequestInput,
  excludeId: string | null,
): Promise<{ period: LeavePeriod; days: number }> {
  const cond = scopeCondition(scope, 3);

  const employee = await client.query<{ name: string; status: string | null; in_scope: boolean }>(
    `
    SELECT ${EMPLOYEE_NAME} AS name, e.status, (${cond.sql}) AS in_scope
    FROM employees e
    WHERE e.id = $1 AND e.company_id = $2
    FOR UPDATE
    `,
    [input.employee_id, companyId, ...cond.params],
  );

  const emp = employee.rows[0];

  if (!emp) throw new LeaveError("That employee was not found.", 404);
  if (!emp.in_scope) throw new LeaveError(scopeDeniedMessage(scope), 403);
  if (emp.status && emp.status !== "active") {
    throw new LeaveError(`${emp.name} is not an active employee.`, 400);
  }

  if (input.start_date.slice(0, 4) !== input.end_date.slice(0, 4)) {
    throw new LeaveError(
      "Leave can't run across two years. Please split it into two requests, one for each year.",
      400,
    );
  }

  const settings = await LeaveSettingsService.get(companyId, client);
  const period = toPeriod(input, settings);
  const { days, minutes } = computeLeave(period, settings);

  if (days === 0) {
    throw new LeaveError(
      period.duration_type === "full"
        ? "Those dates are all days off, so there's nothing to book."
        : "That date is a day off, so there's nothing to book.",
      400,
    );
  }

  if (period.duration_type === "hours") {
    const window = leaveWindow(period, settings);
    const hours = `${formatClock(settings.work_start)} – ${formatClock(settings.work_end)}`;

    if (
      !window ||
      window[0] < timeToMinutes(settings.work_start) ||
      window[1] > timeToMinutes(settings.work_end)
    ) {
      throw new LeaveError(`Short leave has to be inside working hours (${hours}).`, 400);
    }

    if (minutes >= workdayMinutes(settings)) {
      throw new LeaveError("That covers the whole working day. Choose Full day instead.", 400);
    }
  }

  // A full day off can't be booked over a day they were already marked as in.
  if (period.duration_type === "full") {
    const clashes = await attendanceClashes(
      client,
      companyId,
      input.employee_id,
      input.start_date,
      input.end_date,
      input.counted_off_days,
      settings,
    );
    if (clashes.length) {
      throw new LeaveError(
        `${emp.name} was marked present on ${clashDays(clashes)}, so ${clashes.length > 1 ? "those days" : "that day"} can't be booked as a full day off. Change their attendance first, or book a half day or hours instead.`,
        409,
      );
    }
  }

  const type = await client.query<{ name: string; status: string; allowance: number | null }>(
    `
    SELECT t.name, t.status, ${ALLOWANCE} AS allowance
    FROM hr_leave_types t
    INNER JOIN employees e ON e.id = $3
    WHERE t.id = $1 AND t.company_id = $2
    `,
    [input.leave_type_id, companyId, input.employee_id],
  );

  const leaveType = type.rows[0];

  if (!leaveType) throw new LeaveError("That leave type was not found.", 404);
  if (leaveType.status !== "active") {
    throw new LeaveError(`${leaveType.name} is switched off and can't be booked.`, 400);
  }

  const overlap = await client.query<
    LeavePeriod & { leave_no: string; start_label: string; end_label: string }
  >(
    `
    SELECT leave_no,
           to_char(start_date, 'YYYY-MM-DD') AS start_date,
           to_char(end_date, 'YYYY-MM-DD') AS end_date,
           to_char(start_date, 'DD Mon YYYY') AS start_label,
           to_char(end_date, 'DD Mon YYYY') AS end_label,
           duration_type,
           to_char(start_time, 'HH24:MI') AS start_time,
           to_char(end_time, 'HH24:MI') AS end_time
    FROM hr_leave_requests
    WHERE company_id = $1
      AND employee_id = $2
      AND status IN ('pending', 'approved')
      AND start_date <= $4::date
      AND end_date >= $3::date
      AND ($5::uuid IS NULL OR id <> $5)
    ORDER BY start_date
    `,
    [companyId, input.employee_id, input.start_date, input.end_date, excludeId],
  );

  const mine = leaveWindow(period, settings);
  const clash = overlap.rows.find((other) => {
    const theirs = leaveWindow(other, settings);
    return !mine || !theirs || (mine[0] < theirs[1] && theirs[0] < mine[1]);
  });

  if (clash) {
    const range = clash.start_label === clash.end_label ? clash.start_label : `${clash.start_label} – ${clash.end_label}`;
    const part = describePartDay(clash, settings);
    throw new LeaveError(
      `${emp.name} already has leave booked at that time (${clash.leave_no}, ${range}${part ? `, ${part}` : ""}).`,
      409,
    );
  }

  if (leaveType.allowance !== null) {
    const used = await client.query<{ used: number }>(
      `
      SELECT COALESCE(SUM(total_days), 0)::float8 AS used
      FROM hr_leave_requests
      WHERE company_id = $1
        AND employee_id = $2
        AND leave_type_id = $3
        AND status IN ('pending', 'approved')
        AND date_part('year', start_date) = $4
        AND ($5::uuid IS NULL OR id <> $5)
      `,
      [companyId, input.employee_id, input.leave_type_id, Number(input.start_date.slice(0, 4)), excludeId],
    );

    const remaining = leaveType.allowance - used.rows[0].used;

    if (days > remaining) {
      throw new LeaveError(
        remaining <= 0
          ? `${emp.name} has no ${leaveType.name} left for ${input.start_date.slice(0, 4)}.`
          : `${emp.name} only has ${formatLeaveDays(remaining)} of ${leaveType.name} left for ${input.start_date.slice(0, 4)}, but this request needs ${formatLeaveDays(days)}.`,
        400,
      );
    }
  }

  return { period, days };
}

/** Keeps only what applies to the chosen duration, so stored rows stay clean. */
function toPeriod(input: LeaveRequestInput, settings: LeaveSettings): LeavePeriod {
  const full = input.duration_type === "full";
  const hours = input.duration_type === "hours";
  const offDays = full ? new Set(offDaysBetween(input.start_date, input.end_date, settings)) : new Set<string>();

  return {
    start_date: input.start_date,
    end_date: full ? input.end_date : input.start_date,
    duration_type: input.duration_type,
    start_time: hours ? (input.start_time ?? null) : null,
    end_time: hours ? (input.end_time ?? null) : null,
    counted_off_days: [...new Set(input.counted_off_days.filter((d) => offDays.has(d)))].sort(),
  };
}

export class LeaveService {
  static async options(ctx: AuthContext): Promise<LeaveOptions> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 2);

    const [employees, leaveTypes, settings] = await Promise.all([
      runQuery<LeaveEmployeeOption>(
        `
        SELECT e.id, ${EMPLOYEE_NAME} AS name, e.employee_code, d.name AS department_name
        FROM employees e
        LEFT JOIN hr_departments d ON d.id = e.department_id
        WHERE e.company_id = $1
          AND COALESCE(e.status, 'active') = 'active'
          AND ${cond.sql}
        ORDER BY name
        `,
        [ctx.companyId, ...cond.params],
      ),
      LeaveTypeService.list(ctx.companyId),
      LeaveSettingsService.get(ctx.companyId),
    ]);

    return {
      employees: employees.rows,
      leaveTypes: leaveTypes.filter((t) => t.status === "active"),
      myEmployeeId: scope.employeeId,
      settings,
    };
  }

  static async list(ctx: AuthContext, filter: LeaveFilter): Promise<LeaveRequest[]> {
    const scope = await resolveScope(ctx);
    const params: unknown[] = [ctx.companyId];
    const where = ["r.company_id = $1"];

    const cond = scopeCondition(scope, params.length + 1);
    where.push(cond.sql);
    params.push(...cond.params);

    if (filter.status) {
      params.push(filter.status);
      where.push(`r.status = $${params.length}`);
    }
    if (filter.employee_id) {
      params.push(filter.employee_id);
      where.push(`r.employee_id = $${params.length}`);
    }
    if (filter.leave_type_id) {
      params.push(filter.leave_type_id);
      where.push(`r.leave_type_id = $${params.length}`);
    }
    if (filter.from) {
      params.push(filter.from);
      where.push(`r.end_date >= $${params.length}::date`);
    }
    if (filter.to) {
      params.push(filter.to);
      where.push(`r.start_date <= $${params.length}::date`);
    }
    if (filter.search) {
      params.push(`%${filter.search}%`);
      where.push(
        `(${EMPLOYEE_NAME} ILIKE $${params.length} OR e.employee_code ILIKE $${params.length} OR r.leave_no ILIKE $${params.length} OR r.reason ILIKE $${params.length})`,
      );
    }

    const result = await runQuery<LeaveRequest>(
      `
      ${REQUEST_SELECT}
      WHERE ${where.join(" AND ")}
      ORDER BY (r.status = 'pending') DESC, r.start_date DESC, r.created_at DESC
      LIMIT 1000
      `,
      params,
    );

    return result.rows;
  }

  static async find(ctx: AuthContext, id: string): Promise<LeaveRequest> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 3);

    const result = await runQuery<LeaveRequest>(
      `${REQUEST_SELECT} WHERE r.id = $1 AND r.company_id = $2 AND ${cond.sql}`,
      [id, ctx.companyId, ...cond.params],
    );

    if (!result.rows[0]) throw new LeaveError("This leave request no longer exists.", 404);

    return result.rows[0];
  }

  static async summary(ctx: AuthContext, year: number): Promise<LeaveSummary> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 2);

    const [pending, offToday, upcoming, taken, monthly, balances] = await Promise.all([
      runQuery<{ count: number }>(
        `
        SELECT COUNT(*)::int AS count
        FROM hr_leave_requests r
        INNER JOIN employees e ON e.id = r.employee_id
        WHERE r.company_id = $1 AND r.status = 'pending' AND ${cond.sql}
        `,
        [ctx.companyId, ...cond.params],
      ),
      runQuery<LeaveRequest>(
        `
        ${REQUEST_SELECT}
        WHERE r.company_id = $1 AND ${cond.sql}
          AND r.status = 'approved'
          AND CURRENT_DATE BETWEEN r.start_date AND r.end_date
        ORDER BY employee_name
        `,
        [ctx.companyId, ...cond.params],
      ),
      runQuery<LeaveRequest>(
        `
        ${REQUEST_SELECT}
        WHERE r.company_id = $1 AND ${cond.sql}
          AND r.status IN ('approved', 'pending')
          AND r.start_date > CURRENT_DATE
          AND r.start_date <= CURRENT_DATE + 30
        ORDER BY r.start_date, employee_name
        LIMIT 8
        `,
        [ctx.companyId, ...cond.params],
      ),
      runQuery<{ days: number }>(
        `
        SELECT COALESCE(SUM(r.total_days), 0)::float8 AS days
        FROM hr_leave_requests r
        INNER JOIN employees e ON e.id = r.employee_id
        WHERE r.company_id = $1 AND ${cond.sql}
          AND r.status = 'approved'
          AND date_part('year', r.start_date) = $${cond.params.length + 2}
        `,
        [ctx.companyId, ...cond.params, year],
      ),
      // A request that runs over a month end is split between the months by calendar days.
      runQuery<{ year: number; month: number; days: number }>(
        `
        SELECT
          date_part('year', m)::int AS year,
          date_part('month', m)::int AS month,
          SUM(
            r.total_days
            * (LEAST(r.end_date, (m + INTERVAL '1 month - 1 day')::date) - GREATEST(r.start_date, m::date) + 1)
            / (r.end_date - r.start_date + 1)
          )::float8 AS days
        FROM hr_leave_requests r
        INNER JOIN employees e ON e.id = r.employee_id
        CROSS JOIN LATERAL generate_series(
          date_trunc('month', r.start_date), date_trunc('month', r.end_date), INTERVAL '1 month'
        ) AS m
        WHERE r.company_id = $1 AND ${cond.sql}
          AND r.status = 'approved'
          AND r.end_date >= make_date($${cond.params.length + 2}::int - 1, 1, 1)
          AND r.start_date <= make_date($${cond.params.length + 2}::int, 12, 31)
        GROUP BY 1, 2
        `,
        [ctx.companyId, ...cond.params, year],
      ),
      this.balances(ctx.companyId, scope, year),
    ]);

    const trend = { thisYear: Array<number>(12).fill(0), lastYear: Array<number>(12).fill(0) };
    for (const row of monthly.rows) {
      const days = Math.round(row.days * 10) / 10;
      if (row.year === year) trend.thisYear[row.month - 1] = days;
      else if (row.year === year - 1) trend.lastYear[row.month - 1] = days;
    }

    return {
      year,
      pendingCount: pending.rows[0].count,
      offToday: offToday.rows,
      upcoming: upcoming.rows,
      daysTakenThisYear: taken.rows[0].days,
      trend,
      balances,
    };
  }

  private static async balances(
    companyId: string,
    scope: ActorScope,
    year: number,
  ): Promise<EmployeeLeaveBalance[]> {
    const cond = scopeCondition(scope, 3);

    const result = await runQuery<
      LeaveBalance & {
        employee_id: string;
        employee_name: string;
        employee_code: string;
        department_name: string | null;
      }
    >(
      `
      SELECT
        e.id AS employee_id,
        ${EMPLOYEE_NAME} AS employee_name,
        e.employee_code,
        d.name AS department_name,
        t.id AS leave_type_id,
        t.name AS leave_type_name,
        t.color,
        upper(t.code) = 'ANNUAL' AS uses_entitlement,
        ${ALLOWANCE} AS allowance,
        ${ALLOWANCE_SOURCE} AS allowance_source,
        COALESCE(SUM(r.total_days) FILTER (WHERE r.status = 'approved'), 0)::float8 AS taken,
        COALESCE(SUM(r.total_days) FILTER (WHERE r.status = 'pending'), 0)::float8 AS pending
      FROM employees e
      INNER JOIN hr_leave_types t ON t.company_id = e.company_id AND t.status = 'active'
      LEFT JOIN hr_departments d ON d.id = e.department_id
      LEFT JOIN hr_leave_requests r
        ON r.employee_id = e.id
       AND r.leave_type_id = t.id
       AND r.status IN ('approved', 'pending')
       AND date_part('year', r.start_date) = $2
      WHERE e.company_id = $1
        AND COALESCE(e.status, 'active') = 'active'
        AND ${cond.sql}
      GROUP BY e.id, d.name, t.id
      ORDER BY employee_name, upper(t.code) = 'ANNUAL' DESC, t.days_allowed DESC, t.name
      `,
      [companyId, year, ...cond.params],
    );

    const byEmployee = new Map<string, EmployeeLeaveBalance>();

    for (const row of result.rows) {
      let entry = byEmployee.get(row.employee_id);

      if (!entry) {
        entry = {
          employee_id: row.employee_id,
          employee_name: row.employee_name,
          employee_code: row.employee_code,
          department_name: row.department_name,
          balances: [],
        };
        byEmployee.set(row.employee_id, entry);
      }

      entry.balances.push({
        leave_type_id: row.leave_type_id,
        leave_type_name: row.leave_type_name,
        color: row.color as LeaveColor,
        uses_entitlement: row.uses_entitlement,
        allowance: row.allowance,
        allowance_source: row.allowance_source,
        taken: row.taken,
        pending: row.pending,
        remaining: row.allowance === null ? null : row.allowance - row.taken - row.pending,
      });
    }

    return [...byEmployee.values()];
  }

  static async create(ctx: AuthContext, input: LeaveRequestInput): Promise<string> {
    const scope = await resolveScope(ctx);

    return withTransaction(async (client) => {
      const { period, days } = await validateRequest(client, ctx.companyId, scope, input, null);

      const inserted = await client.query<{ id: string; leave_no: string }>(
        `
        INSERT INTO hr_leave_requests (
          company_id, leave_no, employee_id, leave_type_id, start_date, end_date,
          duration_type, start_time, end_time, counted_off_days, total_days, reason, status, created_by
        )
        VALUES (
          $1, get_next_sequence($1, 'hr_leave'), $2, $3, $4, $5,
          $6, $7, $8, $9::date[], $10, NULLIF($11, ''), 'pending', $12
        )
        RETURNING id, leave_no
        `,
        [
          ctx.companyId,
          input.employee_id,
          input.leave_type_id,
          period.start_date,
          period.end_date,
          period.duration_type,
          period.start_time,
          period.end_time,
          period.counted_off_days,
          days,
          input.reason,
          ctx.userId,
        ],
      );

      const leaveId = inserted.rows[0].id;
      const leaveNo = inserted.rows[0].leave_no;
      const metaRes = await client.query<{ employee_name: string; leave_type_name: string }>(
        `
        SELECT ${EMPLOYEE_NAME} AS employee_name, t.name AS leave_type_name
        FROM employees e
        INNER JOIN hr_leave_types t ON t.id = $3
        WHERE e.id = $1 AND e.company_id = $2
        `,
        [input.employee_id, ctx.companyId, input.leave_type_id],
      );
      const meta = metaRes.rows[0];

      await ApprovalEngine.routeRequest(client, {
        companyId: ctx.companyId,
        documentType: "employee_leave",
        recordId: leaveId,
        recordNo: leaveNo,
        title: `${meta?.leave_type_name ?? "Leave"} · ${formatLeaveDays(days)}`,
        summary: `${meta?.employee_name ?? "Employee"} (${period.start_date} to ${period.end_date})`,
        requesterEmployeeId: input.employee_id,
        requesterUserId: ctx.userId,
        metadata: {
          leave_type_name: meta?.leave_type_name ?? null,
          start_date: period.start_date,
          end_date: period.end_date,
          total_days: days,
          duration_type: period.duration_type,
        },
      });

      return leaveId;
    });
  }

  static async update(ctx: AuthContext, id: string, input: LeaveRequestInput): Promise<void> {
    const scope = await resolveScope(ctx);

    await withTransaction(async (client) => {
      const current = await findRequest(client, ctx.companyId, id, scope, true);

      if (current.status !== "pending") {
        throw new LeaveError("Only requests that are still waiting for approval can be changed.", 409);
      }

      const { period, days } = await validateRequest(client, ctx.companyId, scope, input, id);

      await client.query(
        `
        UPDATE hr_leave_requests
        SET employee_id = $3, leave_type_id = $4, start_date = $5, end_date = $6,
            duration_type = $7, start_time = $8, end_time = $9, counted_off_days = $10::date[],
            total_days = $11, reason = NULLIF($12, ''), updated_at = now()
        WHERE id = $1 AND company_id = $2
        `,
        [
          id,
          ctx.companyId,
          input.employee_id,
          input.leave_type_id,
          period.start_date,
          period.end_date,
          period.duration_type,
          period.start_time,
          period.end_time,
          period.counted_off_days,
          days,
          input.reason,
        ],
      );
    });
  }

  /** The person (or whoever may change their leave) takes back a request that hasn't been decided yet. Kept as cancelled. */
  static async withdraw(ctx: AuthContext, id: string): Promise<void> {
    const scope = await resolveScope(ctx);

    await withTransaction(async (client) => {
      const current = await findRequest(client, ctx.companyId, id, scope, true);

      if (current.status !== "pending") {
        throw new LeaveError(
          current.status === "approved"
            ? "This leave is already approved. Ask HR to cancel it."
            : `This request has already been ${current.status}.`,
          409,
        );
      }

      await client.query(
        `
        UPDATE hr_leave_requests
        SET status = 'cancelled', decided_by = $3, decided_at = now(),
            decision_note = 'Withdrawn before a decision', updated_at = now()
        WHERE id = $1 AND company_id = $2
        `,
        [id, ctx.companyId, ctx.userId],
      );

      await ApprovalEngine.syncStatus(client, {
        companyId: ctx.companyId,
        documentType: "employee_leave",
        recordId: id,
        status: "cancelled",
        action: "cancelled",
        actorUserId: ctx.userId,
        note: "Withdrawn before a decision",
      });
    });
  }

  /**
   * Approving full-day leave over days the person was marked present: refuse with the list of days
   * unless the approver confirmed, then record those days as on leave.
   */
  private static async settleAttendance(
    client: PoolClient,
    ctx: AuthContext,
    id: string,
    convert: boolean,
  ): Promise<void> {
    const req = await client.query<{
      employee_id: string;
      name: string;
      leave_no: string;
      duration_type: string;
      start_date: string;
      end_date: string;
      counted_off_days: string[];
    }>(
      `
      SELECT r.employee_id, ${EMPLOYEE_NAME} AS name, r.leave_no, r.duration_type,
             to_char(r.start_date, 'YYYY-MM-DD') AS start_date, to_char(r.end_date, 'YYYY-MM-DD') AS end_date,
             ARRAY(SELECT to_char(x, 'YYYY-MM-DD') FROM unnest(r.counted_off_days) AS x) AS counted_off_days
      FROM hr_leave_requests r
      INNER JOIN employees e ON e.id = r.employee_id
      WHERE r.id = $1 AND r.company_id = $2
      `,
      [id, ctx.companyId],
    );

    const r = req.rows[0];
    if (!r || r.duration_type !== "full") return;

    // Same lock attendance marking takes, so nobody is marked in while this is decided.
    await client.query(`SELECT 1 FROM employees WHERE id = $1 FOR UPDATE`, [r.employee_id]);

    const settings = await LeaveSettingsService.get(ctx.companyId, client);
    const clashes = await attendanceClashes(
      client,
      ctx.companyId,
      r.employee_id,
      r.start_date,
      r.end_date,
      r.counted_off_days,
      settings,
    );

    if (!clashes.length) return;

    if (!convert) {
      throw new LeaveError(
        `${r.name} was marked present on ${clashDays(clashes)}. Approving will change ${clashes.length > 1 ? "those days" : "that day"} to on leave.`,
        409,
        clashes.map(({ date, attendance_no, status }) => ({ date, attendance_no, status })),
      );
    }

    await client.query(
      `
      UPDATE hr_attendance
      SET status = 'leave', check_in = NULL, check_out = NULL, break_minutes = 0,
          worked_minutes = 0, late_minutes = 0, early_leave_minutes = 0, overtime_minutes = 0,
          remarks = $3, updated_by = $4, updated_at = now()
      WHERE company_id = $1 AND id = ANY($2::uuid[])
      `,
      [ctx.companyId, clashes.map((c) => c.id), `Changed to leave when ${r.leave_no} was approved`, ctx.userId],
    );
  }

  static async decideInTransaction(
    client: PoolClient,
    ctx: AuthContext,
    id: string,
    input: LeaveDecisionInput,
  ): Promise<"approved" | "rejected" | "cancelled"> {
    const result = await client.query<{ id: string; employee_id: string; status: LeaveStatus }>(
      `
      SELECT id, employee_id, status
      FROM hr_leave_requests
      WHERE id = $1 AND company_id = $2
      FOR UPDATE
      `,
      [id, ctx.companyId],
    );
    const current = result.rows[0];
    if (!current) throw new LeaveError("This leave request no longer exists.", 404);

    const next: "approved" | "rejected" | "cancelled" =
      input.action === "approve" ? "approved" : input.action === "reject" ? "rejected" : "cancelled";

    if ((input.action === "approve" || input.action === "reject") && current.status !== "pending") {
      throw new LeaveError(`This request has already been ${current.status}.`, 409);
    }

    if (input.action === "cancel" && current.status !== "approved") {
      throw new LeaveError("Only approved leave can be cancelled.", 409);
    }

    if (input.action === "approve") {
      await LeaveService.settleAttendance(client, ctx, id, input.convert_attendance);
    }

    await client.query(
      `
      UPDATE hr_leave_requests
      SET status = $3, decided_by = $4, decided_at = now(), decision_note = NULLIF($5, ''), updated_at = now()
      WHERE id = $1 AND company_id = $2
      `,
      [id, ctx.companyId, next, ctx.userId, input.note],
    );

    return next;
  }

  static async decide(ctx: AuthContext, id: string, input: LeaveDecisionInput): Promise<LeaveStatus> {
    const scope = await resolveScope(ctx);

    return withTransaction(async (client) => {
      const current = await findRequest(client, ctx.companyId, id, scope, true);

      if (!ctx.isAdmin && scope.employeeId && current.employee_id === scope.employeeId) {
        throw new LeaveError("You can't approve or reject your own leave. Ask your manager or HR.", 403);
      }

      const next = await LeaveService.decideInTransaction(client, ctx, id, input);

      await ApprovalEngine.syncStatus(client, {
        companyId: ctx.companyId,
        documentType: "employee_leave",
        recordId: id,
        status: next,
        action: next,
        actorUserId: ctx.userId,
        note: input.note,
      });

      return next;
    });
  }
}
