import { z } from "zod";

import { APPROVAL_DOCUMENT_TYPES, APPROVAL_STATUSES } from "@/types/approvals";

export const approvalRuleUpdateSchema = z.object({
  document_type: z.enum(APPROVAL_DOCUMENT_TYPES),
  approval_required: z.boolean(),
  criteria_value: z.number().finite().min(0).max(999_999_999).nullable(),
  approver_employee_ids: z.array(z.guid("Invalid employee selected")).max(100),
});

export const saveApprovalRulesSchema = z.object({
  rules: z.array(approvalRuleUpdateSchema).min(1).max(APPROVAL_DOCUMENT_TYPES.length),
});

export type SaveApprovalRulesInput = z.infer<typeof saveApprovalRulesSchema>;

export const approvalDecisionSchema = z.object({
  action: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional().default(""),
  convert_attendance: z.boolean().optional().default(false),
});

export type ApprovalDecisionInput = z.infer<typeof approvalDecisionSchema>;

export const approvalFilterSchema = z.object({
  status: z.enum([...APPROVAL_STATUSES, "all"]).optional().default("pending"),
  document_type: z.enum([...APPROVAL_DOCUMENT_TYPES, "all"]).optional().default("all"),
  search: z.string().trim().max(100).optional().default(""),
});

export type ApprovalFilterInput = z.infer<typeof approvalFilterSchema>;
