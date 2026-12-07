// app/api/hr/attendance/month/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { AttendanceService } from "@/lib/services/hr/attendance.service";
import { attendanceMonthSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse, queryParams } from "../_shared";

export const GET = withPermission("hr_attendance.view", async (req, _context: unknown, auth) => {
  try {
    const { month } = attendanceMonthSchema.parse(queryParams(req));

    return NextResponse.json({ data: await AttendanceService.month(auth, month) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load the month");
  }
});
