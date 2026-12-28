// app/api/hr/attendance/export/route.ts
// Attendance between two dates as a CSV file that opens straight in Excel.

import { withPermission } from "@/lib/auth/authorize";
import { AttendanceService } from "@/lib/services/hr/attendance.service";
import { attendanceFilterSchema } from "@/lib/validations/hr/attendance.schema";
import type { AttendanceStatus } from "@/types/hr/attendance";

import { attendanceErrorResponse, queryParams } from "../_shared";

const STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: "Present",
  half_day: "Half day",
  absent: "Absent",
  leave: "On leave",
  holiday: "Holiday",
};

function cell(value: string | number | null): string {
  const text = value === null ? "" : String(value);
  // Quote everything and neutralise spreadsheet formulas.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const GET = withPermission("hr_attendance.export", async (req, _context: unknown, auth) => {
  try {
    const filter = attendanceFilterSchema.parse(queryParams(req));
    const rows = await AttendanceService.list(auth, filter);

    const header = [
      "No",
      "Date",
      "Employee",
      "Code",
      "Department",
      "Status",
      "Check in",
      "Check out",
      "Break (min)",
      "Worked (hours)",
      "Late (min)",
      "Left early (min)",
      "Overtime (min)",
      "Recorded by",
      "Check-in IP",
      "Check-out IP",
      "Remarks",
    ];

    const lines = rows
      .slice()
      .sort((a, b) => a.attendance_date.localeCompare(b.attendance_date) || a.employee_name.localeCompare(b.employee_name))
      .map((r) =>
        [
          r.attendance_no,
          r.attendance_date,
          r.employee_name,
          r.employee_code,
          r.department_name,
          STATUS_LABEL[r.status],
          r.check_in,
          r.check_out,
          r.break_minutes,
          r.check_out ? (r.worked_minutes / 60).toFixed(2) : "",
          r.late_minutes,
          r.early_leave_minutes,
          r.overtime_minutes,
          r.source === "self" ? "Self check-in" : r.updated_by_name,
          r.check_in_ip,
          r.check_out_ip,
          r.remarks,
        ]
          .map(cell)
          .join(","),
      );

    const csv = `﻿${[header.map(cell).join(","), ...lines].join("\r\n")}\r\n`;

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="attendance-${filter.from}-to-${filter.to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not export attendance");
  }
});
