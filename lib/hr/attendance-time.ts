// lib/hr/attendance-time.ts
// Works out worked / late / early-leave / overtime minutes for one day from the
// company's working hours. Shared by the API (what gets stored) and the screens
// (live preview while someone types times in).

import type { AttendanceSettings, AttendanceStatus } from "@/types/hr/attendance";
import type { LeaveSettings } from "@/types/hr/leave";

import { halfDayBreak, timeToMinutes, workdayMinutes } from "./leave-days";

export const DEFAULT_ATTENDANCE_SETTINGS: AttendanceSettings = {
  late_after_minutes: 15,
  time_zone: "UTC",
  allow_self_check_in: true,
  approved_networks: [],
};

export interface AttendanceTimes {
  status: AttendanceStatus;
  check_in: string | null;
  check_out: string | null;
  break_minutes: number;
}

export interface AttendanceMinutes {
  worked_minutes: number;
  late_minutes: number;
  early_leave_minutes: number;
  overtime_minutes: number;
}

const ZERO: AttendanceMinutes = {
  worked_minutes: 0,
  late_minutes: 0,
  early_leave_minutes: 0,
  overtime_minutes: 0,
};

/** Statuses where the person came in and has clock times. */
export function cameIn(status: AttendanceStatus): boolean {
  return status === "present" || status === "half_day";
}

/**
 * - worked   = check-out − check-in − break
 * - late     = minutes after the day starts, once past the grace period (full days only)
 * - early    = minutes before the day ends (full days only)
 * - overtime = time worked beyond a normal day (or half of one for a half day)
 */
export function computeAttendance(
  times: AttendanceTimes,
  hours: LeaveSettings,
  settings: AttendanceSettings,
): AttendanceMinutes {
  if (!cameIn(times.status) || !times.check_in) return ZERO;

  const start = timeToMinutes(hours.work_start);
  const end = timeToMinutes(hours.work_end);
  const inAt = timeToMinutes(times.check_in);
  const full = times.status === "present";

  const lateBy = inAt - start;
  const late_minutes = full && lateBy > settings.late_after_minutes ? lateBy : 0;

  if (!times.check_out) return { ...ZERO, late_minutes };

  const outAt = timeToMinutes(times.check_out);
  const worked_minutes = Math.max(0, outAt - inAt - times.break_minutes);
  const expected = full ? workdayMinutes(hours) : halfDayBreak(hours) - start;

  return {
    worked_minutes,
    late_minutes,
    early_leave_minutes: full && outAt < end ? end - outAt : 0,
    overtime_minutes: Math.max(0, worked_minutes - expected),
  };
}

