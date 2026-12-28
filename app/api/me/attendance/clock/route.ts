// app/api/me/attendance/clock/route.ts
// Check myself in or out. Only a login is needed; the time always comes from the server clock.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { clientIp } from "@/lib/hr/attendance-network";
import { AttendanceService } from "@/lib/services/hr/attendance.service";
import { attendanceClockSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse } from "../../../hr/attendance/_shared";

export const POST = withSelf(async (req, _context: unknown, self) => {
  try {
    const input = attendanceClockSchema.parse(await req.json());
    const id = await AttendanceService.clock(self, input, clientIp(req));

    return NextResponse.json({ data: await AttendanceService.find(self, id) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not record your time");
  }
});
