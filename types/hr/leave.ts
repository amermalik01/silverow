// types/hr/leave.ts

export const LEAVE_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export const LEAVE_COLORS = [
  "emerald",
  "sky",
  "amber",
  "rose",
  "violet",
  "teal",
  "orange",
  "slate",
] as const;
export type LeaveColor = (typeof LEAVE_COLORS)[number];

export const LEAVE_DURATIONS = ["full", "first_half", "second_half", "hours"] as const;
export type LeaveDuration = (typeof LEAVE_DURATIONS)[number];

/** Company working hours. Times are "HH:MM"; working_days are ISO weekdays (1 = Monday … 7 = Sunday). */
export interface LeaveSettings {
  work_start: string;
  work_end: string;
  working_days: number[];
}

export interface LeaveType {
  id: string;
  code: string;
  name: string;
  days_allowed: number;
  is_paid: boolean;
  status: "active" | "inactive";
  color: LeaveColor;
  description: string | null;
  in_use: boolean;
  /** Annual leave: each person's allowance is the entitled holidays on their HR record (days_allowed is the fallback). */
  uses_entitlement: boolean;
}

export interface LeaveRequest {
  id: string;
  leave_no: string;
  employee_id: string;
  employee_name: string;
  employee_code: string;
  department_name: string | null;
  leave_type_id: string;
  leave_type_name: string;
  leave_type_color: LeaveColor;
  start_date: string;
  end_date: string;
  duration_type: LeaveDuration;
  start_time: string | null;
  end_time: string | null;
  /** Days off (non-working days) inside the dates that the person chose to count as leave, yyyy-MM-dd. */
  counted_off_days: string[];
  total_days: number;
  reason: string | null;
  status: LeaveStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  /** Files attached as proof (sick note, etc.). */
  attachment_count: number;
}

export interface LeaveEmployeeOption {
  id: string;
  name: string;
  employee_code: string;
  department_name: string | null;
}

export interface LeaveOptions {
  employees: LeaveEmployeeOption[];
  leaveTypes: LeaveType[];
  myEmployeeId: string | null;
  settings: LeaveSettings;
}

/** Where a yearly allowance comes from: the person's HR record, or the leave type's company-wide days. */
export type AllowanceSource = "employee" | "company";

export interface LeaveBalance {
  leave_type_id: string;
  leave_type_name: string;
  color: LeaveColor;
  uses_entitlement: boolean;
  allowance: number | null;
  allowance_source: AllowanceSource | null;
  taken: number;
  pending: number;
  remaining: number | null;
}

export interface EmployeeLeaveBalance {
  employee_id: string;
  employee_name: string;
  employee_code: string;
  department_name: string | null;
  balances: LeaveBalance[];
}

export interface LeaveSummary {
  year: number;
  pendingCount: number;
  offToday: LeaveRequest[];
  upcoming: LeaveRequest[];
  daysTakenThisYear: number;
  balances: EmployeeLeaveBalance[];
}


/* export interface LeaveType {
  id?: string;
  company_id?: string;
  code?: string;
  name: string;
  days_allowed?: number;
  is_paid?: boolean;
  status?: string;
}

export interface LeaveRequest {
  id?: string;
  company_id?: string;
  leave_no?: string;
  employee_id: string;
  employee_name?: string;
  leave_type_id: string;
  leave_type_name?: string;
  start_date: string;
  end_date: string;
  total_days?: number;
  reason?: string;
  status?: "pending" | "approved" | "rejected";
  approved_by?: string;
  approved_at?: string;
  created_at?: string;
} */
