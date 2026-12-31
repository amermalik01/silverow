// lib/services/hr/attendance-request.service.ts
// Attendance change requests: someone asks HR to fix a day (forgot to check in or out, wrong
// time, shown absent but came in). HR approves or rejects; approving writes the day.
// Nothing is deleted: taking a request back keeps it as cancelled.

import type { PoolClient } from "pg";

import { runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import { isWorkingDay } from "@/lib/hr/leave-days";
import type {
  AttendanceChangeRequestInput,
  AttendanceRequestDecisionInput,
  AttendanceRequestFilter,
} from "@/lib/validations/hr/attendance.schema";
import type {
  AttendanceChangeRequest,
  AttendanceRecord,
  AttendanceRequestStatus,
  AttendanceStatus,
  MyAttendanceDayDetail,
} from "@/types/hr/attendance";

import { ApprovalEngine } from "@/lib/services/approvals/approval-engine";
import { AttendanceError } from "./attendance-error";
import { AttendanceService, fullDayLeaveOn, loadRules, writeAttendanceDay } from "./attendance.service";
import { EMPLOYEE_NAME, resolveScope, scopeCondition, withTransaction, type ActorScope } from "./hr-scope";

/** How far back someone can ask for a day to be fixed. */
const MAX_DAYS_BACK = 60;

const REQUEST_SELECT = `
  SELECT
    q.id,
    q.request_no,
    q.employee_id,
    ${EMPLOYEE_NAME} AS employee_name,
    e.employee_code,
    d.name AS department_name,
    to_char(q.attendance_date, 'YYYY-MM-DD') AS attendance_date,
    q.requested_status,
    to_char(q.requested_check_in, 'HH24:MI') AS requested_check_in,
    to_char(q.requested_check_out, 'HH24:MI') AS requested_check_out,
    q.original_status,
    to_char(q.original_check_in, 'HH24:MI') AS original_check_in,
    to_char(q.original_check_out, 'HH24:MI') AS original_check_out,
    q.reason,
    q.status,
    u.name AS decided_by_name,
    q.decided_at,
    q.decision_note,
    q.created_at
  FROM hr_attendance_requests q
  INNER JOIN employees e ON e.id = q.employee_id AND e.company_id = q.company_id
  LEFT JOIN hr_departments d ON d.id = e.department_id
  LEFT JOIN users u ON u.id = q.decided_by
`;

function longDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

async function findRequest(
  client: PoolClient,
  companyId: string,
  id: string,
  scope: ActorScope,
): Promise<AttendanceChangeRequest & { in_scope: boolean }> {
  const cond = scopeCondition(scope, 3);

  const result = await client.query<AttendanceChangeRequest & { in_scope: boolean }>(
    `${REQUEST_SELECT.replace("SELECT", `SELECT (${cond.sql}) AS in_scope,`)}
     WHERE q.id = $1 AND q.company_id = $2
     FOR UPDATE OF q`,
    [id, companyId, ...cond.params],
  );

  const row = result.rows[0];
  if (!row || !row.in_scope) throw new AttendanceError("This change request no longer exists.", 404);

  return row;
}

export class AttendanceRequestService {
  static async list(ctx: AuthContext, filter: AttendanceRequestFilter): Promise<AttendanceChangeRequest[]> {
    const scope = await resolveScope(ctx);
    const params: unknown[] = [ctx.companyId];
    const where = ["q.company_id = $1"];

    const cond = scopeCondition(scope, params.length + 1);
    where.push(cond.sql);
    params.push(...cond.params);

    if (filter.status) {
      params.push(filter.status);
      where.push(`q.status = $${params.length}`);
    }
    if (filter.from) {
      params.push(filter.from);
      where.push(`q.attendance_date >= $${params.length}::date`);
    }
    if (filter.to) {
      params.push(filter.to);
      where.push(`q.attendance_date <= $${params.length}::date`);
    }

    const result = await runQuery<AttendanceChangeRequest>(
      `${REQUEST_SELECT} WHERE ${where.join(" AND ")}
       ORDER BY (q.status = 'pending') DESC, q.attendance_date DESC, q.created_at DESC
       LIMIT 500`,
      params,
    );

    return result.rows;
  }

  static async find(ctx: AuthContext, id: string): Promise<AttendanceChangeRequest> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 3);

    const result = await runQuery<AttendanceChangeRequest>(
      `${REQUEST_SELECT} WHERE q.id = $1 AND q.company_id = $2 AND ${cond.sql}`,
      [id, ctx.companyId, ...cond.params],
    );

    if (!result.rows[0]) throw new AttendanceError("This change request no longer exists.", 404);

    return result.rows[0];
  }

  /** One of my own days: the record, any leave, and my latest change request for it. */
  static async myDay(ctx: AuthContext, date: string): Promise<MyAttendanceDayDetail> {
    const scope = await resolveScope(ctx);

    if (!scope.employeeId) {
      throw new AttendanceError("Your login isn't linked to an employee record.", 403);
    }

    const [day, rules, request] = await Promise.all([
      AttendanceService.day(ctx, date),
      loadRules(ctx.companyId),
      runQuery<AttendanceChangeRequest>(
        `${REQUEST_SELECT} WHERE q.company_id = $1 AND q.employee_id = $2 AND q.attendance_date = $3
         ORDER BY q.created_at DESC LIMIT 1`,
        [ctx.companyId, scope.employeeId, date],
      ),
    ]);

    const row = day.rows.find((r) => r.id === scope.employeeId) ?? null;

    return {
      date,
      today: rules.today,
      is_working_day: isWorkingDay(date, rules.hours),
      record: row?.record ?? null,
      leave: row?.leave ?? null,
      request: request.rows[0] ?? null,
    };
  }

  /** The signed-in person asks HR to fix one of their own days. */
  static async create(ctx: AuthContext, input: AttendanceChangeRequestInput): Promise<string> {
    const scope = await resolveScope(ctx);

    if (!scope.employeeId) {
      throw new AttendanceError("Your login isn't linked to an employee record, so you can't ask for changes.", 403);
    }

    const employeeId = scope.employeeId;

    return withTransaction(async (client) => {
      const rules = await loadRules(ctx.companyId, client);
      const date = input.attendance_date;

      // One person at a time, so two tabs can't both open a request for the same day.
      await client.query(`SELECT 1 FROM employees WHERE id = $1 AND company_id = $2 FOR UPDATE`, [
        employeeId,
        ctx.companyId,
      ]);

      if (date > rules.today) {
        throw new AttendanceError(`${longDate(date)} hasn't happened yet.`, 400);
      }
      if (daysBetween(date, rules.today) > MAX_DAYS_BACK) {
        throw new AttendanceError(
          `${longDate(date)} is more than ${MAX_DAYS_BACK} days ago. Please talk to HR directly.`,
          400,
        );
      }

      const leaveNo = await fullDayLeaveOn(client, ctx.companyId, employeeId, date, rules.hours);
      if (leaveNo) {
        throw new AttendanceError(
          `You're on approved leave on ${longDate(date)} (${leaveNo}). Ask HR to cancel that leave if you came in.`,
          409,
        );
      }

      const open = await client.query<{ request_no: string }>(
        `SELECT request_no FROM hr_attendance_requests
         WHERE company_id = $1 AND employee_id = $2 AND attendance_date = $3 AND status = 'pending'`,
        [ctx.companyId, employeeId, date],
      );
      if (open.rows[0]) {
        throw new AttendanceError(
          `You've already asked to change ${longDate(date)} (${open.rows[0].request_no}). Withdraw it first to ask again.`,
          409,
        );
      }

      const current = await client.query<{
        status: AttendanceStatus;
        check_in: string | null;
        check_out: string | null;
      }>(
        `SELECT status, to_char(check_in, 'HH24:MI') AS check_in, to_char(check_out, 'HH24:MI') AS check_out
         FROM hr_attendance
         WHERE company_id = $1 AND employee_id = $2 AND attendance_date = $3 AND voided_at IS NULL`,
        [ctx.companyId, employeeId, date],
      );
      const now = current.rows[0] ?? null;

      if (
        now &&
        now.status === input.requested_status &&
        now.check_in === input.requested_check_in &&
        now.check_out === input.requested_check_out
      ) {
        throw new AttendanceError("That's already what your attendance shows for this day.", 400);
      }

      const inserted = await client.query<{ id: string; request_no: string }>(
        `
        INSERT INTO hr_attendance_requests (
          company_id, request_no, employee_id, attendance_date,
          requested_status, requested_check_in, requested_check_out,
          original_status, original_check_in, original_check_out,
          reason, created_by
        ) VALUES (
          $1, get_next_sequence($1, 'hr_attendance_request'), $2, $3,
          $4, $5, $6,
          $7, $8, $9,
          $10, $11
        )
        RETURNING id, request_no
        `,
        [
          ctx.companyId,
          employeeId,
          date,
          input.requested_status,
          input.requested_check_in,
          input.requested_check_out,
          now?.status ?? null,
          now?.check_in ?? null,
          now?.check_out ?? null,
          input.reason,
          ctx.userId,
        ],
      );

      await ApprovalEngine.routeRequest(client, {
        companyId: ctx.companyId,
        documentType: "employee_attendance",
        recordId: inserted.rows[0].id,
        recordNo: inserted.rows[0].request_no,
        title: `Attendance correction · ${date}`,
        summary: input.reason,
        requesterEmployeeId: employeeId,
        requesterUserId: ctx.userId,
        metadata: {
          attendance_date: date,
          requested_status: input.requested_status,
        },
      });

      return inserted.rows[0].id;
    });
  }

  /** The person takes back a request that hasn't been decided yet. Kept as cancelled. */
  static async withdraw(ctx: AuthContext, id: string): Promise<void> {
    const scope = await resolveScope(ctx);

    await withTransaction(async (client) => {
      const current = await findRequest(client, ctx.companyId, id, scope);

      if (current.employee_id !== scope.employeeId) {
        throw new AttendanceError("You can only withdraw your own requests.", 403);
      }
      if (current.status !== "pending") {
        throw new AttendanceError(`This request has already been ${current.status}.`, 409);
      }

      await client.query(
        `UPDATE hr_attendance_requests
         SET status = 'cancelled', decided_by = $3, decided_at = now(),
             decision_note = 'Withdrawn before a decision', updated_at = now()
         WHERE id = $1 AND company_id = $2`,
        [id, ctx.companyId, ctx.userId],
      );

      await ApprovalEngine.syncStatus(client, {
        companyId: ctx.companyId,
        documentType: "employee_attendance",
        recordId: id,
        status: "cancelled",
        action: "cancelled",
        actorUserId: ctx.userId,
        note: "Withdrawn before a decision",
      });
    });
  }

  static async decideInTransaction(
    client: PoolClient,
    ctx: AuthContext,
    id: string,
    input: AttendanceRequestDecisionInput,
    actorEmployeeId: string | null,
  ): Promise<{ status: "approved" | "rejected"; attendanceId: string | null }> {
    const result = await client.query<AttendanceChangeRequest>(
      `${REQUEST_SELECT} WHERE q.id = $1 AND q.company_id = $2 FOR UPDATE OF q`,
      [id, ctx.companyId],
    );
    const current = result.rows[0];
    if (!current) throw new AttendanceError("This change request no longer exists.", 404);
    if (current.status !== "pending") {
      throw new AttendanceError(`This request has already been ${current.status}.`, 409);
    }

    let attendanceId: string | null = null;

    if (input.action === "approve") {
      const existing = await client.query<{ break_minutes: number }>(
        `SELECT break_minutes FROM hr_attendance
         WHERE company_id = $1 AND employee_id = $2 AND attendance_date = $3 AND voided_at IS NULL`,
        [ctx.companyId, current.employee_id, current.attendance_date],
      );
      const span = current.requested_check_out
        ? minutes(current.requested_check_out) - minutes(current.requested_check_in)
        : 0;
      const keptBreak = existing.rows[0]?.break_minutes ?? 0;
      const writeScope: ActorScope = { kind: "company", employeeId: actorEmployeeId };

      attendanceId = await writeAttendanceDay(
        client,
        ctx,
        writeScope,
        current.employee_id,
        current.attendance_date,
        {
          status: current.requested_status,
          check_in: current.requested_check_in,
          check_out: current.requested_check_out,
          break_minutes: span > keptBreak ? keptBreak : 0,
        },
        `Changed on request ${current.request_no}: ${current.reason}`.slice(0, 500),
      );
    }

    const next: "approved" | "rejected" = input.action === "approve" ? "approved" : "rejected";

    await client.query(
      `UPDATE hr_attendance_requests
       SET status = $3, decided_by = $4, decided_at = now(), decision_note = NULLIF($5, ''),
           attendance_id = COALESCE($6, attendance_id), updated_at = now()
       WHERE id = $1 AND company_id = $2`,
      [id, ctx.companyId, next, ctx.userId, input.note, attendanceId],
    );

    return { status: next, attendanceId };
  }

  /** HR approves (writes the day) or rejects a request. */
  static async decide(
    ctx: AuthContext,
    id: string,
    input: AttendanceRequestDecisionInput,
  ): Promise<{ status: AttendanceRequestStatus; record: AttendanceRecord | null }> {
    const scope = await resolveScope(ctx);

    const result = await withTransaction(async (client) => {
      const current = await findRequest(client, ctx.companyId, id, scope);

      if (!ctx.isAdmin && scope.employeeId && current.employee_id === scope.employeeId) {
        throw new AttendanceError("You can't approve or reject your own request. Ask your manager or HR.", 403);
      }

      const decided = await AttendanceRequestService.decideInTransaction(client, ctx, id, input, scope.employeeId);

      await ApprovalEngine.syncStatus(client, {
        companyId: ctx.companyId,
        documentType: "employee_attendance",
        recordId: id,
        status: decided.status,
        action: decided.status,
        actorUserId: ctx.userId,
        note: input.note,
      });

      return decided;
    });

    return {
      status: result.status,
      record: result.attendanceId ? await AttendanceService.find(ctx, result.attendanceId) : null,
    };
  }

  /** Requests still waiting, for the badge on Attendance. */
  static async pendingCount(ctx: AuthContext): Promise<number> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 2);

    const result = await runQuery<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM hr_attendance_requests q
       INNER JOIN employees e ON e.id = q.employee_id
       WHERE q.company_id = $1 AND q.status = 'pending' AND ${cond.sql}`,
      [ctx.companyId, ...cond.params],
    );

    return result.rows[0]?.count ?? 0;
  }
}

function minutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}
