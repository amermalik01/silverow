// types/hr/dashboard.ts
// What the HR Dashboard shows. Built only from data the system already keeps:
// employees, attendance and leave.

import type { LeaveColor, LeaveStatus } from "./leave";

/** Whose figures are shown: set by the scope of the person's HR Dashboard permission. */
export type HrDashboardScope = "company" | "department" | "own";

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

export interface HrDashboard {
  scope: HrDashboardScope;
  year: number;
  /** "December 2026": the month the attendance figures cover. */
  monthLabel: string;

  employees: {
    active: number;
    fullTime: number;
    partTime: number;
    /** No job status set on their HR record. */
    notSet: number;
    /** Active at the start of the year, to show the change since. */
    atYearStart: number;
  };
  newJoinersYtd: number;
  leaversYtd: number;
  /** People employed at the end of each month this year (index 0 = January); null for months still to come. */
  headcountTrend: (number | null)[];

  /** This month up to today. rate is null when nothing countable is recorded yet. */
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
    /** Approved days taken this year, per leave type. */
    takenByType: { id: string; name: string; color: LeaveColor; days: number }[];
    pending: number;
    offToday: number;
  };

  /** Leave starting and people joining in the next 14 days. */
  upcoming: HrDashboardEvent[];
  /** Latest joiners, leavers and leave decisions. */
  recent: HrDashboardUpdate[];
}
