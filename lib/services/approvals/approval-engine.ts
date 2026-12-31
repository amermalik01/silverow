import type { PoolClient } from "pg";

import {
  notifyApprovalDecision,
  notifyApprovalRequested,
  type ApprovalDecisionKind,
} from "@/lib/services/notifications/approval-notifications";
import type { ApprovalAction, ApprovalDocumentType, ApprovalStatus } from "@/types/approvals";

import { ensureApprovalSetup } from "./approval.setup";

export interface RouteApprovalParams {
  companyId: string;
  documentType: ApprovalDocumentType;
  recordId: string;
  recordNo: string;
  title: string;
  summary?: string | null;
  requesterEmployeeId?: string | null;
  requesterUserId?: string | null;
  amount?: number | null;
  currency?: string | null;
  metadata?: Record<string, unknown>;
}

export interface SyncApprovalParams {
  companyId: string;
  documentType: ApprovalDocumentType;
  recordId: string;
  status: ApprovalStatus;
  action: ApprovalAction;
  actorUserId: string;
  note?: string | null;
  details?: Record<string, unknown>;
}

export async function getActorInfo(
  client: PoolClient,
  companyId: string,
  userId: string | null | undefined,
): Promise<{ employeeId: string | null; name: string | null }> {
  if (!userId) return { employeeId: null, name: null };

  const result = await client.query<{ employee_id: string | null; name: string | null }>(
    `
    SELECT
      u.employee_id,
      COALESCE(
        NULLIF(u.name, ''),
        NULLIF(e.display_name, ''),
        NULLIF(CONCAT_WS(' ', e.first_name, e.last_name), ''),
        u.email
      ) AS name
    FROM users u
    LEFT JOIN employees e ON e.id = u.employee_id AND e.company_id = u.company_id
    WHERE u.id = $1 AND u.company_id = $2
    `,
    [userId, companyId],
  );

  return {
    employeeId: result.rows[0]?.employee_id ?? null,
    name: result.rows[0]?.name ?? null,
  };
}

export async function logApprovalActivity(
  client: PoolClient,
  params: {
    companyId: string;
    requestId: string | null;
    documentType: ApprovalDocumentType;
    recordId: string;
    action: ApprovalAction;
    actorUserId: string | null;
    actorEmployeeId: string | null;
    actorName: string | null;
    note?: string | null;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  await client.query(
    `
    INSERT INTO approval_activity_logs (
      company_id, request_id, document_type, record_id, action,
      actor_user_id, actor_employee_id, actor_name, note, details
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULLIF($9, ''), $10::jsonb)
    `,
    [
      params.companyId,
      params.requestId,
      params.documentType,
      params.recordId,
      params.action,
      params.actorUserId,
      params.actorEmployeeId,
      params.actorName,
      params.note ?? "",
      JSON.stringify(params.details ?? {}),
    ],
  );
}

export class ApprovalEngine {
  static async routeRequest(client: PoolClient, params: RouteApprovalParams): Promise<string | null> {
    await ensureApprovalSetup();

    const ruleRes = await client.query<{ id: string; approval_required: boolean }>(
      `
      SELECT id, approval_required
      FROM approval_rules
      WHERE company_id = $1 AND document_type = $2
      `,
      [params.companyId, params.documentType],
    );

    const rule = ruleRes.rows[0];
    if (!rule || !rule.approval_required) return null;

    const approversRes = await client.query<{ employee_id: string; user_id: string | null }>(
      `
      SELECT
        a.employee_id,
        COALESCE(u.id, a.user_id) AS user_id
      FROM approval_rule_approvers a
      INNER JOIN employees e ON e.id = a.employee_id AND e.company_id = a.company_id
      LEFT JOIN users u ON u.employee_id = a.employee_id AND u.company_id = a.company_id AND u.status = 'active'
      WHERE a.rule_id = $1 AND a.company_id = $2
      `,
      [rule.id, params.companyId],
    );

    if (approversRes.rows.length === 0) return null;

    const existingRes = await client.query<{ id: string }>(
      `
      SELECT id
      FROM approval_requests
      WHERE company_id = $1 AND document_type = $2 AND record_id = $3
      `,
      [params.companyId, params.documentType, params.recordId],
    );
    const isResubmission = Boolean(existingRes.rows[0]);

    const upserted = await client.query<{ id: string }>(
      `
      INSERT INTO approval_requests (
        company_id, document_type, record_id, record_no, title, summary,
        requester_employee_id, requester_user_id, status, amount, currency, metadata,
        decided_by_user_id, decided_by_employee_id, decided_at, decision_note, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10, $11::jsonb, NULL, NULL, NULL, NULL, now())
      ON CONFLICT (company_id, document_type, record_id)
      DO UPDATE SET
        record_no = EXCLUDED.record_no,
        title = EXCLUDED.title,
        summary = EXCLUDED.summary,
        requester_employee_id = EXCLUDED.requester_employee_id,
        requester_user_id = EXCLUDED.requester_user_id,
        status = 'pending',
        amount = EXCLUDED.amount,
        currency = EXCLUDED.currency,
        metadata = EXCLUDED.metadata,
        decided_by_user_id = NULL,
        decided_by_employee_id = NULL,
        decided_at = NULL,
        decision_note = NULL,
        updated_at = now()
      RETURNING id
      `,
      [
        params.companyId,
        params.documentType,
        params.recordId,
        params.recordNo,
        params.title,
        params.summary ?? null,
        params.requesterEmployeeId ?? null,
        params.requesterUserId ?? null,
        params.amount ?? null,
        params.currency ?? null,
        JSON.stringify(params.metadata ?? {}),
      ],
    );

    const requestId = upserted.rows[0].id;

    await client.query(`DELETE FROM approval_request_assignees WHERE request_id = $1`, [requestId]);

    for (const approver of approversRes.rows) {
      await client.query(
        `
        INSERT INTO approval_request_assignees (request_id, company_id, employee_id, user_id)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (request_id, employee_id) DO UPDATE SET user_id = EXCLUDED.user_id
        `,
        [requestId, params.companyId, approver.employee_id, approver.user_id],
      );
    }

    const actor = await getActorInfo(client, params.companyId, params.requesterUserId);

    await logApprovalActivity(client, {
      companyId: params.companyId,
      requestId,
      documentType: params.documentType,
      recordId: params.recordId,
      action: isResubmission ? "resubmitted" : "submitted",
      actorUserId: params.requesterUserId ?? null,
      actorEmployeeId: actor.employeeId ?? params.requesterEmployeeId ?? null,
      actorName: actor.name,
      details: {
        record_no: params.recordNo,
        assigned_count: approversRes.rows.length,
      },
    });

    await notifyApprovalRequested({
      client,
      companyId: params.companyId,
      documentType: params.documentType,
      requestId,
      recordNo: params.recordNo,
      title: params.title,
      actorUserId: params.requesterUserId ?? null,
      actorName: actor.name,
      approverUserIds: approversRes.rows.map((row) => row.user_id),
    });

    return requestId;
  }

  static async syncStatus(client: PoolClient, params: SyncApprovalParams): Promise<void> {
    await ensureApprovalSetup();

    const actor = await getActorInfo(client, params.companyId, params.actorUserId);

    const updated = await client.query<{
      id: string;
      record_no: string;
      title: string;
      requester_user_id: string | null;
    }>(
      `
      UPDATE approval_requests
      SET
        status = $4::varchar,
        decided_by_user_id = CASE WHEN $4::varchar = 'pending' THEN NULL ELSE $5::uuid END,
        decided_by_employee_id = CASE WHEN $4::varchar = 'pending' THEN NULL ELSE $6::uuid END,
        decided_at = CASE WHEN $4::varchar = 'pending' THEN NULL ELSE now() END,
        decision_note = CASE WHEN $4::varchar = 'pending' THEN NULL ELSE NULLIF($7, '') END,
        updated_at = now()
      WHERE company_id = $1 AND document_type = $2 AND record_id = $3
      RETURNING id, record_no, title, requester_user_id
      `,
      [
        params.companyId,
        params.documentType,
        params.recordId,
        params.status,
        params.actorUserId,
        actor.employeeId,
        params.note ?? "",
      ],
    );

    const row = updated.rows[0];
    const requestId = row?.id ?? null;

    if (requestId && row) {
      await logApprovalActivity(client, {
        companyId: params.companyId,
        requestId,
        documentType: params.documentType,
        recordId: params.recordId,
        action: params.action,
        actorUserId: params.actorUserId,
        actorEmployeeId: actor.employeeId,
        actorName: actor.name,
        note: params.note ?? null,
        details: params.details ?? {},
      });

      // 'submitted'/'resubmitted' are routeRequest's business; the rest are decisions.
      if (params.status !== "pending") {
        await notifyApprovalDecision({
          client,
          companyId: params.companyId,
          documentType: params.documentType,
          requestId,
          recordNo: row.record_no,
          title: row.title,
          actorUserId: params.actorUserId,
          actorName: actor.name,
          requesterUserId: row.requester_user_id,
          decision: params.status as ApprovalDecisionKind,
          note: params.note ?? null,
        });
      }
    }
  }
}
