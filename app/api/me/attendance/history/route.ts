// app/api/me/attendance/history/route.ts
// GET ?from=yyyy-MM-dd&to=yyyy-MM-dd: my own recorded days, newest first. Only a login is needed.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { AttendanceService } from "@/lib/services/hr/attendance.service";
import { attendanceFilterSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse, queryParams } from "../../../hr/attendance/_shared";

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    const { from, to } = attendanceFilterSchema.parse(queryParams(req));

    return NextResponse.json({ data: await AttendanceService.list(self, { from, to }) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load your attendance");
  }
});
