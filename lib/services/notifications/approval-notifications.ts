// lib/services/notifications/approval-notifications.ts
//
// Approval-specific wording on top of the generic NotificationService.
// A new domain gets a file like this one: map the domain event to a title,
// a body and a link, then call NotificationService.notify.

import type { PoolClient } from "pg";

import { APPROVAL_DOCUMENTS, type ApprovalDocumentType } from "@/types/approvals";

import { NotificationService } from "./notification.service";

/** "Employee Holiday / Leave Request" rather than "employee_leave". */
export function documentLabel(documentType: ApprovalDocumentType | string): string {
  return (
    APPROVAL_DOCUMENTS.find((doc) => doc.type === documentType)?.label ??
    String(documentType).replace(/_/g, " ")
  );
}

export interface ApprovalNotifyContext {
  client?: PoolClient;
  companyId: string;
  documentType: ApprovalDocumentType;
  requestId: string;
  recordNo: string;
  /** The approval request's own title, e.g. "Ali Raza - 3 days from 12 Jan". */
  title: string;
  actorUserId?: string | null;
  actorName?: string | null;
}

/** Tell the approvers that something is waiting for them. */
export async function notifyApprovalRequested(
  ctx: ApprovalNotifyContext & { approverUserIds: (string | null)[] },
): Promise<void> {
  await NotificationService.notify({
    client: ctx.client,
    companyId: ctx.companyId,
    userIds: ctx.approverUserIds,
    event: "approval.requested",
    title: `${documentLabel(ctx.documentType)} needs your approval`,
    body: ctx.actorName ? `${ctx.title} - raised by ${ctx.actorName}` : ctx.title,
    url: "/portal/approvals",
    entityType: "approval_request",
    entityId: ctx.requestId,
    actorUserId: ctx.actorUserId ?? null,
    actorName: ctx.actorName ?? null,
    data: { document_type: ctx.documentType, record_no: ctx.recordNo },
  });
}

const DECISION_EVENT = {
  approved: "approval.approved",
  rejected: "approval.rejected",
  cancelled: "approval.cancelled",
  reopened: "approval.reopened",
} as const;

export type ApprovalDecisionKind = keyof typeof DECISION_EVENT;

const DECISION_WORD: Record<ApprovalDecisionKind, string> = {
  approved: "approved",
  rejected: "rejected",
  cancelled: "cancelled",
  reopened: "reopened",
};

/** Tell the person who raised it what was decided. */
export async function notifyApprovalDecision(
  ctx: ApprovalNotifyContext & {
    requesterUserId: string | null;
    decision: ApprovalDecisionKind;
    note?: string | null;
  },
): Promise<void> {
  if (!ctx.requesterUserId) return;

  const word = DECISION_WORD[ctx.decision];
  const by = ctx.actorName ? ` by ${ctx.actorName}` : "";

  await NotificationService.notify({
    client: ctx.client,
    companyId: ctx.companyId,
    userIds: [ctx.requesterUserId],
    event: DECISION_EVENT[ctx.decision],
    title: `Your ${documentLabel(ctx.documentType).toLowerCase()} was ${word}`,
    body: ctx.note ? `${ctx.title} - ${ctx.note}` : `${ctx.title}${by}`,
    url: "/portal/approvals",
    entityType: "approval_request",
    entityId: ctx.requestId,
    actorUserId: ctx.actorUserId ?? null,
    actorName: ctx.actorName ?? null,
    data: {
      document_type: ctx.documentType,
      record_no: ctx.recordNo,
      decision: ctx.decision,
    },
  });
}
