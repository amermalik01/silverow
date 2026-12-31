import type { PoolClient } from "pg";

import type { AuthContext } from "@/lib/auth/authorize";
import { runQuery } from "@/lib/db";
import { AttendanceError } from "@/lib/services/hr/attendance-error";
import { AttendanceRequestService } from "@/lib/services/hr/attendance-request.service";
import { EMPLOYEE_NAME, withTransaction } from "@/lib/services/hr/hr-scope";
import { notifyApprovalDecision } from "@/lib/services/notifications/approval-notifications";
import { LeaveError } from "@/lib/services/hr/leave-error";
import { LeaveService } from "@/lib/services/hr/leave.service";
import type { ApprovalDecisionInput, ApprovalFilterInput, SaveApprovalRulesInput } from "@/lib/validations/approvals.schema";
import {
  APPROVAL_DOCUMENTS,
  type ApprovalActivityLog,
  type ApprovalDocumentDetail,
  type ApprovalDocumentType,
  type ApprovalEmployeeOption,
  type ApprovalInboxResponse,
  type ApprovalInboxSummary,
  type ApprovalRequestDetail,
  type ApprovalRequestItem,
  type ApprovalRule,
  type ApprovalRuleApprover,
  type ApprovalSetupPayload,
  type ApprovalStatus,
  type AttendanceApprovalDetail,
  type ExpenseApprovalDetail,
  type LeaveApprovalDetail,
} from "@/types/approvals";

import { getActorInfo, logApprovalActivity } from "./approval-engine";
import { ApprovalError } from "./approval.error";
import { ensureApprovalSetup } from "./approval.setup";

async function resolveActorEmployeeId(companyId: string, userId: string): Promise<string | null> {
  const result = await runQuery<{ employee_id: string | null }>(
    `SELECT employee_id FROM users WHERE id = $1 AND company_id = $2`,
    [userId, companyId],
  );
  return result.rows[0]?.employee_id ?? null;
}

const REQUEST_LIST_SELECT = `
  SELECT
    ar.id,
    ar.document_type,
    ar.record_id,
    ar.record_no,
    ar.title,
    ar.summary,
    ar.requester_employee_id,
    COALESCE(NULLIF(re.display_name, ''), NULLIF(CONCAT_WS(' ', re.first_name, re.last_name), ''), ru.name) AS requester_name,
    re.employee_code AS requester_code,
    rd.name AS requester_department,
    ar.status,
    ar.amount::float8 AS amount,
    ar.currency,
    ar.metadata,
    COALESCE(
      NULLIF(du.name, ''),
      NULLIF(de.display_name, ''),
      NULLIF(CONCAT_WS(' ', de.first_name, de.last_name), '')
    ) AS decided_by_name,
    ar.decided_at,
    ar.decision_note,
    ar.created_at,
    ar.updated_at,
    COALESCE(
      (
        SELECT json_agg(
          json_build_object(
            'employee_id', a.employee_id,
            'user_id', COALESCE(au.id, a.user_id),
            'name', COALESCE(NULLIF(ae.display_name, ''), CONCAT_WS(' ', ae.first_name, ae.last_name)),
            'employee_code', ae.employee_code
          ) ORDER BY ae.first_name, ae.last_name
        )
        FROM approval_request_assignees a
        INNER JOIN employees ae ON ae.id = a.employee_id
        LEFT JOIN users au ON au.employee_id = a.employee_id AND au.company_id = a.company_id AND au.status = 'active'
        WHERE a.request_id = ar.id
      ),
      '[]'::json
    ) AS assignees
  FROM approval_requests ar
  LEFT JOIN employees re ON re.id = ar.requester_employee_id
  LEFT JOIN hr_departments rd ON rd.id = re.department_id
  LEFT JOIN users ru ON ru.id = ar.requester_user_id
  LEFT JOIN users du ON du.id = ar.decided_by_user_id
  LEFT JOIN employees de ON de.id = ar.decided_by_employee_id
`;

function assigneePredicate(userIdx: number, empIdx: number): string {
  return `EXISTS (
    SELECT 1
    FROM approval_request_assignees asa
    LEFT JOIN users asu ON asu.employee_id = asa.employee_id AND asu.company_id = asa.company_id AND asu.status = 'active'
    WHERE asa.request_id = ar.id
      AND (
        asa.user_id = $${userIdx}::uuid
        OR asu.id = $${userIdx}::uuid
        OR ($${empIdx}::uuid IS NOT NULL AND asa.employee_id = $${empIdx}::uuid)
      )
  )`;
}

async function loadDocumentDetail(
  companyId: string,
  documentType: ApprovalDocumentType,
  recordId: string,
): Promise<ApprovalDocumentDetail> {
  if (documentType === "employee_leave") {
    const result = await runQuery<Omit<LeaveApprovalDetail, "kind">>(
      `
      SELECT
        r.leave_no,
        ${EMPLOYEE_NAME} AS employee_name,
        e.employee_code,
        d.name AS department_name,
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
        (
          SELECT count(*)::int FROM attachments x
          WHERE x.company_id = r.company_id AND x.module = 'leave' AND x.record_id = r.id
        ) AS attachment_count,
        r.created_at
      FROM hr_leave_requests r
      INNER JOIN employees e ON e.id = r.employee_id AND e.company_id = r.company_id
      INNER JOIN hr_leave_types t ON t.id = r.leave_type_id
      LEFT JOIN hr_departments d ON d.id = e.department_id
      WHERE r.company_id = $1 AND r.id = $2
      `,
      [companyId, recordId],
    );
    return result.rows[0] ? { kind: "employee_leave", ...result.rows[0] } : null;
  }

  if (documentType === "employee_expenses") {
    const claimRes = await runQuery<Omit<ExpenseApprovalDetail, "kind" | "lines">>(
      `
      SELECT
        c.claim_no,
        ${EMPLOYEE_NAME} AS employee_name,
        e.employee_code,
        d.name AS department_name,
        c.title,
        c.purpose,
        c.reference,
        c.currency,
        c.pay_by,
        to_char(c.period_start, 'YYYY-MM-DD') AS period_start,
        to_char(c.period_end, 'YYYY-MM-DD') AS period_end,
        c.net::float8 AS net,
        c.vat::float8 AS vat,
        c.total::float8 AS total,
        c.status,
        (SELECT count(*)::int FROM hr_expense_receipts r WHERE r.claim_id = c.id AND r.removed_at IS NULL) AS receipt_count,
        c.submitted_at
      FROM hr_expense_claims c
      INNER JOIN employees e ON e.id = c.employee_id
      LEFT JOIN hr_departments d ON d.id = e.department_id
      WHERE c.company_id = $1 AND c.id = $2
      `,
      [companyId, recordId],
    );
    const claim = claimRes.rows[0];
    if (!claim) return null;

    const linesRes = await runQuery<ExpenseApprovalDetail["lines"][number]>(
      `
      SELECT
        l.id,
        to_char(l.expense_date, 'YYYY-MM-DD') AS expense_date,
        k.name AS category_name,
        k.color AS category_color,
        l.merchant,
        l.details,
        l.total::float8 AS total,
        l.over_limit
      FROM hr_expense_lines l
      INNER JOIN hr_expense_categories k ON k.id = l.category_id
      WHERE l.claim_id = $1
      ORDER BY l.line_no
      `,
      [recordId],
    );

    return { kind: "employee_expenses", ...claim, lines: linesRes.rows };
  }

  if (documentType === "employee_attendance") {
    const result = await runQuery<Omit<AttendanceApprovalDetail, "kind">>(
      `
      SELECT
        q.request_no,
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
        q.created_at
      FROM hr_attendance_requests q
      INNER JOIN employees e ON e.id = q.employee_id AND e.company_id = q.company_id
      LEFT JOIN hr_departments d ON d.id = e.department_id
      WHERE q.company_id = $1 AND q.id = $2
      `,
      [companyId, recordId],
    );
    return result.rows[0] ? { kind: "employee_attendance", ...result.rows[0] } : null;
  }

  return null;
}

async function applyDomainDecision(
  client: PoolClient,
  ctx: AuthContext,
  req: {
    document_type: ApprovalDocumentType;
    record_id: string;
    record_no: string;
    requester_employee_id: string | null;
  },
  input: ApprovalDecisionInput,
  actorEmployeeId: string | null,
): Promise<void> {
  const nextStatus: ApprovalStatus = input.action === "approve" ? "approved" : "rejected";

  if (req.document_type === "employee_leave") {
    try {
      await LeaveService.decideInTransaction(client, ctx, req.record_id, {
        action: input.action,
        note: input.note,
        convert_attendance: input.convert_attendance,
      });
    } catch (err) {
      if (err instanceof LeaveError) {
        throw new ApprovalError(err.message, err.status, err.attendanceClash ?? undefined);
      }
      throw err;
    }
    return;
  }

  if (req.document_type === "employee_expenses") {
    const claimRes = await client.query<{ id: string; status: string; claim_no: string }>(
      `
      SELECT id, status, claim_no
      FROM hr_expense_claims
      WHERE company_id = $1 AND id = $2
      FOR UPDATE
      `,
      [ctx.companyId, req.record_id],
    );
    const claim = claimRes.rows[0];
    if (!claim) throw new ApprovalError("This expense claim no longer exists.", 404);
    if (claim.status !== "pending") {
      throw new ApprovalError(`${claim.claim_no} is no longer waiting for approval.`, 409);
    }

    await client.query(
      `
      UPDATE hr_expense_claims
      SET status = $3::varchar,
          decided_by = $4::uuid,
          decided_at = now(),
          decision_note = NULLIF($5, ''),
          updated_at = now()
      WHERE company_id = $1 AND id = $2
      `,
      [ctx.companyId, req.record_id, nextStatus, ctx.userId, input.note],
    );
    return;
  }

  if (req.document_type === "employee_attendance") {
    try {
      await AttendanceRequestService.decideInTransaction(
        client,
        ctx,
        req.record_id,
        { action: input.action, note: input.note },
        actorEmployeeId,
      );
    } catch (err) {
      if (err instanceof AttendanceError) {
        throw new ApprovalError(err.message, err.status);
      }
      throw err;
    }
  }
}

export class ApprovalService {
  static async getSetup(companyId: string): Promise<ApprovalSetupPayload> {
    await ensureApprovalSetup();

    const [rulesRes, approversRes, employeesRes, currencyRes] = await Promise.all([
      runQuery<{
        id: string;
        document_type: ApprovalDocumentType;
        approval_required: boolean;
        criteria_value: string | null;
        updated_at: string;
        updated_by_name: string | null;
      }>(
        `
        SELECT
          r.id,
          r.document_type,
          r.approval_required,
          r.criteria_value,
          r.updated_at,
          u.name AS updated_by_name
        FROM approval_rules r
        LEFT JOIN users u ON u.id = r.updated_by
        WHERE r.company_id = $1
        `,
        [companyId],
      ),
      runQuery<ApprovalRuleApprover & { rule_id: string }>(
        `
        SELECT
          a.rule_id,
          a.employee_id,
          COALESCE(u.id, a.user_id) AS user_id,
          ${EMPLOYEE_NAME} AS name,
          e.employee_code,
          d.name AS department_name,
          (u.id IS NOT NULL) AS has_login
        FROM approval_rule_approvers a
        INNER JOIN employees e ON e.id = a.employee_id AND e.company_id = a.company_id
        LEFT JOIN hr_departments d ON d.id = e.department_id
        LEFT JOIN users u ON u.employee_id = a.employee_id AND u.company_id = a.company_id AND u.status = 'active'
        WHERE a.company_id = $1
        ORDER BY name
        `,
        [companyId],
      ),
      runQuery<ApprovalEmployeeOption>(
        `
        SELECT
          e.id,
          u.id AS user_id,
          ${EMPLOYEE_NAME} AS name,
          e.employee_code,
          d.name AS department_name,
          COALESCE(NULLIF(e.work_email, ''), NULLIF(e.email, '')) AS email,
          (u.id IS NOT NULL) AS has_login
        FROM employees e
        LEFT JOIN hr_departments d ON d.id = e.department_id
        LEFT JOIN users u ON u.employee_id = e.id AND u.company_id = e.company_id AND u.status = 'active'
        WHERE e.company_id = $1
          AND COALESCE(e.status, 'active') = 'active'
        ORDER BY name
        `,
        [companyId],
      ),
      runQuery<{ code: string }>(
        `
        SELECT curr.code
        FROM company_currencies cc
        INNER JOIN currencies curr ON curr.id = cc.currency_id
        WHERE cc.company_id = $1 AND cc.is_base = true AND cc.status = 1
        LIMIT 1
        `,
        [companyId],
      ),
    ]);

    const approversByRule = new Map<string, ApprovalRuleApprover[]>();
    for (const row of approversRes.rows) {
      const list = approversByRule.get(row.rule_id) ?? [];
      list.push({
        employee_id: row.employee_id,
        user_id: row.user_id,
        name: row.name,
        employee_code: row.employee_code,
        department_name: row.department_name,
        has_login: row.has_login,
      });
      approversByRule.set(row.rule_id, list);
    }

    const ruleByDoc = new Map(rulesRes.rows.map((r) => [r.document_type, r]));

    const rules: ApprovalRule[] = APPROVAL_DOCUMENTS.map((doc) => {
      const saved = ruleByDoc.get(doc.type);
      return {
        document_type: doc.type,
        approval_required: saved?.approval_required ?? false,
        criteria_value:
          saved?.criteria_value === null || saved?.criteria_value === undefined
            ? null
            : Number(saved.criteria_value),
        approvers: saved ? (approversByRule.get(saved.id) ?? []) : [],
        updated_at: saved?.updated_at ?? null,
        updated_by_name: saved?.updated_by_name ?? null,
      };
    });

    return {
      rules,
      employees: employeesRes.rows,
      currency_code: currencyRes.rows[0]?.code ?? "GBP",
    };
  }

  static async saveRules(ctx: AuthContext, input: SaveApprovalRulesInput): Promise<ApprovalSetupPayload> {
    await ensureApprovalSetup();

    for (const rule of input.rules) {
      if (rule.approval_required && rule.approver_employee_ids.length === 0) {
        const label = APPROVAL_DOCUMENTS.find((d) => d.type === rule.document_type)?.label ?? rule.document_type;
        throw new ApprovalError(`Select at least one approver for "${label}".`, 400);
      }
    }

    await withTransaction(async (client) => {
      const actor = await getActorInfo(client, ctx.companyId, ctx.userId);

      for (const rule of input.rules) {
        const uniqueEmployeeIds = [...new Set(rule.approver_employee_ids)];

        if (uniqueEmployeeIds.length > 0) {
          const validEmps = await client.query<{ id: string; user_id: string | null }>(
            `
            SELECT e.id, u.id AS user_id
            FROM employees e
            LEFT JOIN users u ON u.employee_id = e.id AND u.company_id = e.company_id AND u.status = 'active'
            WHERE e.company_id = $1 AND e.id = ANY($2::uuid[])
            `,
            [ctx.companyId, uniqueEmployeeIds],
          );

          if (validEmps.rows.length !== uniqueEmployeeIds.length) {
            throw new ApprovalError("One or more selected approvers were not found in this company.", 400);
          }

          const upserted = await client.query<{ id: string }>(
            `
            INSERT INTO approval_rules (company_id, document_type, approval_required, criteria_value, updated_by, updated_at)
            VALUES ($1, $2, $3, $4, $5, now())
            ON CONFLICT (company_id, document_type)
            DO UPDATE SET
              approval_required = EXCLUDED.approval_required,
              criteria_value = EXCLUDED.criteria_value,
              updated_by = EXCLUDED.updated_by,
              updated_at = now()
            RETURNING id
            `,
            [ctx.companyId, rule.document_type, rule.approval_required, rule.criteria_value, ctx.userId],
          );

          const ruleId = upserted.rows[0].id;

          await client.query(`DELETE FROM approval_rule_approvers WHERE rule_id = $1`, [ruleId]);

          for (const emp of validEmps.rows) {
            await client.query(
              `
              INSERT INTO approval_rule_approvers (rule_id, company_id, employee_id, user_id)
              VALUES ($1, $2, $3, $4)
              ON CONFLICT (rule_id, employee_id) DO UPDATE SET user_id = EXCLUDED.user_id
              `,
              [ruleId, ctx.companyId, emp.id, emp.user_id],
            );
          }

          await logApprovalActivity(client, {
            companyId: ctx.companyId,
            requestId: null,
            documentType: rule.document_type,
            recordId: ruleId,
            action: "rule_updated",
            actorUserId: ctx.userId,
            actorEmployeeId: actor.employeeId,
            actorName: actor.name,
            details: {
              approval_required: rule.approval_required,
              criteria_value: rule.criteria_value,
              approver_count: validEmps.rows.length,
            },
          });
        } else {
          const upserted = await client.query<{ id: string }>(
            `
            INSERT INTO approval_rules (company_id, document_type, approval_required, criteria_value, updated_by, updated_at)
            VALUES ($1, $2, $3, $4, $5, now())
            ON CONFLICT (company_id, document_type)
            DO UPDATE SET
              approval_required = EXCLUDED.approval_required,
              criteria_value = EXCLUDED.criteria_value,
              updated_by = EXCLUDED.updated_by,
              updated_at = now()
            RETURNING id
            `,
            [ctx.companyId, rule.document_type, rule.approval_required, rule.criteria_value, ctx.userId],
          );

          const ruleId = upserted.rows[0].id;
          await client.query(`DELETE FROM approval_rule_approvers WHERE rule_id = $1`, [ruleId]);

          await logApprovalActivity(client, {
            companyId: ctx.companyId,
            requestId: null,
            documentType: rule.document_type,
            recordId: ruleId,
            action: "rule_updated",
            actorUserId: ctx.userId,
            actorEmployeeId: actor.employeeId,
            actorName: actor.name,
            details: {
              approval_required: rule.approval_required,
              criteria_value: rule.criteria_value,
              approver_count: 0,
            },
          });
        }
      }
    });

    return this.getSetup(ctx.companyId);
  }

  static async pendingCount(ctx: AuthContext): Promise<number> {
    await ensureApprovalSetup();
    const employeeId = await resolveActorEmployeeId(ctx.companyId, ctx.userId);

    const result = await runQuery<{ count: number }>(
      `
      SELECT count(*)::int AS count
      FROM approval_requests ar
      WHERE ar.company_id = $1
        AND ar.status = 'pending'
        AND ${assigneePredicate(2, 3)}
      `,
      [ctx.companyId, ctx.userId, employeeId],
    );

    return result.rows[0]?.count ?? 0;
  }

  static async listMine(ctx: AuthContext, filter: ApprovalFilterInput): Promise<ApprovalInboxResponse> {
    await ensureApprovalSetup();
    const employeeId = await resolveActorEmployeeId(ctx.companyId, ctx.userId);

    const summaryRes = await runQuery<ApprovalInboxSummary>(
      `
      SELECT
        count(*) FILTER (WHERE ar.status = 'pending')::int AS pending,
        count(*) FILTER (WHERE ar.status = 'approved')::int AS approved,
        count(*) FILTER (WHERE ar.status = 'rejected')::int AS rejected,
        count(*)::int AS total
      FROM approval_requests ar
      WHERE ar.company_id = $1
        AND ${assigneePredicate(2, 3)}
      `,
      [ctx.companyId, ctx.userId, employeeId],
    );

    const params: unknown[] = [ctx.companyId, ctx.userId, employeeId];
    const where: string[] = ["ar.company_id = $1", assigneePredicate(2, 3)];

    if (filter.status !== "all") {
      params.push(filter.status);
      where.push(`ar.status = $${params.length}`);
    }

    if (filter.document_type !== "all") {
      params.push(filter.document_type);
      where.push(`ar.document_type = $${params.length}`);
    }

    if (filter.search) {
      params.push(`%${filter.search}%`);
      const idx = params.length;
      where.push(`(
        ar.record_no ILIKE $${idx}
        OR ar.title ILIKE $${idx}
        OR COALESCE(ar.summary, '') ILIKE $${idx}
        OR COALESCE(re.display_name, CONCAT_WS(' ', re.first_name, re.last_name), '') ILIKE $${idx}
        OR COALESCE(re.employee_code, '') ILIKE $${idx}
      )`);
    }

    const itemsRes = await runQuery<ApprovalRequestItem>(
      `
      ${REQUEST_LIST_SELECT}
      WHERE ${where.join(" AND ")}
      ORDER BY (ar.status = 'pending') DESC, ar.updated_at DESC
      LIMIT 300
      `,
      params,
    );

    return {
      items: itemsRes.rows,
      summary: summaryRes.rows[0] ?? { pending: 0, approved: 0, rejected: 0, total: 0 },
    };
  }

  static async findMine(ctx: AuthContext, id: string): Promise<ApprovalRequestDetail> {
    await ensureApprovalSetup();
    const employeeId = await resolveActorEmployeeId(ctx.companyId, ctx.userId);

    const res = await runQuery<ApprovalRequestItem>(
      `
      ${REQUEST_LIST_SELECT}
      WHERE ar.company_id = $1
        AND ar.id = $2
        AND ${assigneePredicate(3, 4)}
      `,
      [ctx.companyId, id, ctx.userId, employeeId],
    );

    const item = res.rows[0];
    if (!item) {
      throw new ApprovalError("This approval request was not found or is not assigned to you.", 404);
    }

    const [document, activityRes] = await Promise.all([
      loadDocumentDetail(ctx.companyId, item.document_type, item.record_id),
      runQuery<ApprovalActivityLog>(
        `
        SELECT
          id, request_id, document_type, record_id, action,
          actor_user_id, actor_employee_id, actor_name, note, details, created_at
        FROM approval_activity_logs
        WHERE company_id = $1 AND request_id = $2
        ORDER BY created_at DESC
        `,
        [ctx.companyId, id],
      ),
    ]);

    return {
      ...item,
      document,
      activity: activityRes.rows,
    };
  }

  static async decideMine(
    ctx: AuthContext,
    id: string,
    input: ApprovalDecisionInput,
  ): Promise<ApprovalRequestDetail> {
    await ensureApprovalSetup();

    await withTransaction(async (client) => {
      const actor = await getActorInfo(client, ctx.companyId, ctx.userId);

      const res = await client.query<{
        id: string;
        document_type: ApprovalDocumentType;
        record_id: string;
        record_no: string;
        requester_employee_id: string | null;
        requester_user_id: string | null;
        title: string;
        status: ApprovalStatus;
        is_assigned: boolean;
      }>(
        `
        SELECT
          ar.id,
          ar.document_type,
          ar.record_id,
          ar.record_no,
          ar.requester_employee_id,
          ar.requester_user_id,
          ar.title,
          ar.status,
          ${assigneePredicate(3, 4)} AS is_assigned
        FROM approval_requests ar
        WHERE ar.company_id = $1 AND ar.id = $2
        FOR UPDATE OF ar
        `,
        [ctx.companyId, id, ctx.userId, actor.employeeId],
      );

      const req = res.rows[0];
      if (!req) throw new ApprovalError("This approval request no longer exists.", 404);
      if (!req.is_assigned) {
        throw new ApprovalError("This approval request is not assigned to you.", 403);
      }
      if (req.status !== "pending") {
        throw new ApprovalError(`This request has already been ${req.status}.`, 409);
      }
      if (
        !ctx.isAdmin &&
        actor.employeeId &&
        req.requester_employee_id &&
        actor.employeeId === req.requester_employee_id
      ) {
        throw new ApprovalError("You cannot approve or reject your own request.", 403);
      }

      await applyDomainDecision(client, ctx, req, input, actor.employeeId);

      const nextStatus: ApprovalStatus = input.action === "approve" ? "approved" : "rejected";

      await client.query(
        `
        UPDATE approval_requests
        SET
          status = $3::varchar,
          decided_by_user_id = $4::uuid,
          decided_by_employee_id = $5::uuid,
          decided_at = now(),
          decision_note = NULLIF($6, ''),
          updated_at = now()
        WHERE company_id = $1 AND id = $2
        `,
        [ctx.companyId, id, nextStatus, ctx.userId, actor.employeeId, input.note],
      );

      await logApprovalActivity(client, {
        companyId: ctx.companyId,
        requestId: id,
        documentType: req.document_type,
        recordId: req.record_id,
        action: nextStatus,
        actorUserId: ctx.userId,
        actorEmployeeId: actor.employeeId,
        actorName: actor.name,
        note: input.note,
        details: {
          record_no: req.record_no,
          via: "my_approvals",
          converted_attendance: input.convert_attendance || undefined,
        },
      });

      await notifyApprovalDecision({
        client,
        companyId: ctx.companyId,
        documentType: req.document_type,
        requestId: id,
        recordNo: req.record_no,
        title: req.title,
        actorUserId: ctx.userId,
        actorName: actor.name,
        requesterUserId: req.requester_user_id,
        decision: nextStatus,
        note: input.note ?? null,
      });
    });

    return this.findMine(ctx, id);
  }
}
