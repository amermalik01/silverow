// app/api/hr/attendance/clock/route.ts
// Self check-in / check-out. Anyone who can see attendance may clock themselves in
// (when the company allows it); the time always comes from the server clock.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { clientIp } from "@/lib/hr/attendance-network";
import { AttendanceService } from "@/lib/services/hr/attendance.service";
import { attendanceClockSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse } from "../_shared";

export const POST = withPermission("hr_attendance.view", async (req, _context: unknown, auth) => {
  try {
    const input = attendanceClockSchema.parse(await req.json());
    const id = await AttendanceService.clock(auth, input, clientIp(req));

    return NextResponse.json({ data: await AttendanceService.find(auth, id) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not record your time");
  }
});

