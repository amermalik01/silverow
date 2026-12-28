// types/hr/attendance.ts

import type { LeaveColor, LeaveDuration, LeaveSettings } from "./leave";

/** present / half_day = came in; absent / leave / holiday = no clock times. */
export const ATTENDANCE_STATUSES = ["present", "half_day", "absent", "leave", "holiday"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const ATTENDANCE_SOURCES = ["manual", "self"] as const;
export type AttendanceSource = (typeof ATTENDANCE_SOURCES)[number];

/** A network people may check in from: one IP address, or a range such as 203.0.113.0/24. */
export interface ApprovedNetwork {
  name: string;
  address: string;
}

/** Where the signed-in person is right now. "open" = the company hasn't limited check-in to any network. */
export interface AttendanceNetwork {
  ip: string | null;
  status: "open" | "approved" | "blocked";
  /** Name of the approved network they're on. */
  name: string | null;
}

export interface AttendanceSettings {
  /** Arriving more than this many minutes after the start of the day counts as late. */
  late_after_minutes: number;
  /** IANA time zone used for "today" and for self check-in times. */
  time_zone: string;
  allow_self_check_in: boolean;
  /** Empty = check in from anywhere. */
  approved_networks: ApprovedNetwork[];
}

export interface AttendanceRecord {
  id: string;
  attendance_no: string;
  employee_id: string;
  employee_name: string;
  employee_code: string | null;
  department_name: string | null;
  attendance_date: string;
  status: AttendanceStatus;
  check_in: string | null;
  check_out: string | null;
  break_minutes: number;
  worked_minutes: number;
  late_minutes: number;
  early_leave_minutes: number;
  overtime_minutes: number;
  source: AttendanceSource;
  /** Where they clocked in and out from themselves; null when HR recorded it. */
  check_in_ip: string | null;
  check_out_ip: string | null;
  remarks: string | null;
  updated_by_name: string | null;
  updated_at: string;
  /** Change marker; send it back with undo / redo. */
  version: string;
}

export interface AttendanceVersion {
  id: string;
  version: string;
}

export interface AttendanceBulkResult {
  created: number;
  skipped: number;
  records: AttendanceVersion[];
}

/** Approved leave that touches a given day. */
export interface DayLeave {
  employee_id: string;
  date: string;
  leave_no: string;
  leave_type_name: string;
  color: LeaveColor;
  duration_type: LeaveDuration;
  start_time: string | null;
  end_time: string | null;
}

export interface AttendanceEmployee {
  id: string;
  name: string;
  employee_code: string | null;
  department_name: string | null;
  /** Employment type, e.g. full_time. */
  job_status: string | null;
}

export interface AttendanceDayRow extends AttendanceEmployee {
  record: AttendanceRecord | null;
  leave: DayLeave | null;
}

export interface AttendanceDay {
  date: string;
  is_working_day: boolean;
  rows: AttendanceDayRow[];
}

/** Compact record for the month sheet. */
export interface AttendanceCell {
  employee_id: string;
  date: string;
  status: AttendanceStatus;
  check_in: string | null;
  check_out: string | null;
  worked_minutes: number;
  late_minutes: number;
  overtime_minutes: number;
}

export interface AttendanceMonth {
  month: string;
  employees: AttendanceEmployee[];
  cells: AttendanceCell[];
  leaves: DayLeave[];
}

export interface MyAttendanceDay {
  employee_id: string;
  name: string;
  record: AttendanceRecord | null;
  leave: DayLeave | null;
}

export interface AttendanceOptions {
  today: string;
  now: string;
  settings: AttendanceSettings;
  workHours: LeaveSettings;
  network: AttendanceNetwork;
  myEmployeeId: string | null;
  me: MyAttendanceDay | null;
}

/** What GET /api/me/attendance returns. */
export interface MyAttendance {
  options: AttendanceOptions;
  month: AttendanceMonth;
}

export const ATTENDANCE_REQUEST_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type AttendanceRequestStatus = (typeof ATTENDANCE_REQUEST_STATUSES)[number];

/** Someone asking HR to fix a day on their attendance. */
export interface AttendanceChangeRequest {
  id: string;
  request_no: string;
  employee_id: string;
  employee_name: string;
  employee_code: string | null;
  department_name: string | null;
  attendance_date: string;
  requested_status: "present" | "half_day";
  requested_check_in: string;
  requested_check_out: string | null;
  /** What the day showed when they asked; null when nothing was recorded. */
  original_status: AttendanceStatus | null;
  original_check_in: string | null;
  original_check_out: string | null;
  reason: string;
  status: AttendanceRequestStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

/** One of my days, with everything My Profile shows about it. */
export interface MyAttendanceDayDetail {
  date: string;
  today: string;
  is_working_day: boolean;
  record: AttendanceRecord | null;
  leave: DayLeave | null;
  /** Latest change request for the day, if any. */
  request: AttendanceChangeRequest | null;
}
