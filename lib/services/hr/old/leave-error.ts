// lib/services/hr/leave-error.ts

/** Days a person was marked as in, which full-day leave would cover. */
export interface AttendanceClash {
  date: string;
  attendance_no: string;
  status: "present" | "half_day";
}

export class LeaveError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 403 | 404 | 409,
    /** Set when approving would turn days marked present into leave; the caller can confirm and retry. */
    public readonly attendanceClash: AttendanceClash[] | null = null,
  ) {
    super(message);
  }
}
