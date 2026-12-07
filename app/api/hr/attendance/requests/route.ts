// app/api/hr/attendance/requests/route.ts
// Change requests people sent about their attendance, for HR to review (within their scope).

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { AttendanceRequestService } from "@/lib/services/hr/attendance-request.service";
import { attendanceRequestFilterSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse } from "../_shared";

export const GET = withPermission("hr_attendance.view", async (req, _context: unknown, auth) => {
  try {
    const params = Object.fromEntries(
      [...new URL(req.url).searchParams.entries()].filter(([, value]) => value !== ""),
    );

    return NextResponse.json({
      data: await AttendanceRequestService.list(auth, attendanceRequestFilterSchema.parse(params)),
    });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load change requests");
  }
});
