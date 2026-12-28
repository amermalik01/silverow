// app/api/hr/attendance/options/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { clientIp } from "@/lib/hr/attendance-network";
import { AttendanceService } from "@/lib/services/hr/attendance.service";

import { attendanceErrorResponse } from "../_shared";

export const GET = withPermission("hr_attendance.view", async (req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await AttendanceService.options(auth, clientIp(req)) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load attendance options");
  }
});
