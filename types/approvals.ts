export const APPROVAL_CATEGORIES = ["hr", "sales", "purchases"] as const;
export type ApprovalCategory = (typeof APPROVAL_CATEGORIES)[number];

export const APPROVAL_DOCUMENT_TYPES = [
  "employee_leave",
  "employee_expenses",
  "employee_attendance",
  "sales_order_profit_margin",
  "sales_order_credit_limit",
  "credit_note_level_1",
  "credit_note_level_2",
  "purchase_order_level_1",
  "purchase_order_level_2",
] as const;

export type ApprovalDocumentType = (typeof APPROVAL_DOCUMENT_TYPES)[number];

export const APPROVAL_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_ACTIONS = [
  "submitted",
  "resubmitted",
  "approved",
  "rejected",
  "cancelled",
  "reopened",
  "rule_updated",
] as const;
export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number];

export interface ApprovalDocumentDefinition {
  type: ApprovalDocumentType;
  label: string;
  description: string;
  category: ApprovalCategory;
  icon: string;
  criteriaKind: "none" | "percent" | "currency";
  criteriaLabel?: string;
  criteriaPlaceholder?: string;
  live: boolean;
}

export const APPROVAL_CATEGORY_LABELS: Record<ApprovalCategory, string> = {
  hr: "Human Resources",
  sales: "Sales",
  purchases: "Purchases",
};

export const APPROVAL_DOCUMENTS: ApprovalDocumentDefinition[] = [
  {
    type: "employee_leave",
    label: "Employee Holiday / Leave Request",
    description: "Route employee leave and holiday requests to selected approvers.",
    category: "hr",
    icon: "tabler:calendar-event",
    criteriaKind: "none",
    live: true,
  },
  {
    type: "employee_expenses",
    label: "Employee Expenses",
    description: "Require approval before employee expense claims can be reimbursed.",
    category: "hr",
    icon: "tabler:receipt",
    criteriaKind: "none",
    live: true,
  },
  {
    type: "employee_attendance",
    label: "Attendance Change Request",
    description: "Approve employee attendance correction and missed clock-in requests.",
    category: "hr",
    icon: "tabler:clock-edit",
    criteriaKind: "none",
    live: true,
  },
  {
    type: "sales_order_profit_margin",
    label: "Sales Order Profit Margin",
    description: "Trigger approval when order profit margin drops below the set threshold.",
    category: "sales",
    icon: "tabler:percentage",
    criteriaKind: "percent",
    criteriaLabel: "Minimum margin",
    criteriaPlaceholder: "e.g. 15",
    live: false,
  },
  {
    type: "sales_order_credit_limit",
    label: "Sales Order Exceeding Credit Limit",
    description: "Require sign-off when a sales order exceeds the customer credit limit.",
    category: "sales",
    icon: "tabler:credit-card-off",
    criteriaKind: "none",
    live: false,
  },
  {
    type: "credit_note_level_1",
    label: "Credit Note Level 1",
    description: "First-tier approval for customer credit notes.",
    category: "sales",
    icon: "tabler:file-minus",
    criteriaKind: "none",
    live: false,
  },
  {
    type: "credit_note_level_2",
    label: "Credit Note Level 2",
    description: "Second-tier approval for escalated customer credit notes.",
    category: "sales",
    icon: "tabler:file-certificate",
    criteriaKind: "none",
    live: false,
  },
  {
    type: "purchase_order_level_1",
    label: "Purchase Order Level 1",
    description: "First-tier approval for purchase orders above this value.",
    category: "purchases",
    icon: "tabler:shopping-cart-check",
    criteriaKind: "currency",
    criteriaLabel: "Above amount",
    criteriaPlaceholder: "e.g. 1000",
    live: false,
  },
  {
    type: "purchase_order_level_2",
    label: "Purchase Order Level 2",
    description: "Second-tier approval for high-value purchase orders.",
    category: "purchases",
    icon: "tabler:shield-dollar",
    criteriaKind: "currency",
    criteriaLabel: "Above amount",
    criteriaPlaceholder: "e.g. 10000",
    live: false,
  },
];

export const APPROVAL_DOC_MAP: Record<ApprovalDocumentType, ApprovalDocumentDefinition> =
  Object.fromEntries(APPROVAL_DOCUMENTS.map((d) => [d.type, d])) as Record<
    ApprovalDocumentType,
    ApprovalDocumentDefinition
  >;

export interface ApprovalEmployeeOption {
  id: string;
  user_id: string | null;
  name: string;
  employee_code: string | null;
  department_name: string | null;
  email: string | null;
  has_login: boolean;
}

export interface ApprovalRuleApprover {
  employee_id: string;
  user_id: string | null;
  name: string;
  employee_code: string | null;
  department_name: string | null;
  has_login: boolean;
}

export interface ApprovalRule {
  document_type: ApprovalDocumentType;
  approval_required: boolean;
  criteria_value: number | null;
  approvers: ApprovalRuleApprover[];
  updated_at: string | null;
  updated_by_name: string | null;
}

export interface ApprovalSetupPayload {
  rules: ApprovalRule[];
  employees: ApprovalEmployeeOption[];
  currency_code: string;
}

export interface ApprovalActivityLog {
  id: string;
  request_id: string | null;
  document_type: ApprovalDocumentType;
  record_id: string;
  action: ApprovalAction;
  actor_user_id: string | null;
  actor_employee_id: string | null;
  actor_name: string | null;
  note: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ApprovalRequestItem {
  id: string;
  document_type: ApprovalDocumentType;
  record_id: string;
  record_no: string;
  title: string;
  summary: string | null;
  requester_employee_id: string | null;
  requester_name: string | null;
  requester_code: string | null;
  requester_department: string | null;
  status: ApprovalStatus;
  amount: number | null;
  currency: string | null;
  metadata: Record<string, unknown>;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  updated_at: string;
  assignees: {
    employee_id: string;
    user_id: string | null;
    name: string;
    employee_code: string | null;
  }[];
}

export interface ApprovalInboxSummary {
  pending: number;
  approved: number;
  rejected: number;
  total: number;
}

export interface ApprovalInboxResponse {
  items: ApprovalRequestItem[];
  summary: ApprovalInboxSummary;
}

export interface LeaveApprovalDetail {
  kind: "employee_leave";
  leave_no: string;
  employee_name: string;
  employee_code: string | null;
  department_name: string | null;
  leave_type_name: string;
  leave_type_color: string;
  start_date: string;
  end_date: string;
  duration_type: string;
  start_time: string | null;
  end_time: string | null;
  counted_off_days: string[];
  total_days: number;
  reason: string | null;
  status: string;
  attachment_count: number;
  created_at: string;
}

export interface ExpenseApprovalDetail {
  kind: "employee_expenses";
  claim_no: string;
  employee_name: string;
  employee_code: string | null;
  department_name: string | null;
  title: string;
  purpose: string | null;
  reference: string | null;
  currency: string;
  pay_by: string;
  period_start: string | null;
  period_end: string | null;
  net: number;
  vat: number;
  total: number;
  status: string;
  receipt_count: number;
  submitted_at: string | null;
  lines: {
    id: string;
    expense_date: string;
    category_name: string;
    category_color: string;
    merchant: string;
    details: string | null;
    total: number;
    over_limit: string | null;
  }[];
}

export interface AttendanceApprovalDetail {
  kind: "employee_attendance";
  request_no: string;
  employee_name: string;
  employee_code: string | null;
  department_name: string | null;
  attendance_date: string;
  requested_status: string;
  requested_check_in: string | null;
  requested_check_out: string | null;
  original_status: string | null;
  original_check_in: string | null;
  original_check_out: string | null;
  reason: string;
  status: string;
  created_at: string;
}

export type ApprovalDocumentDetail =
  | LeaveApprovalDetail
  | ExpenseApprovalDetail
  | AttendanceApprovalDetail
  | null;

export interface ApprovalRequestDetail extends ApprovalRequestItem {
  document: ApprovalDocumentDetail;
  activity: ApprovalActivityLog[];
}
