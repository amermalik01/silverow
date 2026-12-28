// types/hr/dashboard.ts
// What the HR Dashboard shows for the chosen dates. Built only from data the system already
// keeps: employees, attendance and leave.

import type { LeaveColor, LeaveStatus } from "./leave";

/** Whose figures are shown: set by the scope of the person's HR Dashboard permission. */
export type HrDashboardScope = "company" | "department" | "own";

/** The chosen dates (yyyy-MM-dd, inclusive); null = open. */
export interface HrDashboardQuery {
  from: string | null;
  to: string | null;
}

export interface HrDashboardEvent {
  id: string;
  kind: "leave" | "joining";
  date: string;
  end_date: string | null;
  title: string;
  subtitle: string;
  color: LeaveColor | null;
  status: LeaveStatus | null;
}

export interface HrDashboardUpdate {
  id: string;
  kind: "joined" | "left" | "leave_approved" | "leave_rejected" | "leave_requested";
  employee_name: string;
  text: string;
  date: string;
}

/** One bar of the headcount chart: a day, month or year, depending on how long the dates are. */
export interface HrHeadcountPoint {
  /** First day of the bar's period. */
  date: string;
  /** People employed at the end of it; null when it hasn't started yet. */
  count: number | null;
}

/** One person's leave in the chosen dates, for the search on the Leave Taken card. */
export interface HrDashboardEmployeeLeave {
  employee_id: string;
  employee_name: string;
  employee_code: string;
  department_name: string | null;
  /** Approved days per leave type id. */
  days: Record<string, number>;
  /** Requests waiting for a decision. */
  pending: number;
  offToday: boolean;
}

export interface HrDashboard {
  scope: HrDashboardScope;
  today: string;
  /** Headcount is counted on this day: the end of the chosen dates, or today if that comes first. */
  asOf: string;

  employees: {
    active: number;
    fullTime: number;
    partTime: number;
    /** No job status set on their HR record. */
    notSet: number;
    /** Employed the day before the chosen dates start, to show the change; null for "all time". */
    atStart: number | null;
  };
  joiners: number;
  leavers: number;
  headcount: { unit: "day" | "month" | "year"; points: HrHeadcountPoint[] };

  /** Up to today. rate is null when nothing countable is recorded. */
  attendance: {
    present: number;
    halfDay: number;
    absent: number;
    onLeave: number;
    holiday: number;
    late: number;
    rate: number | null;
  };

  leave: {
    /** Approved days in the chosen dates, per leave type. */
    takenByType: { id: string; name: string; color: LeaveColor; days: number }[];
    byEmployee: HrDashboardEmployeeLeave[];
    /** Requests waiting that touch the chosen dates. */
    pending: number;
    /** Every request waiting, whatever its dates (Approve Leave action). */
    pendingAll: number;
    offToday: number;
  };

  /** Leave starting and people joining from today to the end of the chosen dates. */
  upcoming: HrDashboardEvent[];
  /** Latest joiners, leavers and leave decisions in the chosen dates. */
  recent: HrDashboardUpdate[];
}
