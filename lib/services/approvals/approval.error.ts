export type ApprovalAttendanceClash = {
  date: string;
  attendance_no: string;
  status: "present" | "half_day";
};

export class ApprovalError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400,
    public readonly attendanceClash?: ApprovalAttendanceClash[],
  ) {
    super(message);
  }
}
