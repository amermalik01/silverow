// lib/services/hr/attendance-error.ts

export class AttendanceError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 403 | 404 | 409,
  ) {
    super(message);
  }
}
