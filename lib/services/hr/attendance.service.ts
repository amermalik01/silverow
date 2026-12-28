// lib/services/hr/attendance.service.ts

import type { PoolClient } from "pg";

import { runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import { checkNetwork } from "@/lib/hr/attendance-network";
import { cameIn, computeAttendance } from "@/lib/hr/attendance-time";
import { halfDayBreak, isWorkingDay, minutesToTime } from "@/lib/hr/leave-days";
import type {
  AttendanceBulkInput,
  AttendanceClockInput,
  AttendanceFilter,
  AttendanceInput,
  AttendanceRestoreInput,
  AttendanceUpdateInput,
} from "@/lib/validations/hr/attendance.schema";
import type {
  AttendanceBulkResult,
  AttendanceCell,
  AttendanceDay,
  AttendanceEmployee,
  AttendanceMonth,
  AttendanceOptions,
  AttendanceRecord,
  AttendanceSettings,
  AttendanceStatus,
  AttendanceVersion,
  DayLeave,
} from "@/types/hr/attendance";
import type { LeaveSettings } from "@/types/hr/leave";

import { AttendanceError } from "./attendance-error";
import { AttendanceSettingsService } from "./attendance-settings.service";
import {
  EMPLOYEE_NAME,
  resolveScope,
  scopeCondition,
  withTransaction,
  type ActorScope,
} from "./hr-scope";
import { LeaveSettingsService } from "./leave-settings.service";

/** Exact change marker (microseconds), used so undo / redo never overwrite someone else's newer change. */
const VERSION = `floor(extract(epoch FROM a.updated_at) * 1000000)::bigint::text`;

const RECORD_SELECT = `
  SELECT
    a.id,
    a.attendance_no,
    a.employee_id,
    ${EMPLOYEE_NAME} AS employee_name,
    e.employee_code,
    d.name AS department_name,
    to_char(a.attendance_date, 'YYYY-MM-DD') AS attendance_date,
    a.status,
    to_char(a.check_in, 'HH24:MI') AS check_in,
    to_char(a.check_out, 'HH24:MI') AS check_out,
    a.break_minutes,
    a.worked_minutes,
    a.late_minutes,
    a.early_leave_minutes,
    a.overtime_minutes,
    a.source,
    a.check_in_ip,
    a.check_out_ip,
    a.remarks,
    u.name AS updated_by_name,
    a.updated_at,
    ${VERSION} AS version
  FROM hr_attendance a
  INNER JOIN employees e ON e.id = a.employee_id AND e.company_id = a.company_id
  LEFT JOIN hr_departments d ON d.id = e.department_id
  LEFT JOIN users u ON u.id = COALESCE(a.updated_by, a.created_by)
`;

export type Rules = { hours: LeaveSettings; settings: AttendanceSettings; today: string; now: string };

function scopeDeniedMessage(scope: ActorScope): string {
  if (scope.kind === "department") return "You can only manage attendance for people in your department.";
  if (scope.employeeId) return "You can only manage your own attendance.";
  return "Your login isn't linked to an employee record, so you can't manage attendance.";
}

function longDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export async function loadRules(companyId: string, client?: PoolClient): Promise<Rules> {
  const [hours, settings] = await Promise.all([
    LeaveSettingsService.get(companyId, client),
    AttendanceSettingsService.get(companyId, client),
  ]);

  const sql = `
    SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS today,
           to_char(now() AT TIME ZONE $1, 'HH24:MI') AS now
  `;
  const clock = client
    ? await client.query<{ today: string; now: string }>(sql, [settings.time_zone])
    : await runQuery<{ today: string; now: string }>(sql, [settings.time_zone]);

  return { hours, settings, today: clock.rows[0].today, now: clock.rows[0].now };
}

/** Approved leave per employee per day between two dates (days off only when the request counted them). */
async function approvedLeaves(
  companyId: string,
  scope: ActorScope,
  from: string,
  to: string,
  hours: LeaveSettings,
  employeeId: string | null = null,
): Promise<DayLeave[]> {
  const params: unknown[] = [companyId, from, to];
  const cond = scopeCondition(scope, params.length + 1);
  params.push(...cond.params);

  let only = "";
  if (employeeId) {
    params.push(employeeId);
    only = `AND r.employee_id = $${params.length}`;
  }

  const result = await runQuery<DayLeave & { counted: boolean }>(
    `
    SELECT
      r.employee_id,
      to_char(day, 'YYYY-MM-DD') AS date,
      r.leave_no,
      t.name AS leave_type_name,
      t.color,
      r.duration_type,
      to_char(r.start_time, 'HH24:MI') AS start_time,
      to_char(r.end_time, 'HH24:MI') AS end_time,
      day::date = ANY(r.counted_off_days) AS counted
    FROM hr_leave_requests r
    INNER JOIN employees e ON e.id = r.employee_id AND e.company_id = r.company_id
    INNER JOIN hr_leave_types t ON t.id = r.leave_type_id
    CROSS JOIN LATERAL generate_series(
      GREATEST(r.start_date, $2::date),
      LEAST(r.end_date, $3::date),
      interval '1 day'
    ) AS day
    WHERE r.company_id = $1
      AND r.status = 'approved'
      AND r.start_date <= $3::date
      AND r.end_date >= $2::date
      AND ${cond.sql}
      ${only}
    `,
    params,
  );

  return result.rows
    .filter((row) => row.counted || isWorkingDay(row.date, hours))
    .map((row) => ({
      employee_id: row.employee_id,
      date: row.date,
      leave_no: row.leave_no,
      leave_type_name: row.leave_type_name,
      color: row.color,
      duration_type: row.duration_type,
      start_time: row.start_time,
      end_time: row.end_time,
    }));
}

async function scopedEmployees(
  companyId: string,
  scope: ActorScope,
  withRecordsFrom: string,
  withRecordsTo: string,
): Promise<AttendanceEmployee[]> {
  const cond = scopeCondition(scope, 4);

  // Active people, plus anyone no longer active who still has records in the period.
  const result = await runQuery<AttendanceEmployee>(
    `
    SELECT e.id, ${EMPLOYEE_NAME} AS name, e.employee_code, d.name AS department_name,
           NULLIF(e.job_status, '') AS job_status
    FROM employees e
    LEFT JOIN hr_departments d ON d.id = e.department_id
    WHERE e.company_id = $1
      AND ${cond.sql}
      AND (
        COALESCE(e.status, 'active') = 'active'
        OR EXISTS (
          SELECT 1 FROM hr_attendance a
          WHERE a.employee_id = e.id AND a.voided_at IS NULL
            AND a.attendance_date BETWEEN $2::date AND $3::date
        )
      )
    ORDER BY name
    `,
    [companyId, withRecordsFrom, withRecordsTo, ...cond.params],
  );

  return result.rows;
}

async function lockEmployee(
  client: PoolClient,
  companyId: string,
  scope: ActorScope,
  employeeId: string,
): Promise<string> {
  const cond = scopeCondition(scope, 3);

  const result = await client.query<{ name: string; status: string | null; in_scope: boolean }>(
    `
    SELECT ${EMPLOYEE_NAME} AS name, e.status, (${cond.sql}) AS in_scope
    FROM employees e
    WHERE e.id = $1 AND e.company_id = $2
    FOR UPDATE
    `,
    [employeeId, companyId, ...cond.params],
  );

  const emp = result.rows[0];

  if (!emp) throw new AttendanceError("That employee was not found.", 404);
  if (!emp.in_scope) throw new AttendanceError(scopeDeniedMessage(scope), 403);
  if (emp.status && emp.status !== "active") {
    throw new AttendanceError(`${emp.name} is not an active employee.`, 400);
  }

  return emp.name;
}

/** Approved full-day leave on that day (days off only when the request counted them), or null. */
export async function fullDayLeaveOn(
  client: PoolClient,
  companyId: string,
  employeeId: string,
  date: string,
  hours: LeaveSettings,
): Promise<string | null> {
  const result = await client.query<{ leave_no: string; counted: boolean }>(
    `
    SELECT leave_no, $3::date = ANY(counted_off_days) AS counted
    FROM hr_leave_requests
    WHERE company_id = $1 AND employee_id = $2 AND status = 'approved' AND duration_type = 'full'
      AND $3::date BETWEEN start_date AND end_date
    `,
    [companyId, employeeId, date],
  );

  const hit = result.rows.find((r) => r.counted || isWorkingDay(date, hours));
  return hit ? hit.leave_no : null;
}

/** People on approved full-day leave can only be recorded as on leave (or holiday) that day. */
async function assertNotOnLeave(
  client: PoolClient,
  companyId: string,
  employeeId: string,
  date: string,
  status: AttendanceStatus,
  rules: Rules,
  who: string,
) {
  if (status === "leave" || status === "holiday") return;

  const leaveNo = await fullDayLeaveOn(client, companyId, employeeId, date, rules.hours);
  if (leaveNo) {
    throw new AttendanceError(
      `${who} on approved leave on ${longDate(date)} (${leaveNo}). Cancel that leave first if they actually came in.`,
      409,
    );
  }
}

/** Only leave and holidays can be planned ahead; the rest is recorded on the day or after it. */
function assertDateAllowed(date: string, status: AttendanceStatus, today: string) {
  if (date > today && status !== "leave" && status !== "holiday") {
    throw new AttendanceError(
      `${longDate(date)} hasn't happened yet. You can only plan leave or holidays ahead.`,
      400,
    );
  }
}

async function findRecord(
  client: PoolClient,
  companyId: string,
  id: string,
  scope: ActorScope,
): Promise<{ id: string; employee_id: string; attendance_date: string; status: AttendanceStatus }> {
  const cond = scopeCondition(scope, 3);

  const result = await client.query<{
    id: string;
    employee_id: string;
    attendance_date: string;
    status: AttendanceStatus;
    in_scope: boolean;
  }>(
    `
    SELECT a.id, a.employee_id, to_char(a.attendance_date, 'YYYY-MM-DD') AS attendance_date, a.status,
           (${cond.sql}) AS in_scope
    FROM hr_attendance a
    INNER JOIN employees e ON e.id = a.employee_id
    WHERE a.id = $1 AND a.company_id = $2 AND a.voided_at IS NULL
    FOR UPDATE OF a
    `,
    [id, companyId, ...cond.params],
  );

  const row = result.rows[0];

  if (!row) throw new AttendanceError("This attendance record no longer exists.", 404);
  if (!row.in_scope) throw new AttendanceError(scopeDeniedMessage(scope), 403);

  return row;
}

export type Times = { status: AttendanceStatus; check_in: string | null; check_out: string | null; break_minutes: number };

function normalise(times: Times): Times {
  return cameIn(times.status)
    ? times
    : { status: times.status, check_in: null, check_out: null, break_minutes: 0 };
}

async function insertRecord(
  client: PoolClient,
  ctx: AuthContext,
  employeeId: string,
  date: string,
  times: Times,
  remarks: string,
  source: "manual" | "self",
  rules: Rules,
): Promise<string> {
  const t = normalise(times);
  const m = computeAttendance(t, rules.hours, rules.settings);

  const result = await client.query<{ id: string }>(
    `
    INSERT INTO hr_attendance (
      company_id, attendance_no, employee_id, attendance_date, status,
      check_in, check_out, break_minutes,
      worked_minutes, late_minutes, early_leave_minutes, overtime_minutes,
      source, remarks, created_by, updated_by
    ) VALUES (
      $1, get_next_sequence($1, 'hr_attendance'), $2, $3, $4,
      $5, $6, $7,
      $8, $9, $10, $11,
      $12, NULLIF($13, ''), $14, $14
    )
    RETURNING id
    `,
    [
      ctx.companyId,
      employeeId,
      date,
      t.status,
      t.check_in,
      t.check_out,
      t.break_minutes,
      m.worked_minutes,
      m.late_minutes,
      m.early_leave_minutes,
      m.overtime_minutes,
      source,
      remarks,
      ctx.userId,
    ],
  );

  return result.rows[0].id;
}

async function updateTimes(
  client: PoolClient,
  ctx: AuthContext,
  id: string,
  times: Times,
  remarks: string | null,
  rules: Rules,
  source: "manual" | "self" | null = null,
) {
  const t = normalise(times);
  const m = computeAttendance(t, rules.hours, rules.settings);

  await client.query(
    `
    UPDATE hr_attendance
    SET status = $3,
        check_in = $4,
        check_out = $5,
        break_minutes = $6,
        worked_minutes = $7,
        late_minutes = $8,
        early_leave_minutes = $9,
        overtime_minutes = $10,
        remarks = CASE WHEN $11::text IS NULL THEN remarks ELSE NULLIF($11, '') END,
        voided_at = NULL,
        voided_by = NULL,
        source = COALESCE($13, source),
        check_in_ip = CASE WHEN $13 = 'manual' THEN NULL ELSE check_in_ip END,
        check_out_ip = CASE WHEN $13 = 'manual' THEN NULL ELSE check_out_ip END,
        updated_by = $12,
        updated_at = now()
    WHERE id = $1 AND company_id = $2
    `,
    [
      id,
      ctx.companyId,
      t.status,
      t.check_in,
      t.check_out,
      t.break_minutes,
      m.worked_minutes,
      m.late_minutes,
      m.early_leave_minutes,
      m.overtime_minutes,
      remarks,
      ctx.userId,
      source,
    ],
  );
}

/** Remembers where someone clocked in or out from. Clocking in starts the day afresh. */
async function saveClockIp(client: PoolClient, id: string, action: AttendanceClockInput["action"], ip: string | null) {
  await client.query(
    action === "in"
      ? `UPDATE hr_attendance SET check_in_ip = $2, check_out_ip = NULL WHERE id = $1`
      : `UPDATE hr_attendance SET check_out_ip = $2 WHERE id = $1`,
    [id, ip],
  );
}

async function existingFor(client: PoolClient, companyId: string, employeeId: string, date: string) {
  const result = await client.query<{
    id: string;
    status: AttendanceStatus;
    check_in: string | null;
    check_out: string | null;
    break_minutes: number;
    voided: boolean;
  }>(
    `
    SELECT id, status, to_char(check_in, 'HH24:MI') AS check_in, to_char(check_out, 'HH24:MI') AS check_out,
           break_minutes, voided_at IS NOT NULL AS voided
    FROM hr_attendance
    WHERE company_id = $1 AND employee_id = $2 AND attendance_date = $3
    FOR UPDATE
    `,
    [companyId, employeeId, date],
  );

  return result.rows[0] ?? null;
}

export class AttendanceService {
  /** `ip` is where the request came from, to tell them whether they can check in from there. */
  static async options(ctx: AuthContext, ip: string | null): Promise<AttendanceOptions> {
    const [scope, rules] = await Promise.all([resolveScope(ctx), loadRules(ctx.companyId)]);

    let me: AttendanceOptions["me"] = null;

    if (scope.employeeId) {
      const [emp, record, leaves] = await Promise.all([
        runQuery<{ name: string }>(
          `SELECT ${EMPLOYEE_NAME} AS name FROM employees e WHERE e.id = $1 AND e.company_id = $2`,
          [scope.employeeId, ctx.companyId],
        ),
        runQuery<AttendanceRecord>(
          `${RECORD_SELECT} WHERE a.company_id = $1 AND a.employee_id = $2 AND a.attendance_date = $3 AND a.voided_at IS NULL`,
          [ctx.companyId, scope.employeeId, rules.today],
        ),
        approvedLeaves(
          ctx.companyId,
          { kind: "own", employeeId: scope.employeeId },
          rules.today,
          rules.today,
          rules.hours,
        ),
      ]);

      if (emp.rows[0]) {
        me = {
          employee_id: scope.employeeId,
          name: emp.rows[0].name,
          record: record.rows[0] ?? null,
          leave: leaves[0] ?? null,
        };
      }
    }

    return {
      today: rules.today,
      now: rules.now,
      settings: rules.settings,
      workHours: rules.hours,
      network: checkNetwork(ip, rules.settings.approved_networks),
      myEmployeeId: scope.employeeId,
      me,
    };
  }

  static async day(ctx: AuthContext, date: string | undefined): Promise<AttendanceDay> {
    const [scope, rules] = await Promise.all([resolveScope(ctx), loadRules(ctx.companyId)]);
    const day = date ?? rules.today;

    const cond = scopeCondition(scope, 3);

    const [employees, records, leaves] = await Promise.all([
      scopedEmployees(ctx.companyId, scope, day, day),
      runQuery<AttendanceRecord>(
        `${RECORD_SELECT} WHERE a.company_id = $1 AND a.attendance_date = $2 AND a.voided_at IS NULL AND ${cond.sql}`,
        [ctx.companyId, day, ...cond.params],
      ),
      approvedLeaves(ctx.companyId, scope, day, day, rules.hours),
    ]);

    const byEmployee = new Map(records.rows.map((r) => [r.employee_id, r]));
    const leaveBy = new Map(leaves.map((l) => [l.employee_id, l]));

    return {
      date: day,
      is_working_day: isWorkingDay(day, rules.hours),
      rows: employees.map((e) => ({
        ...e,
        record: byEmployee.get(e.id) ?? null,
        leave: leaveBy.get(e.id) ?? null,
      })),
    };
  }

  static async month(ctx: AuthContext, month: string): Promise<AttendanceMonth> {
    const [scope, rules] = await Promise.all([resolveScope(ctx), loadRules(ctx.companyId)]);

    const from = `${month}-01`;
    const [y, m] = month.split("-").map(Number);
    const to = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
    const cond = scopeCondition(scope, 4);

    const [employees, cells, leaves] = await Promise.all([
      scopedEmployees(ctx.companyId, scope, from, to),
      runQuery<AttendanceCell>(
        `
        SELECT a.employee_id, to_char(a.attendance_date, 'YYYY-MM-DD') AS date, a.status,
               to_char(a.check_in, 'HH24:MI') AS check_in, to_char(a.check_out, 'HH24:MI') AS check_out,
               a.worked_minutes, a.late_minutes, a.overtime_minutes
        FROM hr_attendance a
        INNER JOIN employees e ON e.id = a.employee_id
        WHERE a.company_id = $1 AND a.attendance_date BETWEEN $2::date AND $3::date
          AND a.voided_at IS NULL AND ${cond.sql}
        `,
        [ctx.companyId, from, to, ...cond.params],
      ),
      approvedLeaves(ctx.companyId, scope, from, to, rules.hours),
    ]);

    return { month, employees, cells: cells.rows, leaves };
  }

  static async list(ctx: AuthContext, filter: AttendanceFilter): Promise<AttendanceRecord[]> {
    const scope = await resolveScope(ctx);
    const params: unknown[] = [ctx.companyId, filter.from, filter.to];
    const where = ["a.company_id = $1", "a.attendance_date BETWEEN $2::date AND $3::date", "a.voided_at IS NULL"];

    const cond = scopeCondition(scope, params.length + 1);
    where.push(cond.sql);
    params.push(...cond.params);

    if (filter.employee_id) {
      params.push(filter.employee_id);
      where.push(`a.employee_id = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      where.push(`a.status = $${params.length}`);
    }
    if (filter.search) {
      params.push(`%${filter.search}%`);
      where.push(
        `(${EMPLOYEE_NAME} ILIKE $${params.length} OR e.employee_code ILIKE $${params.length} OR a.attendance_no ILIKE $${params.length})`,
      );
    }

    const result = await runQuery<AttendanceRecord>(
      `
      ${RECORD_SELECT}
      WHERE ${where.join(" AND ")}
      ORDER BY a.attendance_date DESC, employee_name
      LIMIT 5000
      `,
      params,
    );

    return result.rows;
  }

  static async find(ctx: AuthContext, id: string): Promise<AttendanceRecord> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 3);

    const result = await runQuery<AttendanceRecord>(
      `${RECORD_SELECT} WHERE a.id = $1 AND a.company_id = $2 AND a.voided_at IS NULL AND ${cond.sql}`,
      [id, ctx.companyId, ...cond.params],
    );

    if (!result.rows[0]) throw new AttendanceError("This attendance record no longer exists.", 404);

    return result.rows[0];
  }

  static async create(ctx: AuthContext, input: AttendanceInput): Promise<string> {
    const scope = await resolveScope(ctx);

    return withTransaction(async (client) => {
      const rules = await loadRules(ctx.companyId, client);
      const name = await lockEmployee(client, ctx.companyId, scope, input.employee_id);

      assertDateAllowed(input.attendance_date, input.status, rules.today);

      await assertNotOnLeave(client, ctx.companyId, input.employee_id, input.attendance_date, input.status, rules, `${name} is`);

      const existing = await existingFor(client, ctx.companyId, input.employee_id, input.attendance_date);

      if (existing && !existing.voided) {
        throw new AttendanceError(
          `${name} already has attendance for ${longDate(input.attendance_date)}. Change that one instead.`,
          409,
        );
      }

      if (existing) {
        // An undone mark for the same day: bring the row back with the new details.
        await updateTimes(client, ctx, existing.id, input, input.remarks, rules, "manual");
        return existing.id;
      }

      return insertRecord(client, ctx, input.employee_id, input.attendance_date, input, input.remarks, "manual", rules);
    });
  }

  static async update(ctx: AuthContext, id: string, input: AttendanceUpdateInput): Promise<void> {
    const scope = await resolveScope(ctx);

    await withTransaction(async (client) => {
      const rules = await loadRules(ctx.companyId, client);
      const row = await findRecord(client, ctx.companyId, id, scope);

      assertDateAllowed(row.attendance_date, input.status, rules.today);
      await assertNotOnLeave(client, ctx.companyId, row.employee_id, row.attendance_date, input.status, rules, "This person is");
      await updateTimes(client, ctx, id, input, input.remarks, rules);
    });
  }

  /**
   * Undo / redo: takes marks away (void), brings them back (revive) or puts a record back to earlier details (set).
   * Refuses when a record changed since (its version no longer matches), so an old
   * undo never overwrites someone else's newer change.
   */
  static async restore(
    ctx: AuthContext,
    access: { create: boolean; edit: boolean },
    input: AttendanceRestoreInput,
  ): Promise<AttendanceVersion[]> {
    const scope = await resolveScope(ctx);

    return withTransaction(async (client) => {
      const rules = await loadRules(ctx.companyId, client);
      const cond = scopeCondition(scope, 3);
      const ids: string[] = [];

      for (const change of input.changes) {
        const found = await client.query<{
          version: string;
          voided: boolean;
          in_scope: boolean;
          name: string;
          attendance_date: string;
          employee_id: string;
          status: AttendanceStatus;
        }>(
          `
          SELECT ${VERSION} AS version, a.voided_at IS NOT NULL AS voided, (${cond.sql}) AS in_scope,
                 ${EMPLOYEE_NAME} AS name, to_char(a.attendance_date, 'YYYY-MM-DD') AS attendance_date,
                 a.employee_id, a.status
          FROM hr_attendance a
          INNER JOIN employees e ON e.id = a.employee_id
          WHERE a.id = $1 AND a.company_id = $2
          FOR UPDATE OF a
          `,
          [change.id, ctx.companyId, ...cond.params],
        );

        const row = found.rows[0];

        if (!row) throw new AttendanceError("That attendance record no longer exists.", 404);
        if (!row.in_scope) throw new AttendanceError(scopeDeniedMessage(scope), 403);
        if (row.version !== change.version) {
          throw new AttendanceError(
            `${row.name}'s attendance for ${longDate(row.attendance_date)} was changed since, so this can't be undone.`,
            409,
          );
        }

        if (change.action === "revive" ? !row.voided : row.voided) {
          throw new AttendanceError(
            `${row.name}'s attendance for ${longDate(row.attendance_date)} was changed since, so this can't be undone.`,
            409,
          );
        }

        // Taking a mark away or bringing one back is marking; changing a live one is editing.
        if (change.action === "set" ? !access.edit : !access.create) {
          throw new AttendanceError("You do not have permission to do this", 403);
        }

        // Never put a "came in" mark back onto a day of approved leave.
        const target = change.action === "set" ? change.state.status : change.action === "revive" ? row.status : null;
        if (target) {
          await assertNotOnLeave(client, ctx.companyId, row.employee_id, row.attendance_date, target, rules, `${row.name} is`);
        }

        if (change.action === "set") {
          await updateTimes(client, ctx, change.id, change.state, change.state.remarks, rules);
        } else {
          await client.query(
            `
            UPDATE hr_attendance
            SET voided_at = CASE WHEN $4 THEN now() ELSE NULL END,
                voided_by = CASE WHEN $4 THEN $3::uuid ELSE NULL END,
                updated_by = $3,
                updated_at = now()
            WHERE id = $1 AND company_id = $2
            `,
            [change.id, ctx.companyId, ctx.userId, change.action === "void"],
          );
        }

        ids.push(change.id);
      }

      const versions = await client.query<AttendanceVersion>(
        `SELECT a.id, ${VERSION} AS version FROM hr_attendance a WHERE a.id = ANY($1::uuid[])`,
        [ids],
      );

      return versions.rows;
    });
  }

  /** Marks everyone picked who has nothing recorded for the day yet; people already marked are left alone. */
  static async bulk(ctx: AuthContext, input: AttendanceBulkInput): Promise<AttendanceBulkResult> {
    const scope = await resolveScope(ctx);

    return withTransaction(async (client) => {
      const rules = await loadRules(ctx.companyId, client);

      assertDateAllowed(input.attendance_date, input.status, rules.today);

      const ids = [...new Set(input.employee_ids)];
      const cond = scopeCondition(scope, 3);

      const allowed = await client.query<{ id: string }>(
        `
        SELECT e.id
        FROM employees e
        WHERE e.company_id = $1
          AND e.id = ANY($2::uuid[])
          AND COALESCE(e.status, 'active') = 'active'
          AND ${cond.sql}
          AND NOT EXISTS (
            SELECT 1 FROM hr_attendance a
            WHERE a.company_id = e.company_id AND a.employee_id = e.id AND a.voided_at IS NULL
              AND a.attendance_date = $${3 + cond.params.length}::date
          )
        ORDER BY e.id
        FOR UPDATE OF e
        `,
        [ctx.companyId, ids, ...cond.params, input.attendance_date],
      );

      const half = input.status === "half_day";
      const finish = half ? minutesToTime(halfDayBreak(rules.hours)) : rules.hours.work_end;
      // Today, people who haven't reached the end of the day yet are left "still here".
      const stillHere = input.attendance_date === rules.today && rules.now < finish;
      const times: Times = {
        status: input.status,
        check_in: input.use_work_hours ? rules.hours.work_start : null,
        check_out: input.use_work_hours && !stillHere ? finish : null,
        break_minutes: 0,
      };

      if (cameIn(input.status) && !times.check_in) {
        throw new AttendanceError("Add check-in times when marking people as present.", 400);
      }

      const created: string[] = [];

      for (const row of allowed.rows) {
        if (
          input.status !== "leave" &&
          input.status !== "holiday" &&
          (await fullDayLeaveOn(client, ctx.companyId, row.id, input.attendance_date, rules.hours))
        ) {
          continue; // On approved leave that day: left as on leave.
        }

        const undone = await existingFor(client, ctx.companyId, row.id, input.attendance_date);

        if (undone) {
          await updateTimes(client, ctx, undone.id, times, "", rules, "manual");
          created.push(undone.id);
        } else {
          created.push(await insertRecord(client, ctx, row.id, input.attendance_date, times, "", "manual", rules));
        }
      }

      const versions = created.length
        ? await client.query<AttendanceVersion>(
            `SELECT a.id, ${VERSION} AS version FROM hr_attendance a WHERE a.id = ANY($1::uuid[])`,
            [created],
          )
        : { rows: [] };

      return { created: created.length, skipped: ids.length - created.length, records: versions.rows };
    });
  }

  /** Self-service check-in / check-out for the signed-in employee, using the company clock and approved networks. */
  static async clock(ctx: AuthContext, input: AttendanceClockInput, ip: string | null): Promise<string> {
    const scope = await resolveScope(ctx);

    if (!scope.employeeId) {
      throw new AttendanceError("Your login isn't linked to an employee record, so you can't check in.", 403);
    }

    const employeeId = scope.employeeId;

    return withTransaction(async (client) => {
      const rules = await loadRules(ctx.companyId, client);

      if (!rules.settings.allow_self_check_in) {
        throw new AttendanceError("Self check-in is switched off. Ask HR to mark your attendance.", 403);
      }

      if (checkNetwork(ip, rules.settings.approved_networks).status === "blocked") {
        throw new AttendanceError(
          "You can only clock in and out from an approved work network. Connect to it and try again, or ask HR.",
          403,
        );
      }

      await lockEmployee(client, ctx.companyId, { kind: "own", employeeId }, employeeId);
      const existing = await existingFor(client, ctx.companyId, employeeId, rules.today);

      const live = existing && !existing.voided ? existing : null;

      if (input.action === "in") {
        await assertNotOnLeave(client, ctx.companyId, employeeId, rules.today, "present", rules, "You are");
        if (live?.check_in) throw new AttendanceError(`You already checked in at ${live.check_in}.`, 409);
        if (live) {
          throw new AttendanceError("Today is already recorded for you. Ask HR if it needs changing.", 409);
        }

        if (existing) {
          await updateTimes(
            client,
            ctx,
            existing.id,
            { status: "present", check_in: rules.now, check_out: null, break_minutes: 0 },
            "",
            rules,
            "self",
          );
          await saveClockIp(client, existing.id, "in", ip);
          return existing.id;
        }

        const id = await insertRecord(
          client,
          ctx,
          employeeId,
          rules.today,
          { status: "present", check_in: rules.now, check_out: null, break_minutes: 0 },
          "",
          "self",
          rules,
        );
        await saveClockIp(client, id, "in", ip);
        return id;
      }

      if (!live?.check_in) throw new AttendanceError("You haven't checked in today yet.", 409);
      if (live.check_out) throw new AttendanceError(`You already checked out at ${live.check_out}.`, 409);
      if (rules.now <= live.check_in) {
        throw new AttendanceError("You only just checked in. Try checking out in a minute.", 409);
      }

      await updateTimes(
        client,
        ctx,
        live.id,
        {
          status: live.status,
          check_in: live.check_in,
          check_out: rules.now,
          break_minutes: live.break_minutes,
        },
        null,
        rules,
      );

      await saveClockIp(client, live.id, "out", ip);

      return live.id;
    });
  }
}

/**
 * Writes one person's day as given (used when HR approves an attendance change request).
 * Same rules as marking by hand: not in the future, not over approved full-day leave.
 * Brings back a voided mark rather than adding a second row for the day.
 */
export async function writeAttendanceDay(
  client: PoolClient,
  ctx: AuthContext,
  scope: ActorScope,
  employeeId: string,
  date: string,
  times: Times,
  remark: string,
): Promise<string> {
  const rules = await loadRules(ctx.companyId, client);
  const name = await lockEmployee(client, ctx.companyId, scope, employeeId);

  assertDateAllowed(date, times.status, rules.today);
  await assertNotOnLeave(client, ctx.companyId, employeeId, date, times.status, rules, `${name} is`);

  const existing = await existingFor(client, ctx.companyId, employeeId, date);

  if (existing) {
    await updateTimes(client, ctx, existing.id, times, remark, rules);
    return existing.id;
  }

  return insertRecord(client, ctx, employeeId, date, times, remark, "manual", rules);
}
